// The running calls (`calls.ts`, target §22 step 3): a call is counted under its thing and its workspace (once when they
// are one id) from its start until it settles, whatever it ends in; an id's entry lives only while a call runs under it
// or a cleanup watches it (thousands of calls leave none; ids whose calls ended are not kept beside busy ones), and
// calls one after another make no entry object per call (a number per id); a watch counts the calls started while it
// watches, so a call that started and ended after a run's mark is still seen; `idle` resolves at the last call's end
// and rejects on the context's abort; `untilQuiet` runs a cleanup once when no call ran beside it, again after each
// round of calls beside it (counted), starts no run once its context aborted (before the first too), rethrows the abort
// and a cleanup's throw, and releases its watch either way. The things facet serves one `RunningCalls` for the host,
// kept across a kind plugin's reload.

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	defineFacet,
	type PiRoamPrincipal,
	withCancel,
} from "@earendil-works/pi-roam/v1";
import { CLEANUP_RERUNS, RunningCalls, ThingCalls, untilQuiet } from "../../src/things/calls.ts";
import { eventually } from "../until.ts";
import { BOARD_PATH } from "./kinds.ts";
import { type World, world } from "./world.ts";

/** A call that runs until `end` is called: its promise, and `end` (resolve or reject). */
function pending() {
	const { promise, resolve, reject } = Promise.withResolvers<string>();
	return { call: () => promise, resolve, reject };
}

/** A call through `calls` under `thing` and `workspace` that runs until it is ended; its answer. */
function started(calls: RunningCalls, thing: string, workspace: string) {
	const { call, resolve, reject } = pending();
	const answer = calls.run(thing, workspace, call, undefined, undefined);
	return { answer, resolve, reject };
}

/** A turn of the event loop: a settled call's `finally` has run. */
const turn = () => new Promise((resolve) => setImmediate(resolve));

let w: World;

before(async () => {
	w = await world(context);
});

after(async () => {
	await w.close(context);
});

/** Runs `fn` with a server ctx of the test host (aborted by `abort`, if given). */
function withCtx<R>(fn: (ctx: Ctx<PiRoamPrincipal>) => Promise<R>, abort?: AbortSignal): Promise<R> {
	const { context: cancellable, cancel } = withCancel(context);
	abort?.addEventListener("abort", () => cancel(), { once: true });
	return w.host.root(fn, cancellable);
}

describe("counting a call", () => {
	it("counts it under its thing and its workspace while it runs, once when they are one id", async () => {
		const calls = new RunningCalls();
		const watchThing = calls.watch("thing");
		const watchWorkspace = calls.watch("workspace");
		const one = started(calls, "thing", "workspace");
		assert.deepEqual(watchThing.mark(), { running: 1, starts: 1 });
		assert.deepEqual(watchWorkspace.mark(), { running: 1, starts: 1 });
		const workspaceOwn = started(calls, "workspace", "workspace");
		assert.deepEqual(watchWorkspace.mark(), { running: 2, starts: 2 });
		one.resolve("done");
		assert.equal(await one.answer, "done");
		workspaceOwn.resolve("own");
		assert.equal(await workspaceOwn.answer, "own");
		assert.deepEqual(watchThing.mark(), { running: 0, starts: 1 });
		assert.deepEqual(watchWorkspace.mark(), { running: 0, starts: 2 });
		watchThing.release();
		watchWorkspace.release();
		assert.equal(calls.size, 0);
	});

	it("counts a rejected call and a synchronously throwing one until they end, and passes their failure on", async () => {
		const calls = new RunningCalls();
		const rejected = started(calls, "thing", "workspace");
		rejected.reject(new Error("refused"));
		await assert.rejects(rejected.answer, /refused/);
		assert.equal(calls.size, 0, "a rejected call leaves its count");
		const throwing = (): Promise<never> => {
			throw new Error("at once");
		};
		await assert.rejects(calls.run("thing", "workspace", throwing, undefined, undefined), /at once/);
		assert.equal(calls.size, 0);
	});

	it("passes the method its two arguments (Chord's `(args, ctx)`)", async () => {
		const calls = new RunningCalls();
		const answer = await calls.run(
			"thing",
			"workspace",
			async (args: { readonly n: number }, extra: string) => `${args.n} ${extra}`,
			{ n: 1 },
			"ctx",
		);
		assert.equal(answer, "1 ctx");
	});

	it("keeps a number per id, no entry object per call: calls one after another", async (t) => {
		const calls = new RunningCalls();
		const kept: unknown[] = [];
		const set = Map.prototype.set;
		t.mock.method(Map.prototype, "set", function (this: Map<unknown, unknown>, key: unknown, value: unknown) {
			if (key === "thing") kept.push(value);
			return set.call(this, key, value);
		});
		for (let i = 0; i < 100; i++) await calls.run("thing", "workspace", async () => null, undefined, undefined);
		t.mock.restoreAll();
		// Its count set as each call starts; dropped as it ends.
		assert.equal(kept.length, 100);
		assert.ok(
			kept.every((value) => typeof value === "number"),
			"a call one after another makes no object for its id",
		);
		assert.equal(calls.size, 0);
	});

	it("keeps no entry once its calls ended and nobody watches: 10,000 calls over 1,000 things", async () => {
		const calls = new RunningCalls();
		const running = [];
		for (let i = 0; i < 10_000; i++) running.push(started(calls, `thing-${i % 1000}`, `workspace-${i % 10}`));
		assert.equal(calls.size, 1010);
		for (const each of running) each.resolve("ok");
		await Promise.all(running.map((each) => each.answer));
		assert.equal(calls.size, 0, "no entry is left once the calls ended");
	});

	it("keeps no id whose calls ended beside busy ones: 512 things busy, 500 more called one after another", async () => {
		const calls = new RunningCalls();
		const hold = Promise.withResolvers<null>();
		const busy = Array.from({ length: 512 }, (_, n) =>
			calls.run(`busy-${n}`, "W", () => hold.promise, undefined, undefined),
		);
		for (let n = 0; n < 500; n++) await calls.run(`past-${n}`, "W", async () => null, undefined, undefined);
		// The 512 busy things and their workspace: none of the 500 whose calls ended.
		assert.equal(calls.size, 513, "an id whose calls ended is not kept");
		hold.resolve(null);
		await Promise.all(busy);
		assert.equal(calls.size, 0);
	});
});

describe("a cleanup's watch", () => {
	it("keeps its id's entry while it watches, and lets it go when released", () => {
		const calls = new RunningCalls();
		const watch = calls.watch("thing");
		assert.equal(calls.size, 1);
		watch.release();
		assert.equal(calls.size, 0);
	});

	it("is quiet when no call ran beside a run, not when one ran at the mark or started since", async () => {
		const calls = new RunningCalls();
		const watch = calls.watch("thing");
		const quiet = watch.mark();
		assert.equal(watch.quietSince(quiet), true);
		const one = started(calls, "thing", "workspace");
		const atMark = watch.mark();
		one.resolve("ok");
		await one.answer;
		// It ended before the check: it ran at the mark, so it may have written after the run.
		assert.equal(watch.quietSince(atMark), false, "a call running at the mark is seen");
		watch.release();
	});

	it("sees a call that started after the mark and ended before the check", async () => {
		const calls = new RunningCalls();
		const watch = calls.watch("thing");
		// A call before the mark, ended: the watch outlives it.
		const earlier = started(calls, "thing", "workspace");
		earlier.resolve("ok");
		await earlier.answer;
		const mark = watch.mark();
		const brief = started(calls, "thing", "workspace");
		brief.resolve("ok");
		await brief.answer;
		assert.equal(watch.quietSince(mark), false, "a call started after the mark is seen");
		assert.equal(calls.size, 1);
		watch.release();
		assert.equal(calls.size, 0);
	});

	it("waits idle until the last call ends; resolves at once when none runs", async () => {
		const calls = new RunningCalls();
		const watch = calls.watch("thing");
		await withCtx((ctx) => watch.idle(ctx));
		const first = started(calls, "thing", "workspace");
		const second = started(calls, "thing", "workspace");
		let idle = false;
		const waited = withCtx((ctx) => watch.idle(ctx)).then(() => {
			idle = true;
		});
		first.resolve("ok");
		await first.answer;
		await turn();
		assert.equal(idle, false);
		second.resolve("ok");
		await waited;
		watch.release();
		assert.equal(calls.size, 0);
	});

	it("rejects its idle wait when the context aborts; the call goes on counted", async () => {
		const calls = new RunningCalls();
		const watch = calls.watch("thing");
		const one = started(calls, "thing", "workspace");
		const abort = new AbortController();
		const waited = withCtx((ctx) => watch.idle(ctx), abort.signal);
		abort.abort();
		await assert.rejects(waited);
		assert.deepEqual(watch.mark(), { running: 1, starts: 1 });
		one.resolve("ok");
		await one.answer;
		watch.release();
		assert.equal(calls.size, 0);
	});

	it("two watches of one id share its entry: it stays until both are released and no call runs", async () => {
		const calls = new RunningCalls();
		const first = calls.watch("thing");
		const second = calls.watch("thing");
		const one = started(calls, "thing", "workspace");
		assert.deepEqual(second.mark(), { running: 1, starts: 1 });
		first.release();
		one.resolve("ok");
		await one.answer;
		assert.equal(calls.size, 1);
		second.release();
		assert.equal(calls.size, 0);
	});
});

describe("untilQuiet", () => {
	it("runs the cleanup once when no call runs beside it, counting no rerun", async () => {
		const calls = new RunningCalls();
		const reruns = w.count(CLEANUP_RERUNS);
		let runs = 0;
		await withCtx((ctx) => untilQuiet(calls, "thing", async () => void runs++, ctx));
		assert.equal(runs, 1);
		assert.equal(w.count(CLEANUP_RERUNS) - reruns, 0);
		assert.equal(calls.size, 0);
	});

	it("runs it again after each round of calls beside a run, waiting for them to end", async () => {
		const calls = new RunningCalls();
		const reruns = w.count(CLEANUP_RERUNS);
		const beside = started(calls, "thing", "workspace");
		let next: ReturnType<typeof started> | undefined;
		const runs: number[] = [];
		const done = withCtx((ctx) =>
			untilQuiet(
				calls,
				"thing",
				async () => {
					runs.push(runs.length + 1);
					// The second run has a call starting beside it: one round more.
					if (runs.length === 2) next = started(calls, "thing", "workspace");
				},
				ctx,
			),
		);
		await turn();
		// No run while the call beside the first runs.
		assert.deepEqual(runs, [1]);
		beside.resolve("ok");
		const second = await eventually(
			() => next,
			(call) => call !== undefined,
		);
		assert.deepEqual(runs, [1, 2]);
		second!.resolve("ok");
		await done;
		assert.deepEqual(runs, [1, 2, 3]);
		assert.equal(w.count(CLEANUP_RERUNS) - reruns, 2);
		assert.equal(calls.size, 0);
	});

	it("starts no run for a job already stopped", async () => {
		const calls = new RunningCalls();
		const abort = new AbortController();
		let runs = 0;
		const outcome = await withCtx((ctx) => {
			// Stopped before its first run.
			abort.abort();
			return untilQuiet(calls, "thing", async () => void runs++, ctx);
		}, abort.signal).then(
			() => "done",
			() => "aborted",
		);
		assert.deepEqual([runs, outcome, calls.size], [0, "aborted", 0], "a stopped job starts no run");
	});

	it("starts no run once its context aborted, also when the calls beside the last one ended already", async () => {
		const calls = new RunningCalls();
		const abort = new AbortController();
		let runs = 0;
		const outcome = await withCtx(
			(ctx) =>
				untilQuiet(
					calls,
					"thing",
					async () => {
						if (++runs > 1) return;
						// A call starts and ends beside the run, then the job stops before the run returns.
						await calls.run("thing", "workspace", async () => null, undefined, undefined);
						abort.abort();
					},
					ctx,
				),
			abort.signal,
		).then(
			() => "done",
			() => "aborted",
		);
		assert.deepEqual([runs, outcome, calls.size], [1, "aborted", 0], "a stopped job starts no further run");
	});

	it("rethrows the context's abort while it waits, and a cleanup's throw, releasing its watch", async () => {
		const calls = new RunningCalls();
		const beside = started(calls, "thing", "workspace");
		const abort = new AbortController();
		const waited = withCtx((ctx) => untilQuiet(calls, "thing", async () => {}, ctx), abort.signal);
		await turn();
		abort.abort();
		await assert.rejects(waited);
		beside.resolve("ok");
		await beside.answer;
		assert.equal(calls.size, 0);
		await assert.rejects(
			withCtx((ctx) =>
				untilQuiet(
					calls,
					"thing",
					async () => {
						throw new Error("not yet");
					},
					ctx,
				),
			),
			/not yet/,
		);
		assert.equal(calls.size, 0);
	});
});

describe("the process's one count", () => {
	it("is served by the things facet, the same object across a kind plugin's reload", async () => {
		const before = (await w.host.registry(ThingCalls, context)).value;
		assert.ok(before instanceof RunningCalls);
		await w.reload(BOARD_PATH, context);
		assert.equal((await w.host.registry(ThingCalls, context)).value, before);
		await w.reload(
			BOARD_PATH,
			context,
			defineFacet(() => {}),
		);
		assert.equal((await w.host.registry(ThingCalls, context)).value, before);
	});
});
