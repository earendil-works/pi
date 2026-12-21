// The activation pass of what things run (`runs-pass.ts`, target §4 "Device policy"): as the store goes live, each
// live row of a kind whose things run something and whose fact isn't set (an older thing, a change a crash cut) is
// handed to the kind's `recover`; settled rows are never read, so a kinds change after the pass reads none; a row whose
// recovery fails stays as it is and the pass goes on, page after page to the last. An archived row waits for its restore (also across a reopening
// while archived), which asks a pass over the kinds of the rows it brings back still to settle, none when there are
// none.

import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, it } from "node:test";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	defineFacet,
	type KindName,
	method,
	obj,
	type PiRoamPrincipal,
	plugin,
	type Source,
	str,
	type ThingId,
	until,
	viewer,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { ThingBlocks, Things, thingServer } from "@earendil-works/pi-roam/v1/server";
import { ids, within } from "@earendil-works/pi-roam/v1/testing";
import { ThingsStore } from "../../src/things/contract.server.ts";
import { type PassOver, RUNS_PASS_ROWS, RunsPass } from "../../src/things/runs-pass.ts";
import { NO_PARENT } from "../../src/things/tables.ts";
import { eventually } from "../until.ts";
import { TestArea } from "./kinds.ts";

/** Waits until `check` holds (polled: no watchable says a row's fact). */
const settled = (check: () => Promise<boolean>) => eventually(check, (ok) => ok);

import { type World, world } from "./world.ts";

const testNames = plugin("test");
const label = (key: string) => ({ namespace: "test", key, params: [] });

/** A kind whose things run a URL. */
const Server = testNames.thing("passed-server", {
	version: 1,
	input: obj({ url: str() }),
	methods: { ping: method(undefined, str()) },
	ticks: { use: { label: label("use"), gives: ["ping"], atLeast: viewer } },
});

/** A second kind whose things run a URL: what a pass over only the server kind leaves alone. */
const Other = testNames.thing("passed-other", {
	version: 1,
	input: obj({ url: str() }),
	methods: { ping: method(undefined, str()) },
	ticks: { use: { label: label("use"), gives: ["ping"], atLeast: viewer } },
});

/** The things `recover` was handed, in order; `failing`: the one it refuses. */
const RECOVERED: ThingId[] = [];
let failing: ThingId | undefined;

/** The kinds' policy part: `recover` marks and settles a thing at its input's URL (as an owner's store would). */
const POLICY = {
	restrict: {
		runs: {
			prepared: obj({ url: str() }),
			prepare: async ({ url }: { url: string }) => ({ url }),
			runsOf: ({ url }: { url: string }) => ({ kind: "url", url }) as const,
			recover: async (thing: ThingId, ctx: Ctx<PiRoamPrincipal>) => {
				RECOVERED.push(thing);
				if (thing === failing) throw new Error("the document can't be read");
				const things = await ctx.get(Things, {});
				const { token } = await things.markRuns({ thing }, ctx);
				await things.settleRuns({ thing, token, current: { kind: "known", runs: URL_A } }, ctx);
			},
		},
	},
};

/** The kinds' plugin. */
const SERVER = {
	name: "roam-test-passed-server",
	facet: defineFacet((host) => {
		thingServer(host, Server, { policy: POLICY, implement: () => ({ ping: async () => "pong" }) });
		thingServer(host, Other, { policy: POLICY, implement: () => ({ ping: async () => "pong" }) });
	}),
};

const URL_A = { kind: "url", url: "https://a.test/" } as const;
const BY: Source = { kind: "plugin", plugin: ids.plugin("test.maker") };

let w: World | undefined;

afterEach(async () => {
	await w?.close(context);
	w = undefined;
	RECOVERED.length = 0;
	failing = undefined;
});

/** A host with the server kind on the store at `at` (a new one when none). */
async function open(at?: string): Promise<World> {
	return world(context, [SERVER], at === undefined ? {} : { at });
}

/**
 * Makes `count` server things in Pi and `archived` more in an area archived, and stops the host, keeping its store,
 * their facts unset there as an older version's things have them.
 */
async function olderThings(
	count: number,
	archived = 0,
): Promise<{ readonly path: string; readonly made: ThingId[]; readonly area: WorkspaceId }> {
	const first = await open();
	const store = await first.host.get(ThingsStore, {}, context);
	const pi = (await store.workspaces.children.page({ parent: NO_PARENT }, 1, context)).items[0]!.workspace;
	const area = await store.makeWorkspace(
		{ kind: TestArea.name, workspace: pi, name: "Archived", input: {}, by: BY },
		context,
	);
	const made: ThingId[] = [];
	for (let i = 0; i < count + archived; i++)
		made.push(
			await store.make(
				{ kind: Server.name, name: `s${i}`, workspace: i < count ? pi : area, input: { url: URL_A.url }, by: BY },
				context,
			),
		);
	if (archived > 0) await store.setArchived({ parent: pi, workspace: area, archived: true }, context);
	await first.stop(context);
	// As an older version wrote them: no fact.
	const db = new DatabaseSync(first.path);
	try {
		db.prepare(
			`UPDATE "pi.things.store:pi.things.things" SET "runsState" = 0, "runs" = NULL, "runs$v" = NULL WHERE "kind" = ?`,
		).run(Server.name);
	} finally {
		db.close();
	}
	RECOVERED.length = 0;
	return { path: first.path, made, area };
}

describe("the activation pass", () => {
	it("hands every unjudged row of a runs kind to its recover as the store goes live, and settles them", async () => {
		const { path, made } = await olderThings(3);
		w = await open(path);
		const things = await w.host.get(Things, {}, context);
		for (const thing of made)
			await settled(async () => (await things.judgedRow({ thing }, context))?.runsState === 1);
		assert.deepEqual([...RECOVERED].sort(), [...made].sort(), "each unjudged row is recovered once");
	});

	it("goes on past a row whose recovery fails, which stays unjudged", async () => {
		const { path, made } = await olderThings(2);
		failing = made[0];
		w = await open(path);
		const things = await w.host.get(Things, {}, context);
		await settled(async () => (await things.judgedRow({ thing: made[1]! }, context))?.runsState === 1);
		assert.equal(
			(await things.judgedRow({ thing: made[0]! }, context))?.runsState,
			0,
			"the failed row stays unjudged",
		);
	});

	it("pages past a full first page whose first row fails, to the last row", async () => {
		// One more than a page (`PASS_PAGE`, 100): the first row by id fails, the last one is on the second page.
		const { path, made } = await olderThings(101);
		const sorted = [...made].sort();
		failing = sorted[0];
		w = await open(path);
		const things = await w.host.get(Things, {}, context);
		await settled(async () => (await things.judgedRow({ thing: sorted.at(-1)! }, context))?.runsState === 1);
		assert.equal(
			(await things.judgedRow({ thing: failing! }, context))?.runsState,
			0,
			"the failed row stays unjudged",
		);
		// A later pass (the kinds' seeding done) hands the failed row on again: each row at least once.
		assert.deepEqual([...new Set(RECOVERED)].sort(), sorted, "every row handed to recover");
	});

	it("defers an archived row to its restore, also across a reopening while archived", async () => {
		const { path, made, area } = await olderThings(1, 1);
		const [live, archived] = made as [ThingId, ThingId];
		w = await open(path);
		const things = await w.host.get(Things, {}, context);
		const store = await w.host.get(ThingsStore, {}, context);
		// The live row settled: the pass ran, and left the archived one alone.
		await settled(async () => (await things.judgedRow({ thing: live }, context))?.runsState === 1);
		assert.deepEqual(RECOVERED, [live]);
		const pi = (await store.workspaces.children.page({ parent: NO_PARENT }, 1, context)).items[0]!.workspace;
		const blocks = await w.host.get(ThingBlocks, { thing: archived, kind: Server.name }, context);
		await store.setArchived({ parent: pi, workspace: area, archived: false }, context);
		await until(blocks.judged, (j) => j.runs !== null, within("recovered once restored", context));
		assert.deepEqual(RECOVERED, [live, archived]);
		blocks.release();
	});

	it("recovers a row marked before its archive once it is restored, on a running store", async () => {
		w = await open();
		const store = await w.host.get(ThingsStore, {}, context);
		const things = await w.host.get(Things, {}, context);
		const pi = (await store.workspaces.children.page({ parent: NO_PARENT }, 1, context)).items[0]!.workspace;
		const area = await store.makeWorkspace(
			{ kind: TestArea.name, workspace: pi, name: "Archived", input: {}, by: BY },
			context,
		);
		const thing = await store.make(
			{ kind: Server.name, name: "s", workspace: area, input: { url: URL_A.url }, by: BY },
			context,
		);
		// A change cut by a crash, then the area archived.
		await things.markRuns({ thing }, context);
		await store.setArchived({ parent: pi, workspace: area, archived: true }, context);
		await store.setArchived({ parent: pi, workspace: area, archived: false }, context);
		const blocks = await w.host.get(ThingBlocks, { thing, kind: Server.name }, context);
		await until(blocks.judged, (j) => j.block === null, within("recovered once restored, while running", context));
		assert.deepEqual(RECOVERED, [thing]);
		blocks.release();
	});

	it("runs over only the kinds of the rows to settle a restore brings back, none for nothing to settle", async (t) => {
		const passes: { readonly over: PassOver; readonly done: Promise<void> }[] = [];
		const run = RunsPass.prototype.run;
		t.mock.method(RunsPass.prototype, "run", function (this: RunsPass, over: PassOver, ctx: Ctx<PiRoamPrincipal>) {
			const done = run.call(this, over, ctx);
			passes.push({ over, done });
			return done;
		});
		w = await open();
		const store = await w.host.get(ThingsStore, {}, context);
		const things = await w.host.get(Things, {}, context);
		const pi = (await store.workspaces.children.page({ parent: NO_PARENT }, 1, context)).items[0]!.workspace;
		const area = async (name: string) =>
			store.makeWorkspace({ kind: TestArea.name, workspace: pi, name, input: {}, by: BY }, context);
		const [held, empty] = [await area("Held"), await area("Empty")];
		const make = (kind: KindName, workspace: WorkspaceId) =>
			store.make({ kind, name: "s", workspace, input: { url: URL_A.url }, by: BY }, context);
		const [server, other] = [await make(Server.name, held), await make(Other.name, pi)];
		// The pass as the store went live is over: what is marked from now on waits for a pass asked.
		await Promise.all(passes.map(({ done }) => done));
		await things.markRuns({ thing: server }, context);
		await things.markRuns({ thing: other }, context);
		for (const workspace of [held, empty])
			await store.setArchived({ parent: pi, workspace, archived: true }, context);
		await store.setArchived({ parent: pi, workspace: empty, archived: false }, context);
		await store.setArchived({ parent: pi, workspace: held, archived: false }, context);
		const blocks = await w.host.get(ThingBlocks, { thing: server, kind: Server.name }, context);
		await until(blocks.judged, (j) => j.block === null, within("recovered once restored", context));
		await Promise.all(passes.map(({ done }) => done));
		assert.deepEqual(
			passes.slice(1).map(({ over }) => (over.kind === "all" ? "all" : [...over.kinds])),
			[[Server.name]],
			"one pass, over the restored row's kind",
		);
		assert.deepEqual(RECOVERED, [server], "the other kind's row left to its own triggers");
		blocks.release();
	});

	it("reads only the rows not settled on a later kinds change", async () => {
		const { path, made } = await olderThings(2);
		w = await open(path);
		const things = await w.host.get(Things, {}, context);
		for (const thing of made)
			await settled(async () => (await things.judgedRow({ thing }, context))?.runsState === 1);
		// One change cut by a crash: marked, never settled.
		await things.markRuns({ thing: made[0]! }, context);
		const before = w.count(RUNS_PASS_ROWS);
		await w.reload(SERVER.name, context);
		await settled(async () => (await things.judgedRow({ thing: made[0]! }, context))?.runsState === 1);
		assert.equal(
			w.count(RUNS_PASS_ROWS) - before,
			1,
			"a kinds change's pass reads the one row not settled, no other",
		);
	});
});
