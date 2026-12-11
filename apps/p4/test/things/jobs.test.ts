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
	type P4Principal,
	type PluginFacet,
	type PluginName,
	plugin,
	type Source,
	type ThingId,
	until,
	untilAborted,
	type WorkspaceId,
	withCancel,
} from "@earendil-works/p4/v1";
import {
	Gives,
	PersonsRemoved,
	type ThingCleanup,
	ThingCleanups,
	ThingRecords,
	thingServer,
} from "@earendil-works/p4/v1/server";
import { ids } from "@earendil-works/p4/v1/testing";
import { KindHooks, ThingsStore } from "../../src/things/contract.server.ts";
import type { CleanupSource } from "../../src/things/contract.ts";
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

/** What the hooks do now: hang until their run is cut off, take a while whatever happens, throw, or clear. */
let behaviour: "hang" | "slow" | "throw" | "clear" = "clear";
/**
 * The things `deleted` was called for, the workspaces `workspaceGone` was, the persons a `PersonsRemoved` step was
 * asked about.
 *
 */
const calls: string[] = [];
const told: string[] = [];
const signedOut: string[] = [];

/** Does as `behaviour` says (deaf to the abort when slow: the store attempt it runs on drains for as long). */
async function behave(ctx: Context): Promise<void> {
	if (behaviour === "throw") throw new Error("not yet");
	if (behaviour === "slow") await new Promise((resolve) => setTimeout(resolve, 1_000));
	if (behaviour === "hang") await untilAborted(ctx);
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
const SIGN_OUTS: PluginFacet<P4Principal> = {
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
async function open(at?: WorkspaceId, more: readonly PluginFacet<P4Principal>[] = []): Promise<World> {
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
	more: readonly PluginFacet<P4Principal>[] = [],
): Promise<World> {
	for (let crash = 1; crash <= 5; crash++) {
		await w.crash(context);
		w = await open(ids.workspace(w.path), more);
		if (crash < 5) await again(w, crash + 1);
	}
	return w;
}

/** `list` has `count` entries. */
const reached = (list: readonly string[], count: number) =>
	eventually(
		() => list.length,
		(now) => now >= count,
	);

/** For a while nothing more is added to `list` (it has `count` entries) and job `job` has one run: it waits. */
async function waiting(w: World, job: string, list: readonly string[], count: number): Promise<void> {
	await new Promise((resolve) => setTimeout(resolve, 300));
	assert.equal(list.length, count);
	assert.equal(w.runs(job), 1);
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

/** Nothing more is called for a while: the retire run waits. */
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
		const thing = await removed(w);
		await called(2);
		assert.ok(
			reported.mock.calls.some((call) =>
				String(call.arguments[0]).includes(`the retirement of ${Fragile.name} ${thing}`),
			),
		);
		behaviour = "clear";
		await eventually(
			() => w.runs("pi.things.retire"),
			(count) => count === 0,
		);
		assert.ok(calls.every((each) => each === thing));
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
		await w.reload(BOARD_PATH, context);
		await waits(w, 5);
	});

	it("after five crashes in a record owner's cleanup, new code is that owner's: another owner's reload is none", async () => {
		const owner = ids.plugin("records");
		const other = ids.plugin("other-records");
		const cleanings: string[] = [];
		/** A record owner whose cleanup does `retire`. */
		const cleanup = (name: PluginName, retire: ThingCleanup["retire"]): PluginFacet<P4Principal> => ({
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
		await w.reload(other, context, cleanup(other, async () => {}).facet);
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
		await new Promise((resolve) => setTimeout(resolve, 300));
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
		extra: PluginFacet<P4Principal>,
		next: PluginFacet<P4Principal>["facet"],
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
		const repeated: PluginFacet<P4Principal> = {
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
	it("a question asked meanwhile is answered by the next World alone, and a thing held across it stays live", async () => {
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
		behaviour = "slow";
		await removed(w);
		await called(1);
		await w.reload("pi.things", context);
		// The delete still runs: asked now, the question is the next store's World's alone (5 computes at depth 5).
		const computes = w.count(thingsPlugin.id("world-computes"));
		const asked = await w.host.get(
			Gives,
			{ workspace: at, callerKey: callerKeyOf({ kind: "person", person: ada }) },
			context,
		);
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
