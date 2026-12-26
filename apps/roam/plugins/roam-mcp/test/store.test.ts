// The production AppStore on Chord and SQLite, without the HTTP layer (server.test.ts). Each case on the shared
// host has its own people. A restart needs its own file; the cost case records SQLite's reads.

import assert from "node:assert/strict";
import { after, before, describe, it, type TestContext } from "node:test";
import { NodeSqliteDatabase } from "@earendil-works/chord/sqlite/node";
import {
	AllPeople,
	createHost,
	BACKGROUND_CONTEXT as ctx,
	defineFacet,
	NO_TIME,
	openStore,
	type PersonId,
	type PiRoamPrincipal,
	type Reference,
	Server,
	sqliteBackend,
	until,
} from "@earendil-works/pi-roam/v1";
import { hashToken, People } from "@earendil-works/pi-roam/v1/server";
import { signInOf } from "@earendil-works/pi-roam/v1/sign-in";
import { ids, owner, person, refused, within } from "@earendil-works/pi-roam/v1/testing";
import { assertPlans, first, pages, recorded } from "../../../test/things/plans.ts";
import { RUNTIME, THINGS, type World, world } from "../../../test/things/world.ts";
import { eventually } from "../../../test/until.ts";
import { roamMcpPlugin } from "../plugin.ts";
import { AppStore, serveAppStore } from "../store.ts";

const plugin = { name: roamMcpPlugin.name, facet: defineFacet(serveAppStore) };
const grant = {
	label: "Reader",
	workspace: ids.workspace("team"),
	workspaceName: "Team",
	role: "viewer",
	readOnly: true,
	descendants: true,
} as const;
const target = { workspace: ids.workspace("child"), tool: "read" };
const DAY = 24 * 60 * 60_000;

let shared: World;
let store: Reference<typeof AppStore>;

before(async () => {
	shared = await world(ctx, [plugin]);
	store = await shared.host.get(AppStore, {}, ctx);
});

after(async () => {
	await shared?.close(ctx);
	assert.deepEqual(shared.errors, []);
});

async function openApps(t: TestContext, at?: string) {
	const w = await world(ctx, [plugin], { at });
	t.after(async () => {
		await w.close(ctx);
		assert.deepEqual(w.errors, []);
	});
	return { w, apps: await w.host.get(AppStore, {}, ctx) };
}

async function issued(person: PersonId, apps = store) {
	const { token } = await apps.issue({ person, ...grant }, ctx);
	const [row] = (await apps.apps.ofPerson.page({ person }, 1, ctx)).items;
	assert.ok(row);
	return { token, row, call: { person, app: row.app, ...target } };
}

async function removePerson(w: World, person: PersonId) {
	await w.host.root(async (context) => (await context.get(AllPeople, {})).removePerson({ person }, context), ctx, {
		principal: await owner(w, ctx),
	});
}

describe("an app credential", () => {
	it("only touches a verified app, on first use and at most once a minute, without exposing the verifier", async (t) => {
		const createdAt = Date.now();
		let now = createdAt;
		t.mock.method(Date, "now", () => now);
		const person = ids.person("reader");
		const { token, row } = await issued(person);
		assert.equal(signInOf(token), undefined);
		assert.deepEqual(row, { ...grant, app: row.app, createdAt, lastUsedAt: NO_TIME });

		// A well-formed bearer with the right lookup key must not touch the app on a wrong secret.
		const wrong = token.slice(0, -1) + (token.endsWith("A") ? "E" : "A");
		assert.equal(await store.authenticate({ token: wrong }, ctx), null);
		const key = { person, app: row.app };
		assert.deepEqual((await store.apps.one.page(key, 1, ctx)).items, [row]);
		now++;
		const expected = { ...row, lastUsedAt: now };
		assert.deepEqual(await store.authenticate({ token }, ctx), { person, app: expected });
		now += 59_999;
		assert.deepEqual((await store.authenticate({ token }, ctx))?.app, expected);
		assert.deepEqual((await store.apps.one.page(key, 1, ctx)).items, [expected]);
		now++;
		await store.authenticate({ token }, ctx);
		assert.equal((await store.apps.one.page(key, 1, ctx)).items[0]?.lastUsedAt, now);
	});

	it("admits one contender for slot 100 and reclaims idle slots even when full", async (t) => {
		let now = Date.now();
		t.mock.method(Date, "now", () => now);
		const person = ids.person("many");
		const issue = () => store.issue({ person, ...grant }, ctx);
		const [used] = await Promise.all(Array.from({ length: 99 }, issue));
		await refused(Promise.all([issue(), issue()]), "invalid", "appLimit");
		assert.equal((await store.apps.ofPerson.page({ person }, 101, ctx)).items.length, 100);
		await store.issue({ person: ids.person("another"), ...grant }, ctx);

		now += 400 * DAY - 1;
		const active = await store.authenticate(used, ctx);
		assert.ok(active);
		now++;
		const replacement = await store.authenticate(await issue(), ctx);
		assert.ok(replacement);
		assert.deepEqual(await store.authenticate(used, ctx), active);
		assert.deepEqual((await store.apps.ofPerson.page({ person }, 101, ctx)).items, [replacement.app, active.app]);
	});

	it("blocks a delayed start and removes the credential after 400 idle days since last use", async (t) => {
		let now = Date.now();
		t.mock.method(Date, "now", () => now);
		const { token, call } = await issued(ids.person("idle"));
		now += DAY;
		assert.ok(await store.authenticate({ token }, ctx));
		now += 400 * DAY - 1;
		await store.start(call, ctx);
		now++;
		await refused(store.start(call, ctx));
		assert.equal(await store.authenticate({ token }, ctx), null);
		assert.deepEqual((await store.apps.ofPerson.page({ person: call.person }, 1, ctx)).items, []);
	});

	it("rechecks the app at dispatch but still finishes an action started before revocation", async (t) => {
		const person = ids.person("owner");
		const { token, call } = await issued(person);
		const other = ids.person("other");
		assert.deepEqual((await store.apps.one.page({ person: other, app: call.app }, 1, ctx)).items, []);
		await refused(store.start({ ...call, person: other }, ctx));
		assert.ok(await store.authenticate({ token }, ctx));
		const at = Date.now() + 1000;
		let now = at;
		t.mock.method(Date, "now", () => now);
		const action = await store.start(call, ctx);
		now++;
		const revoke = () => store.revoke({ person, app: call.app }, ctx);
		const [first, second] = await Promise.all([revoke(), revoke()]);
		assert.notEqual(first, second, "only one revoke removed the grant");
		await refused(store.start(call, ctx));
		await store.finish({ action, outcome: "failed" }, ctx);
		const { items } = await store.activity.ofPerson.page({ person }, 10, ctx);
		assert.deepEqual(items, [{ action, app: call.app, label: grant.label, ...target, at, outcome: "failed" }]);
		assert.deepEqual((await store.activity.ofPerson.page({ person: other }, 1, ctx)).items, []);
	});

	it("removes credentials and history with their person, even if a call finishes later", async () => {
		const ada = (await person(shared, { name: "Ada" }, ctx)).person;
		const a = await issued(ada);
		const b = await issued((await owner(shared, ctx)).person);
		const action = await store.start(a.call, ctx);
		await store.start(b.call, ctx);
		await removePerson(shared, ada);
		await eventually(
			() => store.apps.ofPerson.page({ person: ada }, 1, ctx),
			(page) => page.items.length === 0,
		);
		await store.finish({ action, outcome: "completed" }, ctx);
		assert.equal(await store.authenticate({ token: a.token }, ctx), null);
		assert.deepEqual((await store.activity.ofPerson.page({ person: ada }, 1, ctx)).items, []);
		assert.ok(await store.authenticate({ token: b.token }, ctx));
		assert.equal((await store.activity.ofPerson.page({ person: b.call.person }, 1, ctx)).items.length, 1);
	});

	it("keeps policy and activity across reload and restart, except for people removed while disabled", async (t) => {
		const { w: first, apps } = await openApps(t);
		await apps.setAllowGuests({ allow: true }, ctx);
		// Neither table alone identifies everyone to clean up: an unused app and a revoked app's history.
		const unused = await issued((await person(first, { name: "Ada" }, ctx)).person, apps);
		const revoked = await issued((await person(first, { name: "Bo" }, ctx)).person, apps);
		const interrupted = await apps.start(revoked.call, ctx);
		assert.ok(await apps.revoke({ app: revoked.call.app, person: revoked.call.person }, ctx));
		const kept = await issued((await person(first, { name: "Cy" }, ctx)).person, apps);
		const action = await apps.start(kept.call, ctx);
		await first.reload(plugin.name, ctx);
		await until(apps.state, (state) => state.kind === "live", within("store live after reload", ctx));
		assert.equal(apps.allowGuests.value, true);
		const history = await apps.activity.ofPerson.page({ person: revoked.call.person }, 1, ctx);
		assert.equal(history.items[0]?.action, interrupted);
		await apps.finish({ action, outcome: "completed" }, ctx);
		await first.stop(ctx);

		const off = await world(ctx, [], { at: first.path });
		t.after(() => off.close(ctx));
		await removePerson(off, unused.call.person);
		await removePerson(off, revoked.call.person);
		await off.stop(ctx);

		const { w: next, apps: loaded } = await openApps(t, first.path);
		await eventually(
			() => loaded.activity.ofPerson.page({ person: revoked.call.person }, 1, ctx),
			(page) => page.items.length === 0,
		);
		await until(next.host.references(People), (held) => held.length === 0, within("cleanup released People", ctx));
		assert.equal(await loaded.authenticate({ token: unused.token }, ctx), null);
		assert.equal(loaded.allowGuests.value, true);
		assert.equal((await loaded.authenticate({ token: kept.token }, ctx))?.app.app, kept.call.app);
		const [saved] = (await loaded.activity.ofPerson.page({ person: kept.call.person }, 1, ctx)).items;
		assert.equal(saved?.action, action);
		assert.equal(saved.outcome, "completed");
		await next.stop(ctx);
	});
});

const APPS = "pi.roam-mcp.store:pi.roam-mcp.apps";
const ACTIVITY = "pi.roam-mcp.store:pi.roam-mcp.activity";

describe("the app store's reads", () => {
	it("checks a token by key, pages by person and drops the oldest of 201 starts by index", async (t) => {
		const recording = recorded(/pi\.roam-mcp\.store:/);
		const db = await openStore(sqliteBackend(new NodeSqliteDatabase(recording.database)), ctx);
		const host = createHost<PiRoamPrincipal>({
			address: Server(),
			principal: { kind: "server" },
			store: db,
			onError: (e) => assert.fail(e.kind),
		});
		try {
			await host.load([RUNTIME, THINGS, plugin], ctx);
			const apps = await host.get(AppStore, {}, ctx);
			const { person } = await owner({ host }, ctx);
			const { token, call } = await issued(person, apps);
			const saved = recording.unrecorded(`SELECT * FROM "${APPS}"`).get();
			assert.ok(saved);
			assert.ok(saved.hash === hashToken(token), "stored verifier matches the issued token's hash");
			assert.ok(!Object.values(saved).includes(token));
			await apps.issue({ ...grant, person }, ctx);
			recording.runs.length = 0;
			assert.equal(await apps.authenticate({ token: token.slice(0, -1) }, ctx), null);
			assert.equal(recording.runs.length, 0, "malformed bearer never hits SQLite");
			assert.equal((await apps.authenticate({ token }, ctx))?.app.app, call.app);
			assert.equal(recording.runs.length, 1, "one physical read, not just one distinct statement");
			assert.ok(recording.plan(recording.runs[0]!)[0]?.startsWith(`SEARCH ${APPS} USING PRIMARY KEY `));
			const now = Date.now();
			t.mock.method(Date, "now", () => now);
			const start = () => apps.start(call, ctx);
			const actions = await Promise.all(Array.from({ length: 200 }, start));
			recording.runs.length = 0;
			const last = await start();
			assert.equal(recording.runs.length, 3, "app by key, newest and oldest activity");
			for (const read of recording.runs) for (const step of recording.plan(read)) assert.match(step, /^SEARCH /);
			await apps.finish({ action: actions[0]!, outcome: "completed" }, ctx);
			const { items } = await apps.activity.ofPerson.page({ person }, 201, ctx);
			assert.deepEqual(
				items.map((row) => row.action),
				[last, ...actions.slice(1).reverse()],
			);
			assert.ok(items.every((row) => row.outcome === "started"));
			recording.runs.length = 0;
			await assertPlans(recording, [
				["apps.ofPerson", pages(apps.apps.ofPerson, { person }), `${APPS}:by_person_created`],
				["apps.one", first(apps.apps.one, { person, app: call.app }), undefined],
				["activity.ofPerson", pages(apps.activity.ofPerson, { person }), `${ACTIVITY}:by_person_sequence`],
			]);
			for (const read of recording.runs) assert.doesNotMatch(read, /\bhash\b/i, "no verifier in a list read");
			// The restart pass skips both ranges (two apps, 200 actions) with one seek past each person.
			recording.runs.length = 0;
			await host.reload([RUNTIME, THINGS, { ...plugin, facet: { ...plugin.facet } }], ctx);
			await eventually(
				() => recording.runs.length,
				(count) => count > 0,
			);
			await until(host.references(People), (held) => held.length === 0, within("reload released People", ctx));
			assert.equal(recording.runs.length, 4);
			for (const read of recording.runs) {
				const [step, ...rest] = recording.plan(read);
				assert.match(step!, /^SEARCH t USING INDEX .*:by_person_(created|sequence) /);
				assert.deepEqual(rest, []);
			}
		} finally {
			await host.close(ctx);
			await db.close(ctx);
		}
	});
});
