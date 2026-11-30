// The things store's persisted jobs (`jobs.ts`, `lifecycle.ts`): a removed thing's delete is resumed after a crash
// mid-hook; it waits for the kind's plugin and runs once one serves it; a hook that throws is tried again until it
// succeeds, reported each time; never given up: cut off by five crashes in a
// row, it is started again and, in the same process, waits for new code (no sixth run until a reload of the kind's
// plugin, then it runs), and a later process start (another incarnation) retries it at once. A reload of the things
// plugin while a delete hook runs: a question asked meanwhile loads one index (the next store's), and a thing held
// across it stays live (never `failed`): the old store's runs drain as jobs, not in a routine that keeps it serving.

import assert from "node:assert/strict";
import { afterEach, describe, it, type TestContext } from "node:test";
import { BACKGROUND_CONTEXT as context, defineFacet, until } from "@earendil-works/p4/v1";
import { eventually } from "../../../test/until.ts";
import { Gives, ThingsStore } from "../contract.server.ts";
import type { Source } from "../contract.ts";
import { defineThing } from "../kind.ts";
import { thingServer } from "../thing-server.ts";
import { type World, world } from "./world.ts";

const BY: Source = { kind: "plugin", plugin: "test" };

/** A tick label (no catalog needed here). */
const label = (key: string) => ({ namespace: "test", key, params: [] });

/** A kind whose `deleted` hook does as `behaviour` says, recording each call. */
const Fragile = defineThing("test.fragile", { version: 1, ticks: { use: { label: label("use") } } });

/** What the hook does now: hang until its run is cut off, take a while whatever happens, throw, or clear. */
let behaviour: "hang" | "slow" | "throw" | "clear" = "clear";
const calls: string[] = [];

const facet = () =>
	defineFacet((host) =>
		thingServer(host, Fragile, {
			implement: () => ({}),
			deleted: async (thing, ctx) => {
				calls.push(thing);
				if (behaviour === "throw") throw new Error("not yet");
				// Deaf to the abort: the store attempt it runs on drains for as long.
				if (behaviour === "slow") await new Promise((resolve) => setTimeout(resolve, 1_000));
				if (behaviour === "hang")
					await new Promise<void>((resolve) => ctx.abortSignal?.addEventListener("abort", () => resolve()));
			},
		}),
	);

const PLUGIN = "fragile";

/** The worlds a case opened on one file, closed after it. */
let opened: World[] = [];

afterEach(async () => {
	for (const each of opened.reverse()) await each.close(context);
	opened = [];
	calls.length = 0;
	behaviour = "clear";
});

/** A world with the fragile kind, on `at` if given. */
async function open(at?: string): Promise<World> {
	const w = await world(context, [{ name: PLUGIN, facet: facet() }], at === undefined ? {} : { at });
	opened.push(w);
	return w;
}

/** A fragile thing made in Pi and removed (its last link): its delete's run started. */
async function removed(w: World): Promise<string> {
	const store = await w.host.get(ThingsStore, {}, context);
	const pi = (await store.workspaces.children.page({ parent: "" }, 1, context)).items[0]!.workspace;
	const thing = await store.make({ kind: Fragile.name, name: "f", workspace: pi, input: {}, by: BY }, context);
	await store.unlink({ workspace: pi, thing }, context);
	return thing;
}

/** `calls` has `count` entries. */
const called = (count: number) =>
	eventually(
		() => calls.length,
		(now) => now >= count,
	);

/** Nothing more is called for a while: the run waits. */
async function waits(w: World, count: number): Promise<void> {
	await new Promise((resolve) => setTimeout(resolve, 300));
	assert.equal(calls.length, count);
	assert.equal(w.runs("things.retire"), 1);
}

describe("a removed thing's delete (`things.retire`)", () => {
	it("is resumed after a crash mid-hook, and its run goes once the hook cleared it", async () => {
		behaviour = "hang";
		const first = await open();
		const thing = await removed(first);
		await called(1);
		await first.crash(context);
		behaviour = "clear";
		const second = await open(first.path);
		await eventually(
			() => second.runs("things.retire"),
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
		const pi = (await store.workspaces.children.page({ parent: "" }, 1, context)).items[0]!.workspace;
		await w.reload(PLUGIN, context, facet());
		const thing = await store.make({ kind: Fragile.name, name: "f", workspace: pi, input: {}, by: BY }, context);
		await w.reload(
			PLUGIN,
			context,
			defineFacet(() => {}),
		);
		await store.unlink({ workspace: pi, thing }, context);
		await waits(w, 0);
		await w.reload(PLUGIN, context, facet());
		await eventually(
			() => w.runs("things.retire"),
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
			reported.mock.calls.some((call) => String(call.arguments[0]).includes(`the delete hook of ${Fragile.name}`)),
		);
		behaviour = "clear";
		await eventually(
			() => w.runs("things.retire"),
			(count) => count === 0,
		);
		assert.ok(calls.every((each) => each === thing));
	});

	it("is never given up: five crashes, then no sixth run until new code; a later process start retries at once", async () => {
		behaviour = "hang";
		let w = await open();
		const thing = await removed(w);
		await called(1);
		// Five crashes in a row, each start running the hook again: the run ends `restart_limit` at the next start.
		for (let crash = 1; crash <= 5; crash++) {
			await w.crash(context);
			w = await open(w.path);
			if (crash < 5) await called(crash + 1);
		}
		// Started again in this process, carrying its incarnation: it waits for new code, no sixth run.
		await waits(w, 5);
		// A reload of the kind's plugin is new code: the run goes on and clears.
		behaviour = "clear";
		await w.reload(PLUGIN, context, facet());
		await eventually(
			() => w.runs("things.retire"),
			(count) => count === 0,
		);
		assert.deepEqual(
			calls,
			Array.from({ length: 6 }, () => thing),
		);
	});

	it("started again after five crashes, it retries at once in the next process (possibly new code)", async () => {
		behaviour = "hang";
		let w = await open();
		const thing = await removed(w);
		await called(1);
		for (let crash = 1; crash <= 5; crash++) {
			await w.crash(context);
			w = await open(w.path);
			if (crash < 5) await called(crash + 1);
		}
		await waits(w, 5);
		// A restart (a clean stop, then a new process): another incarnation, so the run tries at once.
		await w.stop(context);
		behaviour = "clear";
		const next = await open(w.path);
		await eventually(
			() => next.runs("things.retire"),
			(count) => count === 0,
		);
		assert.deepEqual(
			calls,
			Array.from({ length: 6 }, () => thing),
		);
	});
});

describe("a reload of the things plugin while a store job runs", () => {
	it("a question asked meanwhile loads one index, and a thing held across it stays live", async () => {
		const w = await open();
		const store = await w.host.get(ThingsStore, {}, context);
		const pi = (await store.workspaces.children.page({ parent: "" }, 1, context)).items[0]!.workspace;
		let at = pi;
		for (let i = 0; i < 4; i++) {
			at = await store.make(
				{ kind: "things.workspace", familyMember: "things.plain", workspace: at, name: `w${i}`, input: {}, by: BY },
				context,
			);
		}
		const ada = await store.createPerson({ name: "Ada", madeBy: BY }, context);
		const held = await w.host.get(Gives, { workspace: pi, caller: `person:${ada}` }, context);
		const states: string[] = [];
		(await held.state.watch(context)).start(async (call) => {
			if (call.kind === "value") states.push(call.value.kind);
		});
		behaviour = "slow";
		await removed(w);
		await called(1);
		await w.reload("@earendil-works/p4-things", context);
		// The delete still runs: asked now, the question loads the next store's index alone (27 reads at depth 5).
		const reads = w.count("things.access.reads");
		const asked = await w.host.get(Gives, { workspace: at, caller: `person:${ada}` }, context);
		await eventually(
			() => w.runs("things.retire"),
			(count) => count === 0,
		);
		await until(held.state, (state) => state.kind === "live", context);
		assert.equal(w.count("things.access.reads") - reads, 27);
		assert.ok(!states.includes("failed"), states.join(","));
		asked.release();
		held.release();
	});
});
