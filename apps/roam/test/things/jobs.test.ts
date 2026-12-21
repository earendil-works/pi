// The things store's persisted jobs (`jobs.ts`, `lifecycle.ts`, `removal.ts`, `persons-removed.ts`): a removed thing's
// delete is resumed after a crash mid-hook; it waits for the kind's plugin and runs once one serves it; a hook that
// throws is tried again until it succeeds, reported each time; a refused make's undo clears what its making prepared,
// even when the call was cancelled. Never given up: a run cut off by five crashes in a row is started again and, in the
// same process, waits for new code: a retire for a reload of its kind's plugin or of the cleanup of an owner holding a
// record of the thing (another kind's or owner's reload is no new code for it), a telling for a reload of a kind's
// plugin (a new registry table showing nothing new is none), a removed persons' run for another `PersonsRemoved` step
// (the same steps in a new table are none), a removal (the store's own code) for the next process; a later process
// start (another incarnation) retries at once,
// and a run past its wait doesn't wait again when a things reload resumes it. A reload of the things plugin while a
// delete hook runs: a question asked meanwhile loads one index (the next store's), and a thing held across it stays
// live (never `failed`): the old store's runs drain as jobs, not in a routine that keeps it serving.
// The four jobs' cases live here, not beside `lifecycle.ts`, `removal.ts` and `persons-removed.ts`: they are one
// schedule over the shared rules of `jobs.ts` (a crash, five in a row through `world.crash`, the chained run's wait,
// `runs(job)`), each job's run the same shape; what removal and the removed persons' steps do apart from their jobs is
// in `removal.test.ts` and `persons-removed.test.ts`.

import assert from "node:assert/strict";
import { afterEach, describe, it, type TestContext } from "node:test";
import {
	type Context,
	callerKeyOf,
	BACKGROUND_CONTEXT as context,
	defineFacet,
	editor,
	method,
	obj,
	type PiRoamPrincipal,
	type PluginFacet,
	type PluginName,
	plugin,
	type Source,
	type ThingId,
	until,
	untilAborted,
	type WorkspaceId,
	withCancel,
} from "@earendil-works/pi-roam/v1";
import {
	Gives,
	PersonsRemoved,
	type ThingCleanup,
	ThingCleanups,
	ThingRecords,
	thingServer,
	workspaceServer,
} from "@earendil-works/pi-roam/v1/server";
import { ids, within } from "@earendil-works/pi-roam/v1/testing";
import { CLEANUP_RERUNS, type RunningCalls, ThingCalls } from "../../src/things/calls.ts";
import { KindHooks, ThingsStore } from "../../src/things/contract.server.ts";
import type { CleanupSource } from "../../src/things/contract.ts";
import { FIRST_DELAY } from "../../src/things/jobs.ts";
import { thingsPlugin } from "../../src/things/plugin.ts";
import { NO_PARENT } from "../../src/things/tables.ts";
import { eventually } from "../until.ts";
import { BOARD_PATH, TestArea } from "./kinds.ts";
import { type World, world } from "./world.ts";

const testNames = plugin("test");

const BY: Source = { kind: "plugin", plugin: ids.plugin("test.maker") };

/** A tick label (no catalog needed here). */
const label = (key: string) => ({ namespace: "test", key, params: [] });

/** A kind whose `deleted` and `workspaceGone` hooks do as `behaviour` says, recording each call. */
const Fragile = testNames.thing("fragile", { version: 1, ticks: { use: { label: label("use") } } });

/** What the hooks do now: hang until cut off, wait for the test even across an abort, throw, or clear. */
let behaviour: "hang" | Promise<void> | "throw" | "clear" = "clear";
/**
 * The things `deleted` was called for, the workspaces `workspaceGone` was, the persons a `PersonsRemoved` step was
 * asked about.
 *
 */
const calls: string[] = [];
const told: string[] = [];
const signedOut: string[] = [];

/** Does as `behaviour` says (deaf to the abort while gated: the store attempt it runs on drains for as long). */
async function behave(ctx: Context): Promise<void> {
	if (behaviour === "throw") throw new Error("not yet");
	if (behaviour === "hang") return untilAborted(ctx);
	if (behaviour !== "clear") await behaviour;
}

const facet = () =>
	defineFacet((host) =>
		thingServer(host, Fragile, {
			implement: () => ({}),
			deleted: async (thing, ctx) => {
				calls.push(thing);
				await behave(ctx);
			},
			workspaceGone: async (workspace, ctx) => {
				told.push(workspace);
				await behave(ctx);
			},
		}),
	);

const PLUGIN = ids.plugin("fragile");

/** The sign-in plugin's place: its `PersonsRemoved` step does as `behaviour` says, recording each call's persons. */
const SIGN_OUTS: PluginFacet<PiRoamPrincipal> = {
	name: "test-persons-removed",
	facet: defineFacet((_host, self) =>
		self.contribute(PersonsRemoved, async (persons, ctx) => {
			signedOut.push(...persons);
			await behave(ctx);
		}),
	),
};

/** The worlds a case opened on one file, closed after it. */
let opened: World[] = [];

afterEach(async () => {
	for (const each of opened.reverse()) await each.close(context);
	opened = [];
	calls.length = 0;
	told.length = 0;
	signedOut.length = 0;
	behaviour = "clear";
});

/** A world with the fragile kind and `more`, on `at` if given. */
async function open(at?: WorkspaceId, more: readonly PluginFacet<PiRoamPrincipal>[] = []): Promise<World> {
	const w = await world(context, [{ name: PLUGIN, facet: facet() }, ...more], at === undefined ? {} : { at });
	opened.push(w);
	return w;
}

/** Pi's id in `w`. */
async function piOf(w: World) {
	const store = await w.host.get(ThingsStore, {}, context);
	return (await store.workspaces.children.page({ parent: NO_PARENT }, 1, context)).items[0]!.workspace;
}

/**
 * Five crashes in a row of `w`, whose job's run is under way, each next start (with `more`) running it again
 * (`again(next, n)`: the n-th run is under way in `next`): the sixth start ends the run `restart_limit`, and its finish
 * starts it again carrying this process's incarnation. The world of that start.
 */
async function crashedFiveTimes(
	w: World,
	again: (next: World, run: number) => Promise<unknown>,
	more: readonly PluginFacet<PiRoamPrincipal>[] = [],
): Promise<World> {
	for (let crash = 1; crash <= 5; crash++) {
		await w.crash(context);
		w = await open(ids.workspace(w.path), more);
		if (crash < 5) await again(w, crash + 1);
	}
	await eventually(() => w.errors.some(({ kind }) => kind === "job_interrupted"), Boolean);
	return w;
}

/** `list` has `count` entries. */
const reached = (list: readonly string[], count: number) =>
	eventually(
		() => list.length,
		(now) => now >= count,
	);

/** The host, its registries and SQLite run in this process: let the current work's microtasks settle. */
const turn = () => new Promise((resolve) => setImmediate(resolve));

/** After a crash limit, a reload or a hook call, nothing more runs and the job is still pending. */
async function waiting(w: World, job: string, list: readonly string[], count: number): Promise<void> {
	await turn();
	assert.equal(list.length, count, "nothing more runs while the run waits");
	assert.equal(w.runs(job), 1, "the run waits for the calls beside it");
}

/** Job `job` has no run left in `w`. */
const settled = (w: World, job: string) =>
	eventually(
		() => w.runs(job),
		(count) => count === 0,
	);

/** A fragile thing made in Pi and removed (its last link): its delete's run started. */
async function removed(w: World) {
	const store = await w.host.get(ThingsStore, {}, context);
	const pi = await piOf(w);
	const thing = await store.make({ kind: Fragile.name, name: "f", workspace: pi, input: {}, by: BY }, context);
	await store.remove({ workspace: pi, thing }, context);
	return thing;
}

/** `calls` has `count` entries. */
const called = (count: number) => reached(calls, count);

/** Nothing more is called: the retire run waits. */
const waits = (w: World, count: number) => waiting(w, "pi.things.retire", calls, count);

/** A removed thing whose `deleted` hangs, cut off by five crashes: the world of the start that chained its run. */
async function retireCrashedFiveTimes(): Promise<{ w: World; thing: ThingId }> {
	behaviour = "hang";
	const first = await open();
	const thing = await removed(first);
	await called(1);
	const w = await crashedFiveTimes(first, (_next, run) => called(run));
	// Started again in this process, carrying its incarnation: it waits for new code, no sixth run.
	await waits(w, 5);
	return { w, thing };
}

describe("a removed thing's delete (`pi.things.retire`)", () => {
	it("is resumed after a crash mid-hook, and its run goes once the hook cleared it", async () => {
		behaviour = "hang";
		const first = await open();
		const thing = await removed(first);
		await called(1);
		await first.crash(context);
		behaviour = "clear";
		const second = await open(ids.workspace(first.path));
		await eventually(
			() => second.runs("pi.things.retire"),
			(count) => count === 0,
		);
		assert.deepEqual(calls, [thing, thing]);
	});

	it("waits for its kind's plugin and runs once one serves it", async () => {
		const w = await open();
		await w.reload(
			PLUGIN,
			context,
			defineFacet(() => {}),
		);
		const store = await w.host.get(ThingsStore, {}, context);
		const pi = (await store.workspaces.children.page({ parent: NO_PARENT }, 1, context)).items[0]!.workspace;
		await w.reload(PLUGIN, context, facet());
		const thing = await store.make({ kind: Fragile.name, name: "f", workspace: pi, input: {}, by: BY }, context);
		await w.reload(
			PLUGIN,
			context,
			defineFacet(() => {}),
		);
		await store.remove({ workspace: pi, thing }, context);
		await waits(w, 0);
		await w.reload(PLUGIN, context, facet());
		await eventually(
			() => w.runs("pi.things.retire"),
			(count) => count === 0,
		);
		assert.deepEqual(calls, [thing]);
	});

	it("tries a hook that throws again until it succeeds, reported each time", async (t: TestContext) => {
		const reported = t.mock.method(console, "error", () => {});
		behaviour = "throw";
		const w = await open();
		// The real 1 s and 2 s backoffs run in pending-makes.test.ts. Let each failure commit before advancing.
		t.mock.timers.enable({ apis: ["setTimeout"] });
		const thing = await removed(w);
		await turn();
		assert.equal(calls.length, 1);
		t.mock.timers.tick(FIRST_DELAY);
		await turn();
		assert.equal(calls.length, 2);
		assert.ok(
			reported.mock.calls.some((call) =>
				String(call.arguments[0]).includes(`the retirement of ${Fragile.name} ${thing}`),
			),
		);
		behaviour = "clear";
		t.mock.timers.tick(2 * FIRST_DELAY);
		t.mock.timers.reset();
		await eventually(
			() => w.runs("pi.things.retire"),
			(count) => count === 0,
		);
		assert.deepEqual(calls, [thing, thing, thing]);
	});

	it("is never given up: five crashes, then no sixth run until new code: a reload of the kind's plugin", async () => {
		const { w, thing } = await retireCrashedFiveTimes();
		// A reload of the kind's plugin is new code: the run goes on and clears.
		behaviour = "clear";
		await w.reload(PLUGIN, context, facet());
		await settled(w, "pi.things.retire");
		assert.deepEqual(
			calls,
			Array.from({ length: 6 }, () => thing),
		);
	});

	it("after five crashes, a reload of another kind's plugin is no new code for it: still no sixth run", async () => {
		const { w } = await retireCrashedFiveTimes();
		// The board's plugin composes new registry entries for every kind, Fragile's contribution unchanged.
		const hooks = await w.host.registry(KindHooks, context);
		const before = hooks.value;
		await w.reload(BOARD_PATH, context);
		await until(hooks, (now) => now !== before, within("the board hooks reloaded", context));
		await waits(w, 5);
	});

	it("after five crashes in a record owner's cleanup, new code is that owner's: another owner's reload is none", async () => {
		const owner = ids.plugin("records");
		const other = ids.plugin("other-records");
		const cleanings: string[] = [];
		/** A record owner whose cleanup does `retire`. */
		const cleanup = (name: PluginName, retire: ThingCleanup["retire"]): PluginFacet<PiRoamPrincipal> => ({
			name,
			facet: defineFacet((_host, self) => self.contribute(ThingCleanups, { owner: name, retire })),
		});
		const hanging = cleanup(owner, async (thing, ctx) => {
			cleanings.push(thing);
			await untilAborted(ctx);
		});
		const unrelated = cleanup(other, async () => {});
		const first = await open(undefined, [hanging, unrelated]);
		const store = await first.host.get(ThingsStore, {}, context);
		const thing = await store.make(
			{ kind: Fragile.name, workspace: await piOf(first), name: "board", input: {}, by: BY },
			context,
		);
		const records = await first.host.get(ThingRecords, {}, context);
		const bound = { owner, thing, token: "receipt" };
		await records.reserve(bound, context);
		await records.commit(bound, context);
		await store.remove({ workspace: await piOf(first), thing }, context);
		await reached(cleanings, 1);
		const w = await crashedFiveTimes(first, (_next, run) => reached(cleanings, run), [hanging, unrelated]);
		await waiting(w, "pi.things.retire", cleanings, 5);
		// Another owner's cleanup, holding no record of the thing, reloaded: not what the retirement runs.
		const cleanups = await w.host.registry(ThingCleanups, context);
		const before = cleanups.value;
		await w.reload(other, context, cleanup(other, async () => {}).facet);
		await until(cleanups, (now) => now !== before, within("the other cleanup reloaded", context));
		await waiting(w, "pi.things.retire", cleanings, 5);
		// The owner's corrected cleanup is new code: the run goes on and clears.
		await w.reload(
			owner,
			context,
			cleanup(owner, async (id, ctx) => {
				cleanings.push(id);
				await (await ctx.get(ThingRecords, {})).remove(bound, ctx);
			}).facet,
		);
		await settled(w, "pi.things.retire");
		assert.equal(cleanings.length, 6);
	});

	it("started again after five crashes, it retries at once in the next process (possibly new code)", async () => {
		const { w, thing } = await retireCrashedFiveTimes();
		// A restart (a clean stop, then a new process): another incarnation, so the run tries at once.
		await w.stop(context);
		behaviour = "clear";
		const next = await open(ids.workspace(w.path));
		await settled(next, "pi.things.retire");
		assert.deepEqual(
			calls,
			Array.from({ length: 6 }, () => thing),
		);
	});

	it("past its wait for new code, a rerun after a things reload doesn't wait again", async () => {
		const { w, thing } = await retireCrashedFiveTimes();
		// New code: the sixth call, on the reloaded kind, hangs again.
		await w.reload(PLUGIN, context, facet());
		await called(6);
		// A reload of the things store cuts that run off; its rerun was let through once and runs at once.
		behaviour = "clear";
		await w.reload("pi.things", context);
		await settled(w, "pi.things.retire");
		assert.deepEqual(
			calls,
			Array.from({ length: 7 }, () => thing),
		);
	});
});

describe("a refused make's undo (`pi.things.retire`)", () => {
	it("clears what the making hook prepared, also when the make's call was cancelled", async () => {
		const prepared = new Set<string>();
		const entered = Promise.withResolvers<void>();
		const Cancelled = testNames.thing("cancelled", { version: 1, ticks: { use: { label: label("use") } } });
		const cancelled = defineFacet((host) =>
			thingServer(host, Cancelled, {
				implement: () => ({}),
				making: async ({ thing }, ctx) => {
					prepared.add(thing);
					entered.resolve();
					await untilAborted(ctx);
					throw new Error("the call was cancelled");
				},
				deleted: async (thing) => void prepared.delete(thing),
			}),
		);
		const w = await open(undefined, [{ name: "cancelled", facet: cancelled }]);
		const store = await w.host.get(ThingsStore, {}, context);
		const call = withCancel(context);
		const make = store.make(
			{ kind: Cancelled.name, name: "c", workspace: await piOf(w), input: {}, by: BY },
			call.context,
		);
		const refused = assert.rejects(make);
		await entered.promise;
		call.cancel();
		await refused;
		await eventually(
			() => prepared.size,
			(left) => left === 0,
		);
		await settled(w, "pi.things.retire");
	});
});

describe("a workspace's removal (`pi.things.remove`) and its telling (`pi.things.gone`)", () => {
	/** A workspace `name` under `parent` in `w`. */
	const space = async (w: World, parent: WorkspaceId, name: string) =>
		(await w.host.get(ThingsStore, {}, context)).makeWorkspace(
			{ kind: TestArea.name, workspace: parent, name, input: {}, by: BY },
			context,
		);

	it("a removal is never given up: five crashes, then no run until the next process (its code is the store's)", async () => {
		const first = await open();
		const pi = await piOf(first);
		const team = await space(first, pi, "Team");
		// Enough workspaces under it that a start's run is still clearing when the crash comes right after the start.
		for (let i = 0; i < 300; i++) await space(first, team, `w${i}`);
		await (await first.host.get(ThingsStore, {}, context)).removeWorkspace({ workspace: team }, context);
		// Each crash right after the start: the run is under way (its clearing takes far longer).
		const w = await crashedFiveTimes(first, async () => {});
		// Started again in this process: nothing more is cleared.
		const left = w.rows("workspaces").length;
		await turn();
		assert.equal(w.rows("workspaces").length, left);
		assert.ok(left > 1);
		assert.equal(w.runs("pi.things.remove"), 1);
		// A restart: another incarnation (possibly new code), so the run clears the rest at once.
		await w.stop(context);
		const next = await open(ids.workspace(w.path));
		await settled(next, "pi.things.remove");
		assert.deepEqual(
			next.rows("workspaces").map(({ workspace }) => workspace),
			[pi],
		);
	});

	it("a telling is never given up: five crashes, then no sixth call until a reload of a kind's plugin", async () => {
		behaviour = "hang";
		const first = await open();
		const team = await space(first, await piOf(first), "Team");
		await (await first.host.get(ThingsStore, {}, context)).removeWorkspace({ workspace: team }, context);
		await reached(told, 1);
		const w = await crashedFiveTimes(first, (_next, run) => reached(told, run));
		await waiting(w, "pi.things.gone", told, 5);
		behaviour = "clear";
		await w.reload(PLUGIN, context, facet());
		await settled(w, "pi.things.gone");
		assert.deepEqual(
			told,
			Array.from({ length: 6 }, () => team),
		);
	});

	/**
	 * A telling of a workspace whose `workspaceGone` hangs, cut off by five crashes with plugin `extra` loaded: then
	 * `extra` is reloaded with `next`, which composes a new table of `changed` showing nothing new; no sixth call.
	 */
	async function noNewCode(
		extra: PluginFacet<PiRoamPrincipal>,
		next: PluginFacet<PiRoamPrincipal>["facet"],
		changed: (w: World) => Promise<{ readonly value: unknown }>,
	): Promise<World> {
		behaviour = "hang";
		const first = await open(undefined, [extra]);
		const team = await space(first, await piOf(first), "Team");
		await (await first.host.get(ThingsStore, {}, context)).removeWorkspace({ workspace: team }, context);
		await reached(told, 1);
		const w = await crashedFiveTimes(first, (_next, run) => reached(told, run), [extra]);
		await waiting(w, "pi.things.gone", told, 5);
		const table = await changed(w);
		const before = table.value;
		await w.reload(extra.name, context, next);
		await eventually(
			() => table.value,
			(now) => now !== before,
		);
		await waiting(w, "pi.things.gone", told, 5);
		return w;
	}

	it("a telling's wait for new code ignores a new table of a plugin contributing the same hooks again", async () => {
		const same = { kind: ids.kind("test.same") };
		const extra = { name: "extra", facet: defineFacet((_host, self) => self.contribute(KindHooks, same)) };
		await noNewCode(extra, { ...extra.facet }, (at) => at.host.registry(KindHooks, context));
	});
});

describe("the steps for removed persons (`pi.things.sign-out`)", () => {
	it("are never given up: five crashes, then no sixth call until another `PersonsRemoved`", async () => {
		const share: CleanupSource = { kind: "thing", thing: ids.thing("share") };
		behaviour = "hang";
		const first = await open(undefined, [SIGN_OUTS]);
		const store = await first.host.get(ThingsStore, {}, context);
		const guest = await store.createPerson({ name: "Guest", madeBy: share }, context);
		await store.setRole(
			{
				workspace: await piOf(first),
				party: { kind: "person", person: guest },
				role: "editor",
				source: share,
				by: share,
			},
			context,
		);
		await store.deleteEverythingFrom({ source: share }, context);
		await reached(signedOut, 1);
		const w = await crashedFiveTimes(first, (_next, run) => reached(signedOut, run), [SIGN_OUTS]);
		await waiting(w, "pi.things.sign-out", signedOut, 5);
		// Another `PersonsRemoved`: the sign-in plugin reloaded.
		behaviour = "clear";
		await w.reload(SIGN_OUTS.name, context);
		await settled(w, "pi.things.sign-out");
		assert.deepEqual(
			signedOut,
			Array.from({ length: 6 }, () => guest),
		);
	});

	it("after five crashes, a new table of the same steps is no new code: still no sixth call", async () => {
		// One step function, contributed again by every run of the facet: the same contribution.
		const step = async (persons: readonly string[], ctx: Context) => {
			signedOut.push(...persons);
			await behave(ctx);
		};
		const repeated: PluginFacet<PiRoamPrincipal> = {
			name: "test-persons-removed-same",
			facet: defineFacet((_host, self) => self.contribute(PersonsRemoved, step)),
		};
		const share: CleanupSource = { kind: "thing", thing: ids.thing("share") };
		behaviour = "hang";
		const first = await open(undefined, [repeated]);
		const store = await first.host.get(ThingsStore, {}, context);
		await store.createPerson({ name: "Guest", madeBy: share }, context);
		await store.deleteEverythingFrom({ source: share }, context);
		await reached(signedOut, 1);
		const w = await crashedFiveTimes(first, (_next, run) => reached(signedOut, run), [repeated]);
		await waiting(w, "pi.things.sign-out", signedOut, 5);
		const registry = await w.host.registry(PersonsRemoved, context);
		const before = registry.value;
		await w.reload(repeated.name, context);
		await until(registry, (now) => now !== before, context);
		await waiting(w, "pi.things.sign-out", signedOut, 5);
	});
});

describe("a reload of the things plugin while a store job runs", () => {
	it("a question asked meanwhile is answered by the next World alone, and a thing held across it stays live", async (t) => {
		const w = await open();
		const store = await w.host.get(ThingsStore, {}, context);
		const pi = (await store.workspaces.children.page({ parent: NO_PARENT }, 1, context)).items[0]!.workspace;
		let at = pi;
		for (let i = 0; i < 4; i++) {
			at = await store.makeWorkspace(
				{ kind: TestArea.name, workspace: at, name: `w${i}`, input: {}, by: BY },
				context,
			);
		}
		const ada = await store.createPerson({ name: "Ada", madeBy: BY }, context);
		const held = await w.host.get(
			Gives,
			{ workspace: pi, callerKey: callerKeyOf({ kind: "person", person: ada }) },
			context,
		);
		const states: string[] = [];
		(await held.state.watch(context)).start(async (call) => {
			if (call.kind === "value") states.push(call.value.kind);
		});
		const gate = Promise.withResolvers<void>();
		t.after(() => gate.resolve());
		behaviour = gate.promise;
		await removed(w);
		await called(1);
		await w.reload("pi.things", context);
		// The delete still runs: asked now, the question is the next store's World's alone (5 computes at depth 5).
		const computes = w.count(thingsPlugin.id("world-computes"));
		const asking = w.host.get(
			Gives,
			{ workspace: at, callerKey: callerKeyOf({ kind: "person", person: ada }) },
			context,
		);
		// Let the question reach the host before the old job can drain and its replacement run.
		setImmediate(gate.resolve);
		const asked = await asking;
		await eventually(
			() => w.runs("pi.things.retire"),
			(count) => count === 0,
		);
		await until(held.state, (state) => state.kind === "live", context);
		assert.equal(w.count(thingsPlugin.id("world-computes")) - computes, 5);
		assert.ok(!states.includes("failed"), states.join(","));
		asked.release();
		held.release();
	});
});

/**
 * What the ledger's calls wrote, as a kind's store would hold it: each thing's rows (its `deleted` clears them), each
 * workspace's rows a kind keeps for it (`workspaceGone` clears them) and the workspace kind's own rows (its `deleted`
 * clears them); the hooks' calls in order; what a call waits for before it writes, and how many calls entered.
 */
const LEDGER = {
	rows: new Set<string>(),
	here: new Set<string>(),
	own: new Set<string>(),
	deleted: [] as string[],
	gone: [] as string[],
	ownDeleted: [] as string[],
	gate: undefined as Promise<void> | undefined,
	/** Opens the gate a case closed (a case that failed opens it after it, so its world closes at once). */
	open: undefined as (() => void) | undefined,
	entered: 0,
	/** Which `deleted` call throws (1-based; 0: none). */
	throwOn: 0,
	/** Whether the ledger's `making` throws (its make refused after it started). */
	refuse: false,
	/** Runs inside the thing's `deleted`, after it cleared, on the call it is set for (1-based). */
	during: undefined as { readonly run: number; readonly fn: (thing: string) => Promise<void> } | undefined,
};

/** A kind whose one method waits for `LEDGER.gate`, then writes under its thing and workspace. */
const Ledger = testNames.thing("ledger", {
	version: 1,
	methods: { write: method() },
	ticks: { use: { label: label("use"), gives: ["write"] } },
});

/** A workspace kind whose `deleted` clears the rows the ledger's calls wrote for the workspace itself. */
const Ledgers = testNames.workspace("ledgers", { leaf: false, make: { atLeast: editor }, input: obj({}) });

const LEDGER_PLUGIN = ids.plugin("ledger");

const ledgerFacet = () =>
	defineFacet((host) => {
		thingServer(host, Ledger, {
			making: async () => {
				if (LEDGER.refuse) throw new Error("not this one");
			},
			implement: ({ thing, workspace }) => ({
				write: async () => {
					LEDGER.entered++;
					await LEDGER.gate;
					LEDGER.rows.add(thing);
					LEDGER.here.add(workspace);
					LEDGER.own.add(workspace);
					return null;
				},
			}),
			deleted: async (thing) => {
				LEDGER.deleted.push(thing);
				if (LEDGER.deleted.length === LEDGER.throwOn) throw new Error("not yet");
				LEDGER.rows.delete(thing);
				if (LEDGER.during?.run === LEDGER.deleted.length) await LEDGER.during.fn(thing);
			},
			workspaceGone: async (workspace) => {
				LEDGER.gone.push(workspace);
				LEDGER.here.delete(workspace);
			},
		});
		workspaceServer(host, Ledgers, {
			deleted: async (workspace) => {
				LEDGER.ownDeleted.push(workspace);
				LEDGER.own.delete(workspace);
			},
		});
	});

/** The ledger's earlier version: `pair` writes twice (removed since: the ledger serves it by a replacement). */
const LedgerPair = testNames.thing("ledger", {
	version: 1,
	methods: { pair: method(), write: method() },
	ticks: { use: { label: label("use"), gives: ["pair", "write"] } },
});

/** What the ledger's replacement of `pair` waits for between its two writes, and whether it got there. */
const PAIR = { gate: undefined as Promise<void> | undefined, between: false };

/**
 * The ledger at version 2 (`pair` removed): an older holder's `pair` is a replacement writing through `write` twice,
 * waiting for `PAIR.gate` between (each write as `write` does: under its thing).
 */
const LedgerV2 = LedgerPair.evolve((e) => e.removeMethod("pair").changeTick("use", { gives: ["write"] }));

const ledgerPairFacet = () =>
	defineFacet((host) => {
		workspaceServer(host, Ledgers, {});
		thingServer(host, LedgerV2, {
			implement: ({ thing }) => ({
				write: async () => {
					LEDGER.rows.add(thing);
					return null;
				},
			}),
			accepts: {
				1: {
					methods: {
						pair: {
							call: async (_args, ctx, current) => {
								await current.write!(ctx);
								PAIR.between = true;
								await PAIR.gate;
								await current.write!(ctx);
								return null;
							},
						},
					},
				},
			},
			deleted: async (thing) => {
				LEDGER.deleted.push(thing);
				LEDGER.rows.delete(thing);
			},
		});
	});

describe("running calls beside a retirement or a telling (target §22)", () => {
	afterEach(() => {
		LEDGER.open?.();
		LEDGER.open = undefined;
		LEDGER.rows.clear();
		LEDGER.here.clear();
		LEDGER.own.clear();
		LEDGER.deleted.length = 0;
		LEDGER.gone.length = 0;
		LEDGER.ownDeleted.length = 0;
		LEDGER.gate = undefined;
		LEDGER.entered = 0;
		LEDGER.throwOn = 0;
		LEDGER.refuse = false;
		LEDGER.during = undefined;
		PAIR.gate = undefined;
		PAIR.between = false;
	});

	/** A world with the ledger (on `at` if given), a ledger workspace in Pi and `count` ledgers made in it. */
	async function ledgers(count: number, at?: WorkspaceId, facet = ledgerFacet()) {
		const w = await open(at, [{ name: LEDGER_PLUGIN, facet }]);
		const store = await w.host.get(ThingsStore, {}, context);
		const space = await store.makeWorkspace(
			{ kind: Ledgers.name, workspace: await piOf(w), name: "Books", input: {}, by: BY },
			context,
		);
		const things: ThingId[] = [];
		for (let i = 0; i < count; i++)
			things.push(
				await store.make({ kind: Ledger.name, name: `l${i}`, workspace: space, input: {}, by: BY }, context),
			);
		const calls = (await w.host.registry(ThingCalls, context)).value;
		return { w, store, space, things, calls };
	}

	/**
	 * A call on each of `things` held by the server in `space`, each waiting for `LEDGER.gate` (closed now): what opens
	 * it, and the calls' ends (a call refused once its thing went still runs its handler, counted, until it ends).
	 */
	async function held(w: World, space: WorkspaceId, things: readonly ThingId[]) {
		const gate = Promise.withResolvers<void>();
		LEDGER.gate = gate.promise;
		LEDGER.open = () => gate.resolve();
		const ends: Promise<unknown>[] = [];
		for (const thing of things) {
			const ref = await w.host.get(Ledger.contract, { workspace: space, thing }, context);
			ends.push(ref.write!(context).catch(() => null));
		}
		await eventually(
			() => LEDGER.entered,
			(entered) => entered === things.length,
		);
		return { open: () => gate.resolve(), ended: () => Promise.all(ends) };
	}

	/** A call counted under `thing` and `space` from the test, as a call admitted on it is (its end returned). */
	function counted(calls: RunningCalls, thing: string, space: string) {
		const gate = Promise.withResolvers<void>();
		const end = calls.run(
			thing,
			space,
			async () => {
				await gate.promise;
				LEDGER.rows.add(thing);
			},
			undefined,
			undefined,
		);
		return { open: () => gate.resolve(), end };
	}

	it("no call beside it: one run, no rerun", async () => {
		const { w, store, space, things, calls } = await ledgers(1);
		const reruns = w.count(CLEANUP_RERUNS);
		await store.remove({ workspace: space, thing: things[0]! }, context);
		await settled(w, "pi.things.retire");
		assert.deepEqual(LEDGER.deleted, things);
		assert.equal(w.count(CLEANUP_RERUNS) - reruns, 0);
		assert.equal(calls.size, 0);
	});

	it("a call beside the run writing after it: no rerun while it runs; the rerun after it removes its write", async () => {
		const { w, store, space, things, calls } = await ledgers(1);
		const [thing] = things;
		const reruns = w.count(CLEANUP_RERUNS);
		const call = await held(w, space, things);
		await store.remove({ workspace: space, thing: thing! }, context);
		await reached(LEDGER.deleted, 1);
		await waiting(w, "pi.things.retire", LEDGER.deleted, 1);
		call.open();
		await call.ended();
		await settled(w, "pi.things.retire");
		assert.deepEqual(LEDGER.deleted, [thing, thing], "the delete runs again after the call beside it");
		assert.equal(LEDGER.rows.has(thing!), false);
		assert.equal(w.count(CLEANUP_RERUNS) - reruns, 1);
		assert.equal(calls.size, 0);
	});

	it("a call that starts after the run's mark and ends during the run: run again", async () => {
		const { w, store, space, things } = await ledgers(1);
		const calls = (await w.host.registry(ThingCalls, context)).value;
		LEDGER.during = {
			run: 1,
			fn: async (thing) => {
				const brief = counted(calls, thing, space);
				brief.open();
				await brief.end;
			},
		};
		await store.remove({ workspace: space, thing: things[0]! }, context);
		await settled(w, "pi.things.retire");
		assert.equal(LEDGER.deleted.length, 2, "a call started after the run's mark is run again for");
		assert.equal(LEDGER.rows.size, 0);
	});

	it("calls in two rounds: three runs", async () => {
		const { w, store, space, things, calls } = await ledgers(1);
		const call = await held(w, space, things);
		let second: ReturnType<typeof counted> | undefined;
		LEDGER.during = {
			run: 2,
			fn: async (thing) => {
				second = counted(calls, thing, space);
			},
		};
		await store.remove({ workspace: space, thing: things[0]! }, context);
		await reached(LEDGER.deleted, 1);
		call.open();
		await reached(LEDGER.deleted, 2);
		await waiting(w, "pi.things.retire", LEDGER.deleted, 2);
		second!.open();
		await second!.end;
		await settled(w, "pi.things.retire");
		assert.equal(LEDGER.deleted.length, 3);
		assert.equal(LEDGER.rows.size, 0);
	});

	it("a rerun that throws is tried again after the backoff, then done", async (t: TestContext) => {
		t.mock.method(console, "error", () => {});
		const { w, store, space, things } = await ledgers(1);
		const call = await held(w, space, things);
		LEDGER.throwOn = 2;
		await store.remove({ workspace: space, thing: things[0]! }, context);
		await reached(LEDGER.deleted, 1);
		t.mock.timers.enable({ apis: ["setTimeout"] });
		call.open();
		await call.ended();
		await turn();
		assert.equal(LEDGER.deleted.length, 2);
		t.mock.timers.tick(FIRST_DELAY);
		t.mock.timers.reset();
		await settled(w, "pi.things.retire");
		assert.equal(LEDGER.deleted.length, 3);
		assert.equal(LEDGER.rows.size, 0);
	});

	it("the kind's plugin reloads while the rerun waits: the old code's call is still waited for", async () => {
		const { w, store, space, things } = await ledgers(1);
		const call = await held(w, space, things);
		await store.remove({ workspace: space, thing: things[0]! }, context);
		await reached(LEDGER.deleted, 1);
		// A reload drains the old attempt's call: it ends once the call does.
		const reloaded = w.reload(LEDGER_PLUGIN, context, ledgerFacet());
		call.open();
		await call.ended();
		await reloaded;
		await settled(w, "pi.things.retire");
		assert.equal(LEDGER.deleted.length, 2);
		assert.equal(LEDGER.rows.size, 0);
	});

	it("the kind's plugin reloads before the delete, its old code's call draining: still waited for", async () => {
		const { w, store, space, things } = await ledgers(1);
		const call = await held(w, space, things);
		const reloaded = w.reload(LEDGER_PLUGIN, context, ledgerFacet());
		await store.remove({ workspace: space, thing: things[0]! }, context);
		await reached(LEDGER.deleted, 1);
		call.open();
		await call.ended();
		await reloaded;
		await settled(w, "pi.things.retire");
		assert.equal(LEDGER.rows.size, 0);
		assert.equal(LEDGER.deleted.length, 2);
	});

	it("a restart while the rerun waits: the run at the start is the last (the counts start empty)", async () => {
		const { w: first, store, space, things, calls } = await ledgers(1);
		// Counted as an admitted call is, but outside the host: the crash doesn't wait for it to end.
		const call = counted(calls, things[0]!, space);
		await store.remove({ workspace: space, thing: things[0]! }, context);
		await reached(LEDGER.deleted, 1);
		await first.crash(context);
		const w = await open(ids.workspace(first.path), [{ name: LEDGER_PLUGIN, facet: ledgerFacet() }]);
		await settled(w, "pi.things.retire");
		assert.equal(LEDGER.deleted.length, 2);
		// The crashed process's call, which a real crash ends with it.
		call.open();
		await call.end;
	});

	it("20 deletes at once, each with a call beside it: each waits for its own, all done, no entry left", async () => {
		const { w, store, space, things, calls } = await ledgers(20);
		const call = await held(w, space, things);
		for (const thing of things) await store.remove({ workspace: space, thing }, context);
		await reached(LEDGER.deleted, 20);
		call.open();
		await call.ended();
		await settled(w, "pi.things.retire");
		for (const thing of things) assert.equal(LEDGER.deleted.filter((each) => each === thing).length, 2);
		assert.equal(LEDGER.rows.size, 0);
		assert.equal(calls.size, 0);
	});

	it("a removed workspace: its own `deleted` and its telling run again after a call on a thing held in it", async () => {
		const { w, store, space, things, calls } = await ledgers(1);
		const call = await held(w, space, things);
		await store.removeWorkspace({ workspace: space }, context);
		await reached(LEDGER.gone, 1);
		await reached(LEDGER.ownDeleted, 1);
		await reached(LEDGER.deleted, 1);
		call.open();
		await call.ended();
		await settled(w, "pi.things.gone");
		await settled(w, "pi.things.retire");
		await settled(w, "pi.things.remove");
		assert.deepEqual(LEDGER.gone, [space, space], "the telling runs again after a call held in the workspace");
		assert.deepEqual(LEDGER.ownDeleted, [space, space], "the workspace's delete runs again after a call held in it");
		assert.deepEqual([LEDGER.rows.size, LEDGER.here.size, LEDGER.own.size], [0, 0, 0]);
		assert.equal(calls.size, 0);
	});

	it("a refused make's undo: one run, no rerun", async () => {
		const { w, store, space } = await ledgers(0);
		const reruns = w.count(CLEANUP_RERUNS);
		LEDGER.refuse = true;
		await assert.rejects(
			store.make({ kind: Ledger.name, name: "refused", workspace: space, input: {}, by: BY }, context),
		);
		await settled(w, "pi.things.retire");
		assert.equal(LEDGER.deleted.length, 1);
		assert.equal(w.count(CLEANUP_RERUNS) - reruns, 0);
	});

	it("a thing moved out of a removed workspace keeps its data: no delete runs for it", async () => {
		const { w, store, space, things } = await ledgers(1);
		const [thing] = things;
		const call = await held(w, space, things);
		call.open();
		await call.ended();
		const pi = await piOf(w);
		await store.move({ workspace: pi, from: space, thing: thing! }, context);
		await store.removeWorkspace({ workspace: space }, context);
		await settled(w, "pi.things.remove");
		await settled(w, "pi.things.gone");
		await settled(w, "pi.things.retire");
		assert.deepEqual(LEDGER.deleted, []);
		assert.equal(LEDGER.rows.has(thing!), true);
	});

	it("an older holder's replacement writing after the clear: the run again removes it", async () => {
		const reruns = (w: World) => w.count(CLEANUP_RERUNS);
		const { w, store, space, things } = await ledgers(1, undefined, ledgerPairFacet());
		const [thing] = things;
		const before = reruns(w);
		const old = await w.host.get(LedgerPair.contract, { workspace: space, thing: thing! }, context);
		const go = Promise.withResolvers<void>();
		LEDGER.open = () => go.resolve();
		PAIR.gate = go.promise;
		const pair = old.pair!(context).catch(() => null);
		await eventually(
			() => PAIR.between,
			(between) => between,
		);
		assert.equal(LEDGER.rows.has(thing!), true);
		await store.remove({ workspace: space, thing: thing! }, context);
		await eventually(
			() => LEDGER.rows.has(thing!),
			(has) => !has,
		);
		go.resolve();
		await pair;
		await settled(w, "pi.things.retire");
		assert.deepEqual(LEDGER.deleted, [thing, thing], "the delete runs again after the replacement beside it");
		assert.equal(LEDGER.rows.size, 0);
		assert.equal(reruns(w) - before, 1);
	});
});
