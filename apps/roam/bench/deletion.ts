// Deleting a thing's numbers (target §22, option R): what counting the calls running on each thing costs, and how a
// delete behaves beside calls.
// - The count per call: a no-op call through the process's `RunningCalls` counted under a thing and its workspace,
// under its thing alone, rotating over 1,000 things in 10 workspaces (each call's ids new to the count), and unwrapped
// (the method called directly), each awaited one after another, alternated over the rounds; the time counting adds over
// the unwrapped call, against the budget of about 150 ns per call (target §22), the workspace's entry apart; the heap
// allocated per awaited call, counted (one thing, and rotating) and unwrapped.
// - A no-op method on a server-held reference of a kind served by `thingServer` (counted): calls per second.
// - A delete with no call beside it: its removal until its `deleted` ran (one run).
// - Things deleted, each with a call beside it: `deleted` runs per thing once every call ended (two), and the entries
// left in the count (none).
// - Calls over 1,000 things, all ended: the entries left (none: the count keeps nothing once no call runs).
// Run from apps/roam with Node 26, on an otherwise idle machine (or `bench:compare`): node --conditions=source
// --disable-warning=ExperimentalWarning bench/deletion.ts

import { BACKGROUND_CONTEXT as context, defineFacet, method, plugin, type ThingId } from "@earendil-works/pi-roam/v1";
import { thingServer } from "@earendil-works/pi-roam/v1/server";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { thingsHost } from "../src/api/v1/testing/things-host.ts";
import { eventually } from "../src/api/v1/testing/waits.ts";
import { type RunningCalls, ThingCalls } from "../src/things/calls.ts";
import { ThingsStore } from "../src/things/contract.server.ts";
import { NO_PARENT } from "../src/things/tables.ts";
import { allocatedPerAwaitedCall } from "./support/memory.ts";
import { benchResults } from "./support/result.ts";

const results = benchResults("deletion");

/** Rounds of the per-call measures (the first one cold, apart). */
const ROUNDS = results.runs(20, 4);

/** Calls per round of a per-call measure (100,000 at least: fewer may still count an unoptimized call's frames). */
const CALLS = results.runs(1_000_000, 100_000);

/** Deletes timed one after another, and things deleted at once with a call beside each. */
const DELETES = results.runs(20, 5);
const BESIDE = results.runs(1_000, 100);

/** Calls over `THINGS` things whose entries must all be gone after. */
const SPREAD = results.runs(100_000, 10_000);
const THINGS = 1_000;

/** The things and workspaces the rotating calls go round (each call's ids new to the count). */
const ROTATING = Array.from({ length: 1_000 }, (_, n) => `thing-${n}`);
const ROTATING_IN = Array.from({ length: 10 }, (_, n) => `workspace-${n}`);

/** The budget of what counting adds to a call (target §22: about 150 ns), in nanoseconds. */
const ADDED_BUDGET_NS = 150;

const benchNames = plugin("bench");

/** A kind with a no-op method and one that waits for `gate.wait`; its `deleted` counts its runs per thing. */
const Probe = benchNames.thing("probe", {
	version: 1,
	methods: { ping: method(), hold: method() },
	ticks: { use: { label: { namespace: "bench", key: "use", params: [] }, gives: ["ping", "hold"] } },
});

const gate: { wait: Promise<void> | undefined } = { wait: undefined };
const deletedRuns = new Map<string, number>();
let deletedNow: (() => void) | undefined;

const probeFacet = defineFacet((host) =>
	thingServer(host, Probe, {
		implement: () => ({
			ping: async () => null,
			hold: async () => {
				await gate.wait;
				return null;
			},
		}),
		deleted: async (thing) => {
			deletedRuns.set(thing, (deletedRuns.get(thing) ?? 0) + 1);
			deletedNow?.();
		},
	}),
);

/** A no-op method as Chord calls one: with its arguments and a context. */
const noop = async (_first: unknown, _second: unknown) => null;

/** Nanoseconds per call of `call` over `CALLS` calls, one after another. */
async function perCall(call: () => Promise<unknown>): Promise<number> {
	const start = performance.now();
	for (let i = 0; i < CALLS; i++) await call();
	return ((performance.now() - start) * 1e6) / CALLS;
}

/** Readings of a call's allocation (their median recorded). */
const READINGS = results.runs(5, 3);

/** The per-call measures, alternated: unwrapped, thing alone, thing and workspace, each round in a new order. */
async function countCost(calls: RunningCalls): Promise<void> {
	let next = 0;
	const sides = {
		unwrapped: () => noop(undefined, undefined),
		thing: () => calls.run("thing", "thing", noop, undefined, undefined),
		both: () => calls.run("thing", "workspace", noop, undefined, undefined),
		rotating: () => {
			next = (next + 1) % ROTATING.length;
			return calls.run(ROTATING[next]!, ROTATING_IN[next % ROTATING_IN.length]!, noop, undefined, undefined);
		},
	};
	const names = Object.keys(sides) as (keyof typeof sides)[];
	const ns: Record<keyof typeof sides, number[]> = { unwrapped: [], thing: [], both: [], rotating: [] };
	for (let round = 0; round < ROUNDS; round++) {
		const order = names.map((_, i) => names[(i + round) % names.length]!);
		for (const side of order) ns[side].push(await perCall(sides[side]));
	}
	const opsPerSecond = (samples: readonly number[]) => samples.map((each) => 1e9 / each);
	const [unwrappedCold, ...unwrappedRest] = ns.unwrapped;
	const [thingCold, ...thingRest] = ns.thing;
	const [bothCold, ...bothRest] = ns.both;
	const [rotatingCold, ...rotatingRest] = ns.rotating;
	results.opsPerSecond("a no-op call, unwrapped", opsPerSecond(unwrappedRest), {
		cold: 1e9 / unwrappedCold!,
	});
	results.opsPerSecond("a no-op call counted under its thing alone", opsPerSecond(thingRest), {
		cold: 1e9 / thingCold!,
	});
	results.opsPerSecond("a no-op call counted under its thing and workspace", opsPerSecond(bothRest), {
		cold: 1e9 / bothCold!,
	});
	results.opsPerSecond("a no-op call counted, rotating over 1,000 things", opsPerSecond(rotatingRest), {
		cold: 1e9 / rotatingCold!,
	});
	const added = (a: readonly number[], b: readonly number[]) => a.map((each, i) => each - b[i]!);
	results.nanoseconds("added per call: thing and workspace counted", added(bothRest, unwrappedRest), {
		budget: ADDED_BUDGET_NS,
	});
	results.nanoseconds("added per call: the workspace's entry", added(bothRest, thingRest));
	const readings = async (fn: () => Promise<unknown>) => {
		const values: number[] = [];
		for (let i = 0; i < READINGS; i++) values.push(await allocatedPerAwaitedCall(fn, CALLS));
		return values;
	};
	results.perOperation("heap allocated per awaited call: unwrapped", await readings(sides.unwrapped));
	results.perOperation(
		"heap allocated per awaited call: counted under its thing and workspace",
		await readings(sides.both),
	);
	results.perOperation(
		"heap allocated per awaited call: counted, rotating over 1,000 things",
		await readings(sides.rotating),
	);
}

const w = await thingsHost(context, [{ name: "bench-probe", facet: probeFacet }], { recording: "none" });
try {
	const store = await w.host.get(ThingsStore, {}, context);
	const pi = (await store.workspaces.children.page({ parent: NO_PARENT }, 1, context)).items[0]!.workspace;
	const calls = (await w.host.registry(ThingCalls, context)).value;
	const make = (name: string) =>
		store.make(
			{
				kind: Probe.name,
				name,
				workspace: pi,
				input: {},
				by: { kind: "plugin", plugin: ids.plugin("bench.deletion") },
			},
			context,
		);

	await countCost(calls);

	// A held server reference's method, counted by `thingServer`.
	const held = await make("held");
	const ref = await w.host.get(Probe.contract, { workspace: pi, thing: held }, context);
	const rates: number[] = [];
	for (let round = 0; round < ROUNDS; round++) rates.push(1e9 / (await perCall(() => ref.ping!(context))));
	const [coldRate, ...rateRest] = rates;
	results.opsPerSecond("a no-op method on a server-held reference (counted)", rateRest, { cold: coldRate! });
	ref.release();

	// A delete with no call beside it: one run.
	const times: number[] = [];
	for (let i = 0; i < DELETES; i++) {
		const thing = await make(`d${i}`);
		const ran = Promise.withResolvers<void>();
		deletedNow = () => ran.resolve();
		const start = performance.now();
		await store.remove({ workspace: pi, thing }, context);
		await ran.promise;
		times.push(performance.now() - start);
	}
	deletedNow = undefined;
	const [coldDelete, ...deleteRest] = times;
	results.time("a delete with no call beside it: its removal until its deleted ran", deleteRest, {
		cold: coldDelete!,
	});

	// Things deleted at once, each with a call beside it.
	deletedRuns.clear();
	const things: ThingId[] = [];
	for (let i = 0; i < BESIDE; i++) things.push(await make(`b${i}`));
	const open = Promise.withResolvers<void>();
	gate.wait = open.promise;
	const ends: Promise<unknown>[] = [];
	for (const thing of things) {
		const beside = await w.host.get(Probe.contract, { workspace: pi, thing }, context);
		ends.push(beside.hold!(context).catch(() => null));
	}
	for (const thing of things) await store.remove({ workspace: pi, thing }, context);
	await eventually(
		() => things.every((thing) => deletedRuns.has(thing)),
		(all) => all,
	);
	open.resolve();
	await Promise.all(ends);
	await eventually(
		() => w.runs("pi.things.retire"),
		(left) => left === 0,
	);
	const runs = things.reduce((sum, thing) => sum + deletedRuns.get(thing)!, 0) / things.length;
	results.count("things deleted, each with a call beside it: deleted runs per thing", [runs]);
	results.count("things deleted, each with a call beside it: entries left", [calls.size]);

	// Calls over many things, all ended.
	for (let i = 0; i < SPREAD; i++) await calls.run(`t${i % THINGS}`, `w${i % 10}`, noop, undefined, undefined);
	results.count("calls over 1,000 things, all ended: entries left", [calls.size]);
} finally {
	await w.close(context);
}
await results.write();
