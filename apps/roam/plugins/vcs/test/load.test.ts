// A pane's load slots (`load.ts`, `LoadSlots`): no more loads run at once than its slots, the waiting ones start in
// turn as running ones end (a failed one too), and one aborted while it waits never runs.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { LoadSlots } from "../load.ts";

/** A load that runs until `end` is called: `started` says whether it began. */
function held() {
	let end: () => void = () => {};
	let fail: (error: Error) => void = () => {};
	const load = {
		started: false,
		run: () =>
			new Promise<string>((resolve, reject) => {
				load.started = true;
				end = () => resolve("done");
				fail = reject;
			}),
		end: () => end(),
		fail: (error: Error) => fail(error),
	};
	return load;
}

describe("load slots", () => {
	it("runs at most its slots at once, the next starting as one ends", async () => {
		const slots = new LoadSlots(2);
		const loads = [held(), held(), held()];
		const answers = loads.map((load) => slots.run(load.run, undefined));
		await Promise.resolve();
		assert.deepEqual(
			loads.map((load) => load.started),
			[true, true, false],
		);
		loads[0]!.end();
		assert.equal(await answers[0], "done");
		await new Promise((resolve) => setImmediate(resolve));
		assert.equal(loads[2]!.started, true);
		loads[1]!.end();
		loads[2]!.end();
		assert.deepEqual(await Promise.all(answers.slice(1)), ["done", "done"]);
	});

	it("hands a failed load's slot on", async () => {
		const slots = new LoadSlots(1);
		const first = held();
		const second = held();
		const failed = slots.run(first.run, undefined);
		const next = slots.run(second.run, undefined);
		await Promise.resolve();
		first.fail(new Error("gone"));
		await assert.rejects(failed, /gone/);
		await new Promise((resolve) => setImmediate(resolve));
		assert.equal(second.started, true);
		second.end();
		assert.equal(await next, "done");
	});

	it("never runs a load aborted while it waits, and keeps its slot for the next", async () => {
		const slots = new LoadSlots(1);
		const first = held();
		const dropped = held();
		const last = held();
		const aborted = new AbortController();
		const running = slots.run(first.run, undefined);
		const waiting = slots.run(dropped.run, aborted.signal);
		const after = slots.run(last.run, undefined);
		aborted.abort(new Error("left"));
		await assert.rejects(waiting, /left/);
		first.end();
		await running;
		await new Promise((resolve) => setImmediate(resolve));
		assert.equal(dropped.started, false);
		assert.equal(last.started, true);
		last.end();
		assert.equal(await after, "done");
	});
});
