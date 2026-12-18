// Device policy in the things store, read from a device policy folder of the test's own (`thingsHost`'s `admin`, target
// §4 "Device policy: a kind an admin may restrict"): a thing of a kind the policy lets nobody make gives no answer, to
// server code neither, and answers again once the file relaxes; a kind the policy refuses to make is refused to a
// caller with the policy's reason, and named in `ThingKindsView.policies`; a change of what a thing runs is judged
// against `allow` at once; the report says what applied. What a thing's answer gives elsewhere (a Viewer's Share list
// of it, an open invite preview, an open move preview) follows its judgement: withdrawn while it is blocked, back once
// it is let in. A make refusal changing asks again only each workspace's own offer and the role places asking for that
// kind. A registration change (a kind uninstalled, or reloaded to take restrictions) is judged at once, also while
// another kind's seeding holds the kinds' seeding open; a workspace make requiring an answer on a thing whose kind
// unregisters while its `making` awaits is refused at the commit, the thing still recorded. A policy change routes each
// changed Global row once to each view below it, unrelated answers kept as they were. The judgements' memo lets a
// superseded snapshot go while the rows it judged live.

import assert from "node:assert/strict";
import { mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	callerKeyOf,
	BACKGROUND_CONTEXT as context,
	defineFacet,
	editor,
	InvitePreview,
	type KindName,
	mayMake,
	method,
	NO_GROUP,
	obj,
	type PersonId,
	plugin,
	type Reference,
	RolePlaces,
	type Source,
	str,
	type ThingId,
	ThingKindsView,
	until,
	viewer,
	Workspace,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { Gives, ServerRuntime, ThingBlocks, Things, thingServer } from "@earendil-works/p4/v1/server";
import { ids, within } from "@earendil-works/p4/v1/testing";
import { PolicySnapshots, ThingsStore } from "../../src/things/contract.server.ts";
import { NO_KIND } from "../../src/things/contract.ts";
import { ShareList, ThingsList } from "../../src/things/lists.ts";
import { MovePreview } from "../../src/things/moves.ts";
import { thingsPlugin } from "../../src/things/plugin.ts";
import type { PolicyReport } from "../../src/things/policy-report.ts";
import { ROLE_PLACES_LINES } from "../../src/things/role-places.ts";
import { NO_PARENT } from "../../src/things/tables.ts";
import type { Answers } from "../../src/things/world.ts";
import { WORLD_REJUDGE_ROUTED } from "../../src/things/world.ts";
import { recording } from "../observer.ts";
import { collected, eventually } from "../until.ts";
import { BOARD_PATH, Board, FIXED, FIXED_FACET, resetFixed, TestArea, TestRoom } from "./kinds.ts";
import { type World, world, worldWithEngine } from "./world.ts";

const testNames = plugin("test");
const label = (key: string) => ({ namespace: "test", key, params: [] });

/** A kind whose things run something (a URL) and that people may make. */
const Server = testNames.thing("policed-server", {
	version: 1,
	make: { atLeast: editor },
	input: obj({ url: str() }),
	methods: { ping: method(undefined, str()) },
	ticks: { use: { label: label("use"), gives: ["ping"], atLeast: viewer } },
});

/** The server kind's plugin: what a thing runs is its input's URL; `recover` settles nothing (no document). */
const SERVER = {
	name: "p4-test-policed-server",
	facet: defineFacet((host) =>
		thingServer(host, Server, {
			policy: {
				restrict: {
					runs: {
						prepared: obj({ url: str() }),
						prepare: async ({ url }) => ({ url }),
						runsOf: ({ url }) => ({ kind: "url", url }),
						recover: async () => {},
					},
				},
			},
			implement: () => ({ ping: async () => "pong" }),
		}),
	),
};

const BY: Source = { kind: "plugin", plugin: ids.plugin("test.maker") };
const A = { kind: "url", url: "https://a.test/" } as const;

let admin: string;
let w: World;
let store: Reference<typeof ThingsStore>;
let things: Reference<typeof Things>;
let pi: WorkspaceId;

/** Writes the device policy's `pi.json` with `kinds`. */
const policy = (kinds: object) => writeFile(join(admin, "pi.json"), JSON.stringify({ kinds }), { mode: 0o600 });

beforeEach(async () => {
	admin = await realpath(await mkdtemp(join(tmpdir(), "p4-admin-")));
	w = await world(context, [SERVER], { admin: { folder: admin } });
	store = await w.host.get(ThingsStore, {}, context);
	things = await w.host.get(Things, {}, context);
	pi = (await store.workspaces.children.page({ parent: NO_PARENT }, 1, context)).items[0]!.workspace;
});

afterEach(async () => {
	await w.close(context);
	await rm(admin, { recursive: true, force: true });
});

/** A server thing in Pi, its fact settled at `A`. */
async function server(): Promise<ThingId> {
	const thing = await store.make(
		{ kind: Server.name, name: "s", workspace: pi, input: { url: A.url }, by: BY },
		context,
	);
	const { token } = await things.markRuns({ thing }, context);
	await things.settleRuns({ thing, token, current: { kind: "known", runs: A } }, context);
	return thing;
}

/** A person with `role` in Pi. */
async function person(role: "viewer" | "editor"): Promise<PersonId> {
	const id = await store.createPerson({ name: role, madeBy: BY }, context);
	await store.setRole({ workspace: pi, party: { kind: "person", person: id }, role, source: BY, by: BY }, context);
	return id;
}

describe("a blocked thing", () => {
	it("gives no answer, to server code neither, and answers again once the policy relaxes", async () => {
		const thing = await server();
		const ada = await person("viewer");
		const gives = await w.host.get(
			Gives,
			{ workspace: pi, callerKey: callerKeyOf({ kind: "person", person: ada }) },
			context,
		);
		const blocks = await w.host.get(ThingBlocks, { thing, kind: Server.name }, context);
		const held = w.host.hold(Server.contract, { workspace: pi, thing }, context);
		await until(held.state, (state) => state.kind === "live", within("held as server code", context));
		assert.ok(gives.answers.value[thing] !== undefined);

		await policy({ [Server.name]: { make: "none" } });
		await until(blocks.judged, (j) => j.block?.reason === "noMake", within("blocked by device policy", context));
		assert.equal(blocks.judged.value.block?.by, "admin");
		await until(gives.answers, (answers) => answers[thing] === undefined, within("the answer withdrawn", context));
		await until(held.state, (state) => state.kind !== "live", within("server code's hold denied", context));

		await policy({});
		await until(gives.answers, (answers) => answers[thing] !== undefined, within("answered again", context));
		await until(held.state, (state) => state.kind === "live", within("server code's hold admitted again", context));
		gives.release();
		blocks.release();
		held.release();
	});

	it("is judged against allow as soon as what it runs changes", async () => {
		await policy({ [Server.name]: { allow: [{ url: "https://a.test/" }] } });
		const thing = await server();
		const blocks = await w.host.get(ThingBlocks, { thing, kind: Server.name }, context);
		await until(blocks.judged, (j) => j.block === null, within("allowed at a.test", context));
		const { token } = await things.markRuns({ thing }, context);
		await things.settleRuns(
			{ thing, token, current: { kind: "known", runs: { kind: "url", url: "https://b.test/" } } },
			context,
		);
		await until(blocks.judged, (j) => j.block?.reason === "notAllowed", within("refused at b.test", context));
		blocks.release();
	});
});

describe("the judgements' memo", () => {
	it("lets a superseded snapshot go while a row it judged lives, unread since", async () => {
		const thing = await server();
		const owner = await store.machineOwner({}, context);
		const callerKey = callerKeyOf({ kind: "person", person: owner.person });
		await policy({ [Server.name]: { allow: [{ url: "https://b.test/" }] } });
		await until(store.policyReport, (r) => allowed(r, 1), within("allow b.test installed", context));
		// Read through a handle of its own, not kept: a registry keeps the table it last read until it is read again.
		const snapshot = async () => (await w.host.registry(PolicySnapshots, context)).value;
		const was = new WeakRef((await snapshot())!);
		assert.equal(await things.answerOf({ workspace: pi, thing, callerKey }, context), null, "judged under it");
		await policy({ [Server.name]: { allow: [{ url: "https://b.test/" }, { url: A.url }] } });
		await until(store.policyReport, (r) => allowed(r, 2), within("the relaxed policy installed", context));
		assert.notEqual(await snapshot(), was.deref(), "a new snapshot installed");
		assert.equal(await collected([was]), true, "the superseded snapshot collected");
	});
});

/** Whether report `report` has `Server` restricted to `count` allowed matchers. */
function allowed(report: PolicyReport | null, count: number): boolean {
	return report?.kinds.find(({ name }) => name === Server.name)?.restriction?.allow === count;
}

/** A seeded kind whose seed's `making` waits for `seeding.gate`: a kinds change's seeding held open. */
const Seed = testNames.thing("policed-seed", {
	version: 1,
	input: obj({}),
	seed: { name: "Seed", input: {} },
	methods: { hello: method() },
	ticks: { use: { label: label("use"), gives: ["hello"] } },
});

/** The seed's `making` started (`started`), and what it waits for (`gate`). */
type Seeding = { readonly started: PromiseWithResolvers<void>; readonly gate: PromiseWithResolvers<void> };

/** The board's plugin reloaded with `Seed` beside it, its seed's making held open: resolves once it waits. */
async function seedingHeld(): Promise<Seeding> {
	const seeding: Seeding = { started: Promise.withResolvers(), gate: Promise.withResolvers() };
	await w.reload(
		BOARD_PATH,
		context,
		defineFacet((host) =>
			thingServer(host, Seed, {
				making: async () => {
					seeding.started.resolve();
					await seeding.gate.promise;
				},
				implement: () => ({ hello: async () => null }),
			}),
		),
	);
	await seeding.started.promise;
	return seeding;
}

describe("a registration change", () => {
	it("an uninstall while another kind seeds judges a held thing unregistered and withdraws its answer", async () => {
		await policy({ [Server.name]: { allow: [{ url: A.url }] } });
		await until(
			store.policyReport,
			(r) => r?.kinds.some((k) => k.name === Server.name) === true,
			within("allow", context),
		);
		const thing = await server();
		const blocks = await w.host.get(ThingBlocks, { thing, kind: Server.name }, context);
		const owner = await store.machineOwner({}, context);
		const gives = await w.host.get(
			Gives,
			{ workspace: pi, callerKey: callerKeyOf({ kind: "person", person: owner.person }) },
			context,
		);
		assert.equal(blocks.judged.value.block, null);
		const seeding = await seedingHeld();
		try {
			await w.reload(
				SERVER.name,
				context,
				defineFacet(() => {}),
			);
			await until(
				blocks.judged,
				(j) => j.block?.reason === "unregistered",
				within("unregistered while another kind seeds", context),
			);
			await until(
				gives.answers,
				(a) => a[thing] === undefined,
				within("withdrawn while another kind seeds", context),
			);
		} finally {
			seeding.gate.resolve();
		}
		blocks.release();
		gives.release();
	});

	it("an uninstall judges a held thing unregistered while anything is restricted", async () => {
		await policy({ [Server.name]: { allow: [{ url: A.url }] } });
		await until(
			store.policyReport,
			(r) => r?.kinds.some((k) => k.name === Server.name) === true,
			within("allow", context),
		);
		const thing = await server();
		const blocks = await w.host.get(ThingBlocks, { thing, kind: Server.name }, context);
		assert.equal(blocks.judged.value.block, null);
		await w.reload(
			SERVER.name,
			context,
			defineFacet(() => {}),
		);
		await until(blocks.judged, (j) => j.block?.reason === "unregistered", within("judged unregistered", context));
		const fresh = await w.host.get(ThingBlocks, { thing, kind: Server.name }, context);
		assert.equal(fresh.judged.value.block?.reason, "unregistered");
		blocks.release();
		fresh.release();
	});

	it("an uninstalled kind's thing stays listed, unavailable, while its answer and ThingBlocks withhold it", async () => {
		await policy({ [Server.name]: { allow: [{ url: A.url }] } });
		await until(
			store.policyReport,
			(r) => r?.kinds.some((k) => k.name === Server.name) === true,
			within("allow", context),
		);
		const thing = await server();
		const owner = await store.machineOwner({}, context);
		const blocks = await w.host.get(ThingBlocks, { thing, kind: Server.name }, context);
		const gives = await w.host.get(
			Gives,
			{ workspace: pi, callerKey: callerKeyOf({ kind: "person", person: owner.person }) },
			context,
		);
		await w.host.root(
			async (ctx) => {
				const list = await ctx.get(ThingsList, { workspace: pi, kind: NO_KIND, from: "" });
				(await list.list.watch(ctx)).start(async () => {});
				const rowOf = (rows: typeof list.list.value) => rows.rows.find((row) => row.thing === thing);
				await until(list.list, (rows) => rowOf(rows)?.available === true, within("listed, available", ctx));
				await w.reload(
					SERVER.name,
					context,
					defineFacet(() => {}),
				);
				await until(blocks.judged, (j) => j.block?.reason === "unregistered", within("unregistered", ctx));
				await until(gives.answers, (a) => a[thing] === undefined, within("no answer while unregistered", ctx));
				await until(
					list.list,
					(rows) => rowOf(rows)?.available === false,
					within("still listed, unavailable, while unregistered", ctx),
				);
			},
			context,
			{ principal: { kind: "person", person: owner.person, name: "Ann" } },
		);
		blocks.release();
		gives.release();
	});

	it("a kind reloaded to take an installed restriction while another seeds is blocked at once, to server code too", async () => {
		const thing = await server();
		await w.reload(
			SERVER.name,
			context,
			defineFacet((host) => thingServer(host, Server, { implement: () => ({ ping: async () => "pong" }) })),
		);
		await policy({ [Server.name]: { make: "none" } });
		await until(
			store.policyReport,
			(r) => r?.kinds.some((k) => k.name === Server.name && k.problems.length > 0) === true,
			within("not restrictable yet", context),
		);
		const owner = await store.machineOwner({}, context);
		const gives = await w.host.get(
			Gives,
			{ workspace: pi, callerKey: callerKeyOf({ kind: "person", person: owner.person }) },
			context,
		);
		assert.ok(gives.answers.value[thing] !== undefined);
		const seeding = await seedingHeld();
		try {
			await w.reload(SERVER.name, context, SERVER.facet);
			await until(gives.answers, (a) => a[thing] === undefined, within("blocked while another kind seeds", context));
		} finally {
			seeding.gate.resolve();
		}
		await assert.rejects(
			w.host.get(Server.contract, { workspace: pi, thing }, context).then((held) => held.ping!(context)),
			{ code: "forbidden" },
		);
		gives.release();
	});
});

describe("what a thing's answer gives elsewhere", () => {
	it("a Viewer's Share list of a thing empties while it is blocked, by a mark or the policy, and fills again", async () => {
		const thing = await server();
		const ada = await person("viewer");
		await w.host.root(
			async (ctx) => {
				const share = await ctx.get(ShareList, { workspace: pi, thing });
				(await share.list.watch(ctx)).start(async () => {});
				await until(share.list, (l) => l.rows.length > 0, within("Ada's Share list", ctx));
				const { token } = await things.markRuns({ thing }, context);
				await until(share.list, (l) => l.rows.length === 0, within("empty while marked", ctx));
				await store.renamePerson({ person: ada, name: "Ada renamed" }, context);
				await things.settleRuns({ thing, token, current: { kind: "known", runs: A } }, context);
				await until(
					share.list,
					(l) => l.rows.some((row) => row.name === "Ada renamed"),
					within("filled once settled, with the new name", ctx),
				);
				await policy({ [Server.name]: { make: "none" } });
				await until(share.list, (l) => l.rows.length === 0, within("empty while the policy blocks it", ctx));
				await policy({});
				await until(share.list, (l) => l.rows.length > 0, within("filled once the policy relaxes", ctx));
			},
			context,
			{ principal: { kind: "person", person: ada, name: "Ada" } },
		);
	});

	it("an open invite preview drops the ticks a blocked thing gave and gets them back", async () => {
		const thing = await server();
		const owner = await store.machineOwner({}, context);
		await w.host.root(
			async (ctx) => {
				const preview = await ctx.get(InvitePreview, {
					workspace: pi,
					thing: ids.thing(""),
					group: NO_GROUP,
					role: "viewer",
				});
				(await preview.things.watch(ctx)).start(async () => {});
				const ticks = (rows: typeof preview.things.value) =>
					rows.rows.find((row) => row.thing === thing)?.ticks ?? [];
				await until(preview.things, (rows) => ticks(rows).includes("use"), within("the preview's ticks", ctx));
				const { token } = await things.markRuns({ thing }, context);
				await until(preview.things, (rows) => ticks(rows).length === 0, within("none while marked", ctx));
				await things.settleRuns({ thing, token, current: { kind: "known", runs: A } }, context);
				await until(preview.things, (rows) => ticks(rows).includes("use"), within("back once settled", ctx));
				await policy({ [Server.name]: { make: "none" } });
				await until(
					preview.things,
					(rows) => ticks(rows).length === 0,
					within("none while the policy blocks", ctx),
				);
			},
			context,
			{ principal: { kind: "person", person: owner.person, name: "Ann" } },
		);
	});

	it("an open move preview leaves out a blocked thing, by a mark or the policy, and lists it again", async () => {
		const area = (name: string, workspace: WorkspaceId) =>
			store.makeWorkspace({ kind: TestArea.name, name, workspace, input: {}, by: BY }, context);
		const parent = await area("From", pi);
		const workspace = await area("Moved", parent);
		const thing = await store.make(
			{ kind: Server.name, name: "s", workspace: parent, input: { url: A.url }, by: BY },
			context,
		);
		const first = await things.markRuns({ thing }, context);
		await things.settleRuns({ thing, token: first.token, current: { kind: "known", runs: A } }, context);
		const owner = await store.machineOwner({}, context);
		await w.host.root(
			async (ctx) => {
				const preview = await ctx.get(MovePreview, { parent, workspace, to: pi });
				(await preview.report.watch(ctx)).start(async () => {});
				const listed = (report: typeof preview.report.value) => report.things.some((row) => row.thing === thing);
				await until(preview.report, listed, within("the preview lists it", ctx));
				const { token } = await things.markRuns({ thing }, context);
				await until(preview.report, (r) => !listed(r), within("left out while marked", ctx));
				await things.settleRuns({ thing, token, current: { kind: "known", runs: A } }, context);
				await until(preview.report, listed, within("listed once settled", ctx));
				await policy({ [Server.name]: { make: "none" } });
				await until(preview.report, (r) => !listed(r), within("left out while the policy blocks", ctx));
				await policy({});
				await until(preview.report, listed, within("listed once the policy relaxes", ctx));
			},
			context,
			{ principal: { kind: "person", person: owner.person, name: "Ann" } },
		);
	});
});

describe("a policy change", () => {
	it("re-answers by key only the views that hold the changed kind's things, no view asked whole", async () => {
		const ada = await person("viewer");
		const key = callerKeyOf({ kind: "person", person: ada });
		const area = (name: string) =>
			store.makeWorkspace({ kind: TestArea.name, workspace: pi, name, input: {}, by: BY }, context);
		const [here, elsewhere] = [await area("here"), await area("elsewhere")];
		const thing = await store.make(
			{ kind: Server.name, name: "s", workspace: here, input: { url: A.url }, by: BY },
			context,
		);
		const gives = await w.host.get(Gives, { workspace: here, callerKey: key }, context);
		// A sibling's view: none of the kind's things comes down to it.
		const other = await w.host.get(Gives, { workspace: elsewhere, callerKey: key }, context);
		await until(gives.answers, (answers) => answers[thing] !== undefined, within("answered", context));
		const [asks, rejudged] = [w.count(thingsPlugin.id("world-asks")), w.count(thingsPlugin.id("world-rejudged"))];
		// An allow that refuses what it runs: no make refusal of the catalog changes.
		await policy({ [Server.name]: { allow: [{ url: "https://elsewhere.test/" }] } });
		await until(gives.answers, (answers) => answers[thing] === undefined, within("the answer withdrawn", context));
		assert.equal(w.count(thingsPlugin.id("world-asks")) - asks, 0, "no view is asked whole for a policy change");
		assert.equal(
			w.count(thingsPlugin.id("world-rejudged")) - rejudged,
			1,
			"only the view holding the kind's thing is re-answered",
		);
		gives.release();
		other.release();
	});

	it("routes each changed Global row to each view below it once, unrelated answers kept as they were", async () => {
		const ada = await person("viewer");
		const key = callerKeyOf({ kind: "person", person: ada });
		const servers = [await server(), await server(), await server()];
		const boards: ThingId[] = [];
		for (let n = 0; n < 20; n++)
			boards.push(await store.make({ kind: Board.name, name: `b${n}`, workspace: pi, input: {}, by: BY }, context));
		const area = await store.makeWorkspace(
			{ kind: TestArea.name, workspace: pi, name: "area", input: {}, by: BY },
			context,
		);
		// Pi's view and its child's, each answering the Global rows: three servers among twenty boards.
		const views = [
			await w.host.get(Gives, { workspace: pi, callerKey: key }, context),
			await w.host.get(Gives, { workspace: area, callerKey: key }, context),
		];
		for (const view of views)
			await until(
				view.answers,
				(answers) => [...servers, ...boards].every((thing) => answers[thing] !== undefined),
				within("answered", context),
			);
		const before = views.map((view) => view.answers.value);
		const [asks, rejudged, routed] = [
			w.count(thingsPlugin.id("world-asks")),
			w.count(thingsPlugin.id("world-rejudged")),
			w.count(WORLD_REJUDGE_ROUTED),
		];
		await policy({ [Server.name]: { allow: [{ url: "https://elsewhere.test/" }] } });
		for (const view of views)
			await until(
				view.answers,
				(answers) => servers.every((thing) => answers[thing] === undefined),
				within("withdrawn", context),
			);
		assert.equal(w.count(thingsPlugin.id("world-asks")) - asks, 0, "no view asked whole");
		assert.equal(w.count(thingsPlugin.id("world-rejudged")) - rejudged, 2, "each view re-answered once");
		assert.equal(
			w.count(WORLD_REJUDGE_ROUTED) - routed,
			6,
			"three changed rows, two views: six pairs routed, no board",
		);
		views.forEach((view, at) => {
			for (const board of boards)
				assert.equal(view.answers.value[board], before[at]![board], "an unrelated answer kept as it was");
		});
		for (const view of views) view.release();
	});
});

describe("a workspace make's requirement", () => {
	beforeEach(async () => {
		// This describe's own world: the fixed things' plugin beside the server kind's, for a room whose `making` waits.
		await w.close(context);
		w = await world(context, [SERVER, FIXED_FACET], { admin: { folder: admin } });
		store = await w.host.get(ThingsStore, {}, context);
		things = await w.host.get(Things, {}, context);
		pi = (await store.workspaces.children.page({ parent: NO_PARENT }, 1, context)).items[0]!.workspace;
		resetFixed();
	});

	it("on a thing whose kind unregisters while `making` awaits is refused at the commit, the thing still recorded", async () => {
		await policy({ [Server.name]: { allow: [{ url: A.url }] } });
		await until(
			store.policyReport,
			(report) => report?.kinds.some(({ name }) => name === Server.name) === true,
			within("the restriction installed", context),
		);
		const thing = await server();
		const ed = await person("editor");
		FIXED.requires = [{ kind: "answer", workspace: pi, thing, caller: { kind: "person", person: ed } }];
		const gate = Promise.withResolvers<void>();
		FIXED.gate = gate.promise;
		const room = {
			kind: TestRoom.name,
			name: "Room",
			workspace: pi,
			input: {},
			by: { kind: "person" as const, person: ed },
		};
		const made = store.makeWorkspace(room, context).then(
			() => "made",
			(error: Error & { readonly details?: { readonly message?: { readonly key?: string } } }) =>
				error.details?.message?.key ?? error.message,
		);
		await eventually(
			() => FIXED.making.length,
			(making) => making > 0,
		);
		// Its kind's plugin reloaded without it while the room's `making` waits: judged unregistered.
		const blocks = await w.host.get(ThingBlocks, { thing, kind: Server.name }, context);
		await w.reload(
			SERVER.name,
			context,
			defineFacet(() => {}),
		);
		await until(blocks.judged, ({ block }) => block?.reason === "unregistered", within("unregistered", context));
		gate.resolve();
		assert.equal(await made, "requirementLost", "refused at the commit: a version-0 answer is no leave");
		assert.ok(
			w.rows("things").some((row) => row.thing === thing),
			"the thing still recorded (its listing as unavailable: the uninstalled kind's case above)",
		);
		blocks.release();
	});
});

describe("a kind the policy refuses to make", () => {
	it("is refused to a caller with the policy's reason, and named in the kinds view", async () => {
		const ed = await person("editor");
		await policy({ [Server.name]: { make: "none" } });
		const view = await w.host.get(ThingKindsView, {}, context);
		await until(
			view.policies,
			(policies) => policies[Server.name] !== undefined,
			within("the kinds view names the refusal", context),
		);
		assert.deepEqual(view.policies.value[Server.name], { key: "policyNoMake", by: "admin" });
		const caller = { kind: "person", person: ed } as const;
		await assert.rejects(
			store.make(
				{ kind: Server.name, name: "x", workspace: pi, input: { url: A.url }, by: caller, caller },
				context,
			),
			(error: Error & { details?: { message?: { key?: string } } }) => {
				assert.equal(
					error.details?.message?.key,
					"policyNoMake",
					"a caller's make is refused with the policy's reason",
				);
				return true;
			},
		);
		view.release();
	});
});

describe("a make refusal changing", () => {
	it("leaves an owner's Selection while device policy holds the thing back, and comes back once it relaxes", async () => {
		await w.close(context);
		const caught = await worldWithEngine(context, [SERVER], { admin: { folder: admin } });
		w = caught.w;
		store = await w.host.get(ThingsStore, {}, context);
		things = await w.host.get(Things, {}, context);
		pi = (await store.workspaces.children.page({ parent: NO_PARENT }, 1, context)).items[0]!.workspace;
		const thing = await server();
		const owner = (await store.machineOwner({}, context)).person;
		const view = caught.engine.views.open("servers", {
			viewer: { kind: "person", person: owner },
			under: pi,
			depth: "below",
			rows: { kind: "kinds", kinds: [Server.name] },
			sort: [],
		});
		// No watchable shows a Selection's rows here: polled, the last miss printed if it never comes.
		const shows = (rows: number) =>
			eventually(() => {
				if (view.rows.length !== rows)
					throw new Error(`the owner's Selection shows ${view.rows.length}, not ${rows}`);
			});
		assert.equal(view.rows.length, 1, `the owner's Selection shows ${thing}`);
		await policy({ [Server.name]: { make: "none" } });
		await shows(0);
		await policy({});
		await shows(1);
	});

	it("tells a view once when one install changes its workspace's offer and a thing's answer", async () => {
		await w.close(context);
		const caught = await worldWithEngine(context, [SERVER], { admin: { folder: admin } });
		w = caught.w;
		store = await w.host.get(ThingsStore, {}, context);
		things = await w.host.get(Things, {}, context);
		pi = (await store.workspaces.children.page({ parent: NO_PARENT }, 1, context)).items[0]!.workspace;
		const thing = await server();
		const owner = (await store.machineOwner({}, context)).person;
		const heard = recording<Answers>();
		const held = (await caught.engine.attach(pi, { kind: "person", person: owner }, heard))!;
		const told = (answers: Answers) => [answers[thing] !== undefined, answers[pi]?.makes?.includes(Server.name)];
		assert.deepEqual(told(held.value), [true, true]);
		await policy({ [Server.name]: { make: "none" } });
		await eventually(
			() => heard.values.length,
			(values) => values > 0,
		);
		assert.deepEqual(heard.values.map(told), [[false, false]], "one answer with both");
		held.detach();
	});

	it("asks again only what reads it: each workspace's own offer and the role places asking for that kind", async () => {
		const ed = await person("editor");
		await w.host.root(
			async (ctx) => {
				const workspace = await ctx.get(Workspace, { workspace: pi });
				(await workspace.makes!.watch(ctx)).start(async () => {});
				const places = async (makes: KindName) => {
					const list = await ctx.get(RolePlaces, {
						under: pi,
						kind: "",
						containers: false,
						makes,
						activity: false,
					});
					(await list.list.watch(ctx)).start(async () => {});
					await until(list.list, (l) => l !== undefined, within("role places", ctx));
					return list;
				};
				const servers = await places(Server.name);
				await places(Board.name);
				await until(workspace.makes!, (makes) => mayMake(makes, Server), within("Server offered", ctx));
				assert.equal(servers.list.value.rows.length, 1);
				const lines = w.count(ROLE_PLACES_LINES);
				const asks = w.count(thingsPlugin.id("world-asks"));
				await policy({ [Server.name]: { make: "none" } });
				await until(workspace.makes!, (makes) => !mayMake(makes, Server), within("Server not offered", ctx));
				await until(servers.list, (l) => l.rows.length === 0, within("no place to make a server", ctx));
				// The one line of Pi, walked again for the servers' role places only; no view asked whole.
				assert.equal(w.count(ROLE_PLACES_LINES) - lines, 1, "only the role places asking for the refused kind");
				assert.equal(w.count(thingsPlugin.id("world-asks")) - asks, 0, "no view asked whole");
			},
			context,
			{ principal: { kind: "person", person: ed, name: "Ed" } },
		);
	});
});

describe("the report", () => {
	it("counts what device policy restricts", async () => {
		await policy({ [Server.name]: { allow: [{ url: "https://a.test/" }, { url: "https://c.test/" }] } });
		const report = await until(
			store.policyReport,
			(r) => r?.kinds.some(({ name }) => name === Server.name) === true,
			within("the report names the kind", context),
		);
		assert.deepEqual(report?.kinds.find(({ name }) => name === Server.name)?.restriction, {
			make: "kind",
			allow: 2,
			deny: 0,
			by: "admin",
		});
		// pi.json's report kept by the reader: the store's entries for the kind, the store's reporter not pending.
		const config = (await w.host.registry(ServerRuntime, context)).value.config;
		const file = (await config.reports(context)).find(({ name }) => name === "pi.json");
		assert.deepEqual(
			file?.entries
				.filter(({ at }) => at === `/kinds/${Server.name}/allow`)
				.map(({ reporter, status }) => [reporter, status]),
			[["pi.things.policy", "applied"]],
			"the reader keeps the store's report",
		);
		assert.ok(!file?.pending.includes("pi.things.policy"));
	});
});
