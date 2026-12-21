// The credential store and its named query plans. Shared host: every case has its own people. A reload gets its own Pi.

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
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
} from "@earendil-works/pi-roam/v1";
import { hashToken, People } from "@earendil-works/pi-roam/v1/server";
import { signInOf } from "@earendil-works/pi-roam/v1/sign-in";
import { ids, owner, person, refused } from "@earendil-works/pi-roam/v1/testing";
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
	it("is not a device sign-in, needs its full secret and exposes no verifier", async (t) => {
		const person = ids.person("reader");
		const { token, row } = await issued(person);
		assert.match(token, /^pr_mcp_[a-zA-Z0-9_-]+$/);
		assert.equal(signInOf(token), undefined);
		assert.deepEqual(row, { ...grant, app: row.app, createdAt: row.createdAt, lastUsedAt: NO_TIME });
		const wrong = token.slice(0, -1) + (token.endsWith("A") ? "B" : "A");
		for (const candidate of ["", row.app, `${row.app}.${token}`, wrong])
			assert.equal(await store.authenticate({ token: candidate }, ctx), null);
		let now = row.createdAt + 1000;
		t.mock.method(Date, "now", () => now);
		const expected = { ...row, lastUsedAt: now };
		assert.deepEqual(await store.authenticate({ token }, ctx), { person, app: expected });
		now += 30_000;
		await store.authenticate({ token }, ctx);
		assert.deepEqual((await store.apps.ofPerson.page({ person }, 1, ctx)).items, [expected]);
		now += 30_000;
		assert.equal((await store.authenticate({ token }, ctx))?.app.lastUsedAt, now);
	});

	it("allows at most 100 active apps per person, counting concurrent issues and freeing idle slots", async (t) => {
		const person = ids.person("many");
		const issue = () => store.issue({ person, ...grant }, ctx);
		let now = Date.now();
		t.mock.method(Date, "now", () => now);
		const tokens = await Promise.all(Array.from({ length: 99 }, issue));
		const race = await Promise.allSettled([issue(), issue()]);
		assert.equal(race.filter((r) => r.status === "fulfilled").length, 1);
		await refused(issue(), "invalid", "appLimit");
		await store.issue({ person: ids.person("another"), ...grant }, ctx);
		const day = 24 * 60 * 60_000;
		now += 399 * day;
		assert.ok(await store.authenticate(tokens[0]!, ctx));
		now += day;
		assert.equal(await store.authenticate(tokens[1]!, ctx), null);
		await issue();
		assert.equal((await store.apps.ofPerson.page({ person }, 100, ctx)).items.length, 2);
		now += 399 * day;
		assert.equal(await store.authenticate(tokens[0]!, ctx), null);
	});

	it("rechecks ownership and revocation when an authenticated call starts, keeping prior activity", async () => {
		const person = ids.person("owner");
		const { token, row, call } = await issued(person);
		const other = ids.person("other");
		assert.equal(await store.revoke({ person: other, app: row.app }, ctx), false);
		await refused(store.start({ ...call, person: other }, ctx));
		assert.ok(await store.authenticate({ token }, ctx));
		const action = await store.start(call, ctx);
		assert.equal(await store.revoke({ person, app: row.app }, ctx), true);
		await refused(store.start(call, ctx));
		assert.equal(await store.authenticate({ token }, ctx), null);
		await store.finish({ action, outcome: "failed" }, ctx);
		const { items } = await store.activity.ofPerson.page({ person }, 10, ctx);
		assert.deepEqual(items, [
			{ action, app: row.app, label: row.label, ...target, at: items[0]?.at, outcome: "failed" },
		]);
		assert.deepEqual((await store.activity.ofPerson.page({ person: other }, 1, ctx)).items, []);
	});

	it("removes credentials and history with their person, even if a call finishes later", async () => {
		const ada = (await person(shared, { name: "Ada" }, ctx)).person;
		const a = await issued(ada);
		const b = await issued(ids.person("Bo"));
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

	it("cleans up people removed while disabled, including history after revocation, and keeps other grants", async (t) => {
		const first = await world(ctx, [plugin]);
		t.after(() => first.close(ctx));
		const apps = await first.host.get(AppStore, {}, ctx);
		const active = await issued((await person(first, { name: "Ada" }, ctx)).person, apps);
		const revoked = await issued((await person(first, { name: "Bo" }, ctx)).person, apps);
		const kept = await issued((await person(first, { name: "Cy" }, ctx)).person, apps);
		for (const app of [active, revoked, kept]) await apps.start(app.call, ctx);
		await apps.revoke({ app: revoked.row.app, person: revoked.call.person }, ctx);
		await first.stop(ctx);
		const off = await world(ctx, [], { at: first.path });
		t.after(() => off.close(ctx));
		await removePerson(off, active.call.person);
		await removePerson(off, revoked.call.person);
		await off.stop(ctx);
		const next = await world(ctx, [plugin], { at: first.path });
		t.after(() => next.close(ctx));
		const loaded = await next.host.get(AppStore, {}, ctx);
		const history = (person: PersonId) => loaded.activity.ofPerson.page({ person }, 1, ctx);
		await eventually(
			() => history(revoked.call.person),
			(page) => page.items.length === 0,
		);
		assert.equal(await loaded.authenticate({ token: active.token }, ctx), null);
		assert.deepEqual((await history(active.call.person)).items, []);
		assert.ok(await loaded.authenticate({ token: kept.token }, ctx));
		assert.equal((await history(kept.call.person)).items.length, 1);
		await eventually(
			() => next.host.references(People).value.length,
			(held) => held === 0,
		);
		await next.stop(ctx);
		assert.deepEqual(next.errors, []);
	});

	it("keeps the opt-in, grant and action through reload and restart", async () => {
		const first = await world(ctx, [plugin]);
		try {
			const apps = await first.host.get(AppStore, {}, ctx);
			assert.equal(apps.allowGuests.value, false);
			await apps.setAllowGuests({ allow: true }, ctx);
			const { person } = await owner(first, ctx);
			const issued = await apps.issue({ person, ...grant }, ctx);
			const found = await apps.authenticate(issued, ctx);
			assert.ok(found);
			const action = await apps.start({ person, app: found.app.app, ...target }, ctx);
			await first.reload(plugin.name, ctx);
			assert.equal(apps.allowGuests.value, true);
			await apps.finish({ action, outcome: "completed" }, ctx);
			await first.stop(ctx);
			const next = await world(ctx, [plugin], { at: first.path });
			try {
				const loaded = await next.host.get(AppStore, {}, ctx);
				assert.equal(loaded.allowGuests.value, true);
				assert.equal((await loaded.authenticate(issued, ctx))?.app.app, found.app.app);
				assert.equal((await loaded.activity.ofPerson.page({ person }, 1, ctx)).items[0]?.outcome, "completed");
			} finally {
				await next.close(ctx);
			}
		} finally {
			await first.close(ctx);
		}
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
			const { token } = await apps.issue({ ...grant, person }, ctx);
			const saved = recording.unrecorded(`SELECT * FROM "${APPS}"`).get()!;
			assert.equal(saved.hash, hashToken(token));
			assert.ok(!Object.values(saved).includes(token));
			const plans = await recording.plansOf(() => apps.authenticate({ token }, ctx));
			assert.equal(plans.length, 1);
			assert.ok(plans[0]![0]?.startsWith(`SEARCH ${APPS} USING PRIMARY KEY `));
			await apps.issue({ ...grant, person }, ctx);
			const app = (await apps.authenticate({ token }, ctx))!.app.app;
			const now = Date.now();
			t.mock.method(Date, "now", () => now);
			const start = () => apps.start({ person, app, ...target }, ctx);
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
			await assertPlans(recording, [
				["apps.ofPerson", pages(apps.apps.ofPerson, { person }), `${APPS}:by_person_created`],
				["apps.one", first(apps.apps.one, { person, app }), undefined],
				["activity.ofPerson", pages(apps.activity.ofPerson, { person }), `${ACTIVITY}:by_person_sequence`],
			]);
			// The restart pass skips both ranges (two apps, 200 actions) with one seek past each person.
			recording.runs.length = 0;
			await host.reload([RUNTIME, THINGS, { ...plugin, facet: { ...plugin.facet } }], ctx);
			await eventually(
				() => recording.runs.length >= 4 && host.references(People).value.length === 0,
				(done) => done,
			);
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
