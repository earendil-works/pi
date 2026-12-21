// Pending makes (`pending-makes.ts`, target §4, §8, §23): a make is two persisted jobs. A crash while `making` waits
// leaves its `making` job cut off: the next start abandons it and runs its kind's `deleted` (for a workspace made with
// a fixed thing, each part's: the workspace kind's and the fixed thing's); a reload of the things plugin meanwhile does
// the same, and the make makes nothing. A crash after the commit leaves its `made` job: the next start runs `made`
// again. A failing `made` is tried again with backoff, its attempts and last error kept in its state (`madePending`);
// it waits while its kind's plugin is gone and runs once it is back, and waits too, reported, while the kind's code
// can't read its stored input, until code that can is back; a removal of the thing before its `made` succeeded aborts
// it, and its hook never starts after the thing went. A making job whose start is refused leaves nothing behind. A
// workspace kind's `made` runs the same way, with the new workspace and its parent and no input: after the commit,
// again after a throw and after a crash, never for a refused make, ended by the workspace's removal, an archive of its
// subtree waiting for it.

import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, it, type TestContext } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	defineFacet,
	type KindName,
	obj,
	plugin,
	type Reference,
	type Source,
	str,
	type ThingId,
	type ThingOrWorkspaceId,
	until,
	untilAborted,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { thingServer, type WorkspaceHooks, workspaceServer } from "@earendil-works/pi-roam/v1/server";
import { ids, within } from "@earendil-works/pi-roam/v1/testing";
import { ThingKinds, ThingsStore, WorkspaceKinds } from "../../src/things/contract.server.ts";
import { FIRST_DELAY } from "../../src/things/jobs.ts";
import { PendingMakesRun } from "../../src/things/pending-makes.ts";
import { thingsPlugin } from "../../src/things/plugin.ts";
import { NO_PARENT } from "../../src/things/tables.ts";
import { TreeWrites } from "../../src/things/tree.ts";
import { eventually } from "../until.ts";
import {
	FIXED,
	FIXED_FACET,
	Fixture,
	MADE,
	resetFixed,
	Seeded,
	SPACES_PLUGIN,
	spacesFacet,
	TestArea,
	TestRoom,
	TestStudio,
} from "./kinds.ts";
import { type World, world } from "./world.ts";

const testNames = plugin("test");

const BY: Source = { kind: "plugin", plugin: ids.plugin("test.maker") };

let w: World;
let store: Reference<typeof ThingsStore>;
let pi: WorkspaceId;

/** The things store and Pi of `on`. */
async function open(on: World): Promise<void> {
	w = on;
	store = await w.host.get(ThingsStore, {}, context);
	pi = (await store.workspaces.children.page({ parent: NO_PARENT }, 1, context)).items[0]!.workspace;
}

beforeEach(async () => {
	// The only reload of the store must cut off a making hook held past the drain bound.
	await open(await world(context, [], { reloadDrainTimeout: 5 }));
	MADE.making.length = 0;
	MADE.made.length = 0;
	MADE.deleted.length = 0;
	MADE.madeFails = 0;
	MADE.calls = 0;
	MADE.gate = undefined;
	MADE.madeGate = undefined;
});

afterEach(() => w.close(context));

/** Stops the world and opens one on its file (a restart); the first is closed with the case. */
async function restart(t: TestContext, more: Parameters<typeof world>[1] = []): Promise<void> {
	const first = w;
	await first.stop(context);
	await open(await world(context, more, { at: first.path }));
	const second = w;
	t.after(() => first.close(context));
	w = second;
}

/** A seeded thing made in Pi by server code. */
const seeded = (text = "") =>
	store.make({ kind: Seeded.name, name: "s", workspace: pi, input: { text }, by: BY }, context);

describe("a crash", () => {
	it("while `making` waited: the next start runs its kind's `deleted`, and its job settles", async (t) => {
		const gate = Promise.withResolvers<void>();
		MADE.gate = gate.promise;
		const making = seeded();
		await eventually(
			() => MADE.making.length,
			(n) => n === 1,
		);
		// What a crash now leaves on disk: a copy of the store as it is (the row written before `making`, no commit).
		const crashed = join(await mkdtemp(join(tmpdir(), "pi-roam-crash-")), "store.sqlite");
		t.after(() => rm(dirname(crashed), { recursive: true, force: true }));
		const db = new DatabaseSync(w.path, { readOnly: true });
		db.exec(`VACUUM INTO '${crashed}'`);
		db.close();
		gate.resolve();
		await making;
		const first = w;
		await open(await world(context, [], { at: crashed }));
		t.after(async () => {
			await w.stop(context);
			w = first;
		});
		await eventually(
			() => MADE.deleted,
			(deleted) => deleted.includes(MADE.making[0]!),
		);
		await eventually(
			() => w.runs("pi.things.retire"),
			(n) => n === 0,
		);
		assert.deepEqual(
			w.rows("things").filter(({ kind }) => kind === Seeded.name),
			[],
		);
	});

	it("while a fixed thing's `making` waited: the next start runs its kind's `deleted` and the workspace kind's", async (t) => {
		await w.close(context);
		await open(await world(context, [FIXED_FACET]));
		await until(await w.host.registry(WorkspaceKinds, context), (kinds) => kinds.has(TestRoom.name), context);
		resetFixed();
		const gate = Promise.withResolvers<void>();
		FIXED.fixtureGate = gate.promise;
		const making = store.makeWorkspace(
			{ kind: TestRoom.name, name: "Room", workspace: pi, input: {}, by: BY },
			context,
		);
		// The room's `making` ran, the fixture's waits: each written down as its own `pi.things.making`
		// job.
		await eventually(
			() => FIXED.making.length,
			(n) => n === 2,
		);
		assert.equal(w.runs("pi.things.making"), 2);
		const crashed = join(await mkdtemp(join(tmpdir(), "pi-roam-crash-")), "store.sqlite");
		t.after(() => rm(dirname(crashed), { recursive: true, force: true }));
		const db = new DatabaseSync(w.path, { readOnly: true });
		db.exec(`VACUUM INTO '${crashed}'`);
		db.close();
		gate.resolve();
		await making;
		const first = w;
		await open(await world(context, [FIXED_FACET], { at: crashed }));
		t.after(async () => {
			await w.stop(context);
			w = first;
		});
		// Both parts' `deleted`, after the restart: the room's and its fixed thing's.
		await eventually(
			() => [...FIXED.deleted].sort().join(),
			(deleted) => deleted === [...FIXED.making].sort().join(),
		);
		assert.deepEqual(
			[
				w.rows("workspaces").filter(({ kind }) => kind === TestRoom.name),
				w.rows("things").filter(({ kind }) => kind === Fixture.name),
			],
			[[], []],
		);
	});

	it("a reload of the things plugin while `making` waits: the stopped make is cleaned up, and it makes nothing", async () => {
		const gate = Promise.withResolvers<void>();
		MADE.gate = gate.promise;
		const making = seeded().then(
			() => "made",
			() => "refused",
		);
		await eventually(
			() => MADE.making.length,
			(n) => n === 1,
		);
		// The store object stops with the make under way: its next attempt abandons it, and its cleanup runs.
		await w.reload("pi.things", context);
		await eventually(
			() => MADE.deleted,
			(deleted) => deleted.includes(MADE.making[0]!),
		);
		gate.resolve();
		assert.equal(await making, "refused");
		assert.deepEqual(
			w.rows("things").filter(({ kind }) => kind === Seeded.name),
			[],
		);
	});

	it("right after the commit (its `making` job not settled yet): the next start runs `made`, no `deleted`", async (t) => {
		const crashed = join(await mkdtemp(join(tmpdir(), "pi-roam-crash-")), "store.sqlite");
		t.after(() => rm(dirname(crashed), { recursive: true, force: true }));
		// What a crash at the moment the make's commit returned leaves on disk: the thing and its `made` job committed,
		// its `making` job still running.
		const settled = PendingMakesRun.prototype.settled;
		t.mock.method(PendingMakesRun.prototype, "settled", function (this: PendingMakesRun, thing: ThingId) {
			const db = new DatabaseSync(w.path, { readOnly: true });
			db.exec(`VACUUM INTO '${crashed}'`);
			db.close();
			settled.call(this, thing);
		});
		const thing = await seeded("x");
		t.mock.restoreAll();
		const first = w;
		await open(await world(context, [], { at: crashed }));
		t.after(async () => {
			await w.stop(context);
			w = first;
		});
		assert.ok(w.rows("things").some((row) => row.thing === thing));
		// The `making` job is abandoned at the start: its `finish` finds the thing standing and clears nothing.
		await eventually(
			() => w.count(thingsPlugin.id("making-abandoned")),
			(n) => n === 1,
		);
		await eventually(
			() => MADE.made,
			(made) => made.includes(`${thing} x`),
		);
		assert.deepEqual([MADE.deleted, w.runs("pi.things.retire")], [[], 0]);
	});

	it("after the commit: the next start runs `made`", async (t) => {
		MADE.madeFails = 1_000;
		const thing = await seeded("first");
		await eventually(
			() => store.madePending.value.map(({ attempts }) => attempts),
			(a) => a[0] === 1,
		);
		await restart(t);
		MADE.madeFails = 0;
		await eventually(
			() => MADE.made,
			(made) => made.includes(`${thing} first`),
		);
		await eventually(
			() => store.madePending.value.length,
			(n) => n === 0,
		);
	});
});

describe("a making job's start", () => {
	it("refused: the make throws, and the store object keeps nothing of it", async (t) => {
		const begin = PendingMakesRun.prototype.begin;
		let thing: ThingOrWorkspaceId | undefined;
		// The start's commit refused: as a cancelled call's, its transaction never runs.
		t.mock.method(
			PendingMakesRun.prototype,
			"begin",
			function (this: PendingMakesRun, ...[make, ctx]: Parameters<typeof begin>) {
				thing = make.thing;
				return begin.call(this, make, { ...ctx, abortSignal: AbortSignal.abort() });
			},
		);
		const forgotten: unknown[] = [];
		const remove = Map.prototype.delete;
		t.mock.method(Map.prototype, "delete", function (this: Map<unknown, unknown>, key: unknown) {
			if (key === thing) forgotten.push(key);
			return remove.call(this, key);
		});
		await assert.rejects(seeded("x"));
		assert.deepEqual([MADE.making, forgotten], [[], [thing]]);
	});
});

describe("a crash loop", () => {
	it("five crashes in a row during `made`: it starts again, and in that incarnation waits for new code", async (t) => {
		// The hook never returns: each copy of the store is a crash while it runs.
		MADE.madeGate = new Promise<void>(() => {});
		t.after(() => {
			MADE.madeGate = undefined;
		});
		const thing = await seeded("loop");
		await eventually(
			() => MADE.calls,
			(n) => n === 1,
		);
		const opened: World[] = [];
		t.after(() => Promise.all(opened.map((each) => each.close(context))));
		let crashes = 0;
		for (;;) {
			const crashed = join(await mkdtemp(join(tmpdir(), "pi-roam-loop-")), "store.sqlite");
			t.after(() => rm(dirname(crashed), { recursive: true, force: true }));
			const db = new DatabaseSync(w.path, { readOnly: true });
			db.exec(`VACUUM INTO '${crashed}'`);
			db.close();
			if (opened.length > 0) await w.stop(context);
			const calls = MADE.calls;
			await open(await world(context, [], { at: crashed }));
			opened.push(w);
			// Rerun (its hook called again), or at the limit ended and chained (reported `job_interrupted`).
			const resumed = await eventually(
				() => (MADE.calls > calls ? "ran" : w.errors.some(({ kind }) => kind === "job_interrupted") ? "limit" : ""),
				(outcome) => outcome !== "",
			);
			if (resumed === "limit") break;
			crashes++;
		}
		assert.equal(crashes, 4);
		// The chained run is there and, in the incarnation of the crash loop, waits: no hook until new code registers.
		await eventually(
			() => store.madePending.value.map((pending) => pending.thing),
			(things) => things.includes(thing),
		);
		await eventually(
			() => w.count(thingsPlugin.id("made-waits")),
			(n) => n > 0,
		);
		const calls = MADE.calls;
		MADE.madeGate = undefined;
		await w.reload(SPACES_PLUGIN, context);
		await eventually(
			() => MADE.made,
			(made) => made.includes(`${thing} loop`),
		);
		assert.equal(MADE.calls, calls + 1);
	});
});

/** The first failure committed, while the case holds the retry on its clock. */
async function failedOnce() {
	const pending = await until(
		store.madePending,
		(rows) => rows[0]?.attempts === 1,
		within("first made failure", context),
	);
	// Let the job that committed the state arm its timer before the clock moves.
	await new Promise((resolve) => setImmediate(resolve));
	return pending;
}

/** Pass the job's first backoff on the case's clock. */
function retry(t: TestContext): void {
	t.mock.timers.tick(FIRST_DELAY);
	t.mock.timers.reset();
}

describe("`made`", () => {
	// The store jobs' real 1 s and 2 s backoffs. Other retries advance the clock after the failure committed.
	it("is tried again with backoff until it succeeds, its attempts and last error kept meanwhile (slow)", async () => {
		MADE.madeFails = 2;
		const thing = await seeded();
		await eventually(
			() => store.madePending.value.map(({ attempts, error }) => `${attempts} ${error}`),
			(rows) => rows[0] === "1 the seed could not be made",
		);
		await eventually(
			() => MADE.made,
			(made) => made.includes(`${thing} `),
		);
		await eventually(
			() => store.madePending.value.length,
			(n) => n === 0,
		);
	});

	/** A seed whose first try failed and whose next try is waiting on the missing plugin. */
	async function waitingForPlugin(t: TestContext): Promise<ThingId> {
		t.mock.timers.enable({ apis: ["setTimeout"] });
		MADE.madeFails = 1;
		const thing = await seeded();
		await failedOnce();
		assert.equal(MADE.calls, 1);
		// Gone: its next try waits for it, and runs no hook.
		const waits = w.count(thingsPlugin.id("made-waits"));
		await w.reload(
			SPACES_PLUGIN,
			context,
			defineFacet(() => {}),
		);
		await until(
			await w.host.registry(ThingKinds, context),
			(kinds) => !kinds.has(Seeded.name),
			within("the seed kind gone", context),
		);
		retry(t);
		await eventually(
			() => w.count(thingsPlugin.id("made-waits")),
			(n) => n > waits,
		);
		return thing;
	}

	it("waits while its kind's plugin is gone, and runs once it is back", async (t) => {
		const thing = await waitingForPlugin(t);
		assert.deepEqual([MADE.calls, MADE.made], [1, []]);
		assert.equal(store.madePending.value.length, 1);
		await w.reload(SPACES_PLUGIN, context, spacesFacet);
		await eventually(
			() => MADE.made,
			(made) => made.join() === `${thing} `,
		);
		await eventually(
			() => store.madePending.value.length,
			(n) => n === 0,
		);
	});

	it("reads the thing again after waiting for its plugin: removed meanwhile, its hook never starts", async (t) => {
		const thing = await waitingForPlugin(t);
		// The removal commits; its abort of the waiting run has not come (held), as after a commit not yet followed.
		t.mock.method(PendingMakesRun.prototype, "removed", () => {});
		await store.remove({ workspace: pi, thing }, context);
		const tries = w.count(thingsPlugin.id("made-tries"));
		await w.reload(SPACES_PLUGIN, context, spacesFacet);
		await eventually(
			() => w.count(thingsPlugin.id("made-tries")),
			(n) => n > tries,
		);
		assert.deepEqual([MADE.calls, MADE.made], [1, []]);
	});

	it("waiting for its plugin, ends when the thing is removed", async (t) => {
		const thing = await waitingForPlugin(t);
		// Its removal aborts the waiting `made`: nothing pending is left behind, waiting for a plugin forever.
		await store.remove({ workspace: pi, thing }, context);
		await eventually(
			() => store.madePending.value.length,
			(n) => n === 0,
		);
		assert.deepEqual(MADE.made, []);
	});

	it("a removal of many pending things aborts their `made` in one pass over the runs", async (t) => {
		MADE.madeFails = 1_000;
		const team = await store.makeWorkspace(
			{ kind: TestArea.name, name: "T", workspace: pi, input: {}, by: BY },
			context,
		);
		const things: ThingId[] = [];
		for (const name of ["a", "b", "c"]) {
			things.push(await store.make({ kind: Seeded.name, name, workspace: team, input: {}, by: BY }, context));
		}
		await eventually(
			() => store.madePending.value.length,
			(n) => n === 3,
		);
		const removed = t.mock.method(PendingMakesRun.prototype, "removed");
		await store.removeWorkspace({ workspace: team }, context);
		await eventually(
			() => store.madePending.value.length,
			(n) => n === 0,
		);
		// The three things went in one write of the removal: one call names them all.
		const sets = removed.mock.calls.map((call) => call.arguments[0] as ReadonlySet<string>);
		assert.equal(sets.filter((set) => things.some((thing) => set.has(thing))).length, 1);
		assert.ok(things.every((thing) => sets.some((set) => set.has(thing))));
	});

	it("never runs for a thing removed before it succeeded", async () => {
		MADE.madeFails = 1;
		const thing = await seeded();
		await eventually(
			() => MADE.calls,
			(n) => n === 1,
		);
		// The removal aborts its `made`, waiting for its next try: it is gone, and runs no hook.
		await store.remove({ workspace: pi, thing }, context);
		await eventually(
			() => store.madePending.value.length,
			(n) => n === 0,
		);
		assert.deepEqual([MADE.calls, MADE.made], [1, []]);
	});
});

describe("a `made` running when its thing is removed (target §22)", () => {
	it("is counted: the thing's `deleted` runs again after it settles, and what it wrote late goes", async (t) => {
		const wrote = new Set<string>();
		const deleted: string[] = [];
		const entered = Promise.withResolvers<void>();
		const gate = Promise.withResolvers<void>();
		const Slow = testNames.thing("slow", { version: 1, ticks: {} });
		// Its `made` doesn't heed the removal's abort (a native step under way): it writes once its step is done.
		const slow = defineFacet((host) =>
			thingServer(host, Slow, {
				implement: () => ({}),
				made: async ({ thing }) => {
					entered.resolve();
					await gate.promise;
					wrote.add(thing);
				},
				deleted: async (thing) => {
					deleted.push(thing);
					wrote.delete(thing);
				},
			}),
		);
		// A world with the slow kind in place of the case's; the case's own is closed with it.
		const first = w;
		t.after(() => first.close(context));
		await open(await world(context, [{ name: "test-slow", facet: slow }]));
		const thing = await store.make({ kind: Slow.name, name: "s", workspace: pi, input: {}, by: BY }, context);
		await entered.promise;
		await store.remove({ workspace: pi, thing }, context);
		await eventually(
			() => deleted.length,
			(n) => n === 1,
		);
		gate.resolve();
		await eventually(
			() => w.runs("pi.things.retire"),
			(n) => n === 0,
		);
		assert.deepEqual(deleted, [thing, thing], "the delete runs again after the made beside it");
		assert.equal(wrote.size, 0);
	});
});

describe("a `made` retried after its thing moved out of a removed workspace (target §4's rule)", () => {
	it("writes its thing's rows, and per-workspace rows only as updates: the gone workspace's row stays gone", async (t) => {
		t.mock.method(console, "error", () => {});
		// The kind's store: rows keyed by its thing, and per-workspace rows (one there before the make, as a call on
		// another of its things would have put it) that `workspaceGone` clears.
		const own = new Set<string>();
		const here = new Map<string, number>();
		const entered = Promise.withResolvers<void>();
		const fail = Promise.withResolvers<void>();
		const told = Promise.withResolvers<void>();
		let tries = 0;
		const Mover = testNames.thing("mover", { version: 1, ticks: {} });
		const mover = defineFacet((host) =>
			thingServer(host, Mover, {
				implement: () => ({}),
				made: async ({ thing, workspace }) => {
					if (++tries === 1) {
						entered.resolve();
						await fail.promise;
						throw new Error("try again");
					}
					own.add(thing);
					// The rule: a per-workspace row is updated only while it is there, never put back.
					const count = here.get(workspace);
					if (count !== undefined) here.set(workspace, count + 1);
				},
				workspaceGone: async (workspace) => {
					here.delete(workspace);
					told.resolve();
				},
			}),
		);
		const first = w;
		t.after(() => first.close(context));
		await open(await world(context, [{ name: "test-mover", facet: mover }]));
		const team = await store.makeWorkspace(
			{ kind: TestArea.name, name: "Team", workspace: pi, input: {}, by: BY },
			context,
		);
		here.set(team, 0);
		const thing = await store.make({ kind: Mover.name, name: "m", workspace: team, input: {}, by: BY }, context);
		await entered.promise;
		await store.move({ workspace: pi, from: team, thing }, context);
		await store.removeWorkspace({ workspace: team }, context);
		// The workspace's kinds told it went (its row cleared), then the `made` fails once and is tried again.
		await told.promise;
		t.mock.timers.enable({ apis: ["setTimeout"] });
		fail.resolve();
		await failedOnce();
		retry(t);
		for (const job of ["pi.things.made", "pi.things.remove", "pi.things.gone", "pi.things.retire"])
			await eventually(
				() => w.runs(job),
				(n) => n === 0,
			);
		// Its `made` succeeded for the thing that lives on; the workspace that went has no row again.
		assert.deepEqual(
			[own.has(thing), here.has(team)],
			[true, false],
			"a made after the move puts no workspace row back",
		);
	});
});

describe("`made` and the code that reads its stored input", () => {
	it("waits, reported, while the kind's new code can't read its stored input; runs when code that can is back", async (t) => {
		const Path = obj({ path: str() });
		const Folder = obj({ folder: str() });
		const declared = (input: typeof Path | typeof Folder) =>
			testNames.thing("upgraded", {
				version: 1,
				make: { atLeast: "editor", for: "people" },
				input,
				ticks: { use: { label: { namespace: "test", key: "use", params: [] } } },
			});
		const seen: string[] = [];
		let fail = true;
		const facetOf = (version: 1 | 2) =>
			defineFacet((host) =>
				thingServer(host, declared(version === 1 ? Path : Folder), {
					implement: () => ({}),
					made: async ({ input }) => {
						if (fail) throw new Error("not yet");
						seen.push(JSON.stringify(input));
					},
				}),
			);
		await w.close(context);
		await open(await world(context, [{ name: "test-upgraded", facet: facetOf(1) }]));
		t.mock.timers.enable({ apis: ["setTimeout"] });
		const made = await store.make(
			{ kind: ids.kind("test.upgraded"), name: "u", workspace: pi, input: { path: "/p" }, by: BY },
			context,
		);
		await failedOnce();
		fail = false;
		// Version 2's input is `{ folder }`: the pending `{ path }` is no input of its; it waits, and is reported.
		const waits = w.count(thingsPlugin.id("made-waits"));
		await w.reload("test-upgraded", context, facetOf(2));
		await until(
			await w.host.registry(ThingKinds, context),
			(kinds) => kinds.get(ids.kind("test.upgraded"))?.value.input === Folder,
			within("the new input registered", context),
		);
		retry(t);
		await eventually(
			() => w.count(thingsPlugin.id("made-waits")),
			(n) => n > waits,
		);
		assert.deepEqual([seen, store.madePending.value.map(({ thing }) => thing)], [[], [made]]);
		await w.reload("test-upgraded", context, facetOf(1));
		await eventually(
			() => seen,
			(inputs) => inputs.join() === JSON.stringify({ path: "/p" }),
		);
	});
});

describe("a workspace kind's `made`", () => {
	/** A world with the fixed things' fixtures (the studio's `made` among them), `FIXED` reset. */
	async function studioWorld(): Promise<void> {
		await w.close(context);
		await open(await world(context, [FIXED_FACET]));
		await until(await w.host.registry(WorkspaceKinds, context), (kinds) => kinds.has(TestStudio.name), context);
		resetFixed();
	}

	/** A studio made in `parent` by server code. */
	const studio = (parent: WorkspaceId) =>
		store.makeWorkspace({ kind: TestStudio.name, name: "Studio", workspace: parent, input: {}, by: BY }, context);

	/** What the studio `made` in `parent` must get, whole: the new workspace (as `thing` too), its parent, its maker. */
	const madeOf = (made: string, parent: WorkspaceId) => [{ thing: made, workspace: made, parent, by: BY }];

	it("runs after the commit, with the new workspace and its parent and no input", async () => {
		await studioWorld();
		const made = await studio(pi);
		await eventually(
			() => FIXED.studioMade.length,
			(n) => n > 0,
		);
		// The whole argument: no input, nothing else.
		assert.deepEqual(FIXED.studioMade, madeOf(made, pi));
		await eventually(
			() => store.madePending.value.length,
			(n) => n === 0,
		);
	});

	it("is tried again after a throw, its attempts kept meanwhile", async (t) => {
		await studioWorld();
		t.mock.timers.enable({ apis: ["setTimeout"] });
		FIXED.studioMadeFails = 1;
		const made = await studio(pi);
		const pending = await failedOnce();
		assert.deepEqual(
			pending.map(({ thing, attempts }) => [thing, attempts]),
			[[made, 1]],
		);
		retry(t);
		await eventually(
			() => FIXED.studioMade.length,
			(n) => n > 0,
		);
		// The whole argument: no input, nothing else.
		assert.deepEqual(FIXED.studioMade, madeOf(made, pi));
	});

	it("runs again at the next start after a crash cut it off", async (t) => {
		await studioWorld();
		FIXED.studioMadeGate = new Promise<void>(() => {});
		const made = await studio(pi);
		await eventually(
			() => store.madePending.value.map(({ thing }) => thing),
			(pending) => pending.join() === made,
		);
		FIXED.studioMadeGate = undefined;
		await restart(t, [FIXED_FACET]);
		await eventually(
			() => FIXED.studioMade.length,
			(n) => n > 0,
		);
		// The whole argument: no input, nothing else.
		assert.deepEqual(FIXED.studioMade, madeOf(made, pi));
		await eventually(
			() => store.madePending.value.length,
			(n) => n === 0,
		);
	});

	it("never runs for a refused make", async () => {
		await studioWorld();
		const leaf = await store.makeWorkspace(
			{ kind: ids.kind("test.leaf"), name: "Leaf", workspace: pi, input: {}, by: BY },
			context,
		);
		// A leaf holds no workspaces: refused in the commit, after the studio's `making` ran.
		await assert.rejects(studio(leaf), /holds no workspaces/);
		assert.equal(w.runs("pi.things.made"), 0);
		assert.deepEqual(FIXED.studioMade, []);
	});

	it("ends when the workspace is removed, and holds an archive of its subtree back until it ran", async () => {
		await studioWorld();
		const gate = Promise.withResolvers<void>();
		FIXED.studioMadeGate = gate.promise;
		const team = await store.makeWorkspace(
			{ kind: TestArea.name, name: "Team", workspace: pi, input: {}, by: BY },
			context,
		);
		const made = await studio(team);
		await eventually(
			() => store.madePending.value.length,
			(n) => n === 1,
		);
		// Its hook runs in the new workspace: archiving it, or the team above it, waits ("still being set up").
		for (const [parent, thing] of [
			[team, made],
			[pi, team],
		] as const) {
			await assert.rejects(
				store.setArchived({ parent, workspace: thing, archived: true }, context),
				/still being made/,
			);
		}
		// Removed while its `made` waits: the run ends, its hook never completes.
		await store.removeWorkspace({ workspace: made }, context);
		await eventually(
			() => store.madePending.value.length,
			(n) => n === 0,
		);
		gate.resolve();
		assert.deepEqual(FIXED.studioMade, []);
	});
	/** A workspace kind of its own (`test.after`), its `made` given per case. */
	const After = testNames.workspace("after", {
		input: obj({}),
		leaf: false,
		make: { atLeast: "editor", for: "people" },
	});

	/** A world serving `After` with `made`; answers its root and a make of `kind` in `parent` by server code. */
	async function afterWorld(made: NonNullable<WorkspaceHooks<unknown>["made"]>) {
		await w.close(context);
		await open(
			await world(context, [
				{ name: "test-after", facet: defineFacet((host) => workspaceServer(host, After, { made })) },
			]),
		);
		await until(await w.host.registry(WorkspaceKinds, context), (kinds) => kinds.has(After.name), context);
		const make = (kind: KindName, parent: WorkspaceId) =>
			store.makeWorkspace({ kind, name: "x", workspace: parent, input: {}, by: BY }, context);
		return make;
	}

	// Astra, ERNDL-1408 round 1.
	it("a removal answers after its workspace's running `made` was told: a hook that heeds its signal sends nothing", async () => {
		const started = Promise.withResolvers<void>();
		const gate = Promise.withResolvers<void>();
		const ended = Promise.withResolvers<void>();
		const sent: string[] = [];
		const make = await afterWorld(async ({ workspace }, ctx) => {
			started.resolve();
			try {
				await Promise.race([gate.promise, untilAborted(ctx)]);
				ctx.abortSignal?.throwIfAborted();
				sent.push(workspace);
			} finally {
				ended.resolve();
			}
		});
		const subject = await make(After.name, pi);
		await started.promise;
		// Children whose lines the sweep clears after the cut: the cut alone must end the job.
		for (let i = 0; i < 8; i++) await make(TestArea.name, subject);
		await store.removeWorkspace({ workspace: subject }, context);
		assert.ok(!w.rows("workspaces").some((row) => row.workspace === subject));
		gate.resolve();
		await ended.promise;
		assert.deepEqual(sent, []);
	});

	// Astra, ERNDL-1408 round 1.
	it("a `made` waiting for its plugin never starts for a workspace below a removed one, its line not swept yet", async (t) => {
		const sent: string[] = [];
		let fails = true;
		const make = await afterWorld(async ({ workspace }) => {
			if (fails) throw new Error("tried again later");
			sent.push(workspace);
		});
		const team = await make(TestArea.name, pi);
		t.mock.timers.enable({ apis: ["setTimeout"] });
		const child = await make(After.name, team);
		await failedOnce();
		// Its plugin goes: the next try waits for it.
		await w.reload(
			"test-after",
			context,
			defineFacet(() => {}),
		);
		await until(
			await w.host.registry(WorkspaceKinds, context),
			(kinds) => !kinds.has(After.name),
			within("the workspace kind gone", context),
		);
		retry(t);
		await eventually(
			() => w.count(thingsPlugin.id("made-waits")),
			(n) => n === 1,
		);
		// The sweep held (each clear refused): the child's line stays on disk below Team's cut line.
		t.mock.method(console, "error", () => {});
		const sweep = t.mock.method(TreeWrites.prototype, "clear", async () => {
			throw new Error("the sweep tries again later");
		});
		await store.removeWorkspace({ workspace: team }, context);
		assert.ok(w.rows("workspaces").some((row) => row.workspace === child));
		fails = false;
		await w.reload(
			"test-after",
			context,
			defineFacet((host) =>
				workspaceServer(host, After, { made: async ({ workspace }) => void sent.push(workspace) }),
			),
		);
		await eventually(
			() => store.madePending.value.length,
			(n) => n === 0,
		);
		sweep.mock.restore();
		assert.deepEqual(sent, []);
	});

	// Astra, ERNDL-1408 round 1.
	it("stores no workspace input; a thing kind of the same name never runs its `made`; the workspace kind's next code does", async (t) => {
		const name = testNames.id("samename");
		const First = testNames.workspace("samename", {
			input: obj({ address: str() }),
			leaf: false,
			make: { atLeast: "editor", for: "people" },
		});
		const Upgraded = testNames.workspace("samename", {
			input: obj({ revision: str() }),
			leaf: false,
			make: { atLeast: "editor", for: "people" },
		});
		const Other = testNames.thing("samename", {
			version: 1,
			ticks: { ok: { label: { namespace: "test", key: "ok", params: [] } } },
		});
		const seen: unknown[] = [];
		await w.close(context);
		const first = defineFacet((host) =>
			workspaceServer(host, First, {
				made: async () => {
					throw new Error("waits for the next registration");
				},
			}),
		);
		await open(await world(context, [{ name: "test-samename", facet: first }]));
		await until(await w.host.registry(WorkspaceKinds, context), (kinds) => kinds.has(ids.kind(name)), context);
		t.mock.timers.enable({ apis: ["setTimeout"] });
		const marker = "UNIQUE_INPUT_NOT_FOR_MADE";
		const made = await store.makeWorkspace(
			{ kind: ids.kind(name), workspace: pi, name: "x", input: { address: marker }, by: BY },
			context,
		);
		await failedOnce();
		// On disk, the pending `made` says what it is of and nothing of the workspace's input.
		const db = new DatabaseSync(w.path, { readOnly: true });
		const rows = db
			.prepare(
				"SELECT r.content FROM chord_revisions r JOIN chord_documents d ON d.id = r.document_id WHERE d.namespace = 'chord.jobs' AND d.kind = 'pi.things.made'",
			)
			.all();
		db.close();
		assert.ok(rows.length > 0);
		for (const row of rows) {
			const record = JSON.parse(String(row.content)) as { args: { thing: ThingId; made: unknown } };
			assert.equal(record.args.thing, made);
			assert.deepEqual(record.args.made, { of: "workspace" });
		}
		// A thing kind of the same name registered in its place: the workspace's `made` waits, never runs there.
		await w.reload(
			"test-samename",
			context,
			defineFacet((host) =>
				thingServer(host, Other, { implement: () => ({}), made: async (args) => void seen.push(args) }),
			),
		);
		await until(
			await w.host.registry(ThingKinds, context),
			(kinds) => kinds.has(Other.name),
			within("the thing kind registered", context),
		);
		retry(t);
		await eventually(
			() => w.count(thingsPlugin.id("made-waits")),
			(n) => n > 0,
		);
		assert.deepEqual([seen, store.madePending.value[0]?.thing], [[], made]);
		// The workspace kind back with another input: it runs there, with no input.
		await w.reload(
			"test-samename",
			context,
			defineFacet((host) => workspaceServer(host, Upgraded, { made: async (args) => void seen.push(args) })),
		);
		await eventually(
			() => store.madePending.value.length,
			(n) => n === 0,
		);
		assert.deepEqual(seen, [{ thing: made, workspace: made, parent: pi, by: BY }]);
	});
	// Astra, ERNDL-1408 round 1: the cut's abort lost to a crash, the run comes back at the next start.
	it("a `made` rerun at the next start never runs for a workspace below a removed one, its line not swept yet", async (t) => {
		const sent: string[] = [];
		let fails = true;
		const made = async ({ workspace }: { readonly workspace: WorkspaceId }) => {
			if (fails) throw new Error("tried again later");
			sent.push(workspace);
		};
		const make = await afterWorld(made);
		const team = await make(TestArea.name, pi);
		const child = await make(After.name, team);
		await eventually(
			() => store.madePending.value[0]?.attempts,
			(attempts) => attempts === 1,
		);
		// The removal commits its cut, and the process ends before the cut's abort (held here); the sweep held too.
		t.mock.method(PendingMakesRun.prototype, "cut", async () => {});
		t.mock.method(console, "error", () => {});
		t.mock.method(TreeWrites.prototype, "clear", async () => {
			throw new Error("the sweep tries again later");
		});
		await store.removeWorkspace({ workspace: team }, context);
		fails = false;
		await restart(t, [{ name: "test-after", facet: defineFacet((host) => workspaceServer(host, After, { made })) }]);
		assert.ok(w.rows("workspaces").some((row) => row.workspace === child));
		await eventually(
			() => store.madePending.value.length,
			(n) => n === 0,
		);
		assert.deepEqual(sent, []);
	});
	/**
	 * A world whose workspace kind's `made` heeds its signal at once, then holds a resource until `close` opens (an
	 * outstanding call); answers A (of that kind) and B (plain), both in Pi, and when the hook was told.
	 */
	async function closingWorld(close: Promise<void>) {
		const started = Promise.withResolvers<void>();
		const told = Promise.withResolvers<void>();
		const make = await afterWorld(async (_made, ctx) => {
			started.resolve();
			await untilAborted(ctx).catch(() => {});
			told.resolve();
			await close;
		});
		const a = await make(After.name, pi);
		const b = await make(TestArea.name, pi);
		await started.promise;
		return { a, b, told: told.promise };
	}

	// Astra, ERNDL-1408 round 1 recheck.
	it("a removal answers once the abort reached its workspace's running `made`, not when the hook's cleanup ends", async () => {
		const close = Promise.withResolvers<void>();
		const { a, told } = await closingWorld(close.promise);
		try {
			await store.removeWorkspace({ workspace: a }, context);
			await told;
		} finally {
			close.resolve();
		}
		// The aborted run ends once its hook does.
		await eventually(
			() => store.madePending.value.length,
			(n) => n === 0,
		);
	});

	// Astra, ERNDL-1408 round 1 recheck.
	it("removing an unrelated workspace never waits for another workspace's `made`", async () => {
		const close = Promise.withResolvers<void>();
		const { a, b, told } = await closingWorld(close.promise);
		try {
			await store.removeWorkspace({ workspace: a }, context);
			await told;
			await store.removeWorkspace({ workspace: b }, context);
			assert.ok(!w.rows("workspaces").some((row) => row.workspace === a || row.workspace === b));
		} finally {
			close.resolve();
		}
		// The aborted run ends once its hook does.
		await eventually(
			() => store.madePending.value.length,
			(n) => n === 0,
		);
	});

	// A bug from ERNDL-1246, found with ERNDL-1408: the sweep's abort was left unhandled and rejected the process.
	it("the store ending while an aborted `made` still runs reports both aborts (the cut's and the sweep's), none unhandled", async (t) => {
		const close = Promise.withResolvers<void>();
		const { a, told } = await closingWorld(close.promise);
		const reports: string[] = [];
		t.mock.method(console, "error", (line: string) => {
			if (line.includes(`aborting the made of ${a}`)) reports.push(line);
		});
		await store.removeWorkspace({ workspace: a }, context);
		await told;
		// The sweep cleared A's line and aborted its `made` again; both aborts wait for the hook to end.
		await eventually(
			() => w.runs("pi.things.remove"),
			(n) => n === 0,
		);
		// The store ends before the hook does.
		const closing = w.close(context);
		close.resolve();
		await closing;
		await eventually(
			() => reports.length,
			(n) => n === 2,
		);
		assert.ok(reports.every((line) => line.includes("pi.things.store: ended")));
		await open(await world(context));
	});
});
