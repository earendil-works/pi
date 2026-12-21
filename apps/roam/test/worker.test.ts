// A session worker's end (`src/worker.ts`'s `workerEnding`, `WorkerRuntime.end` and `atEnd`): the latch at the first
// call, each registered step once under the worker's own context, then one stop, also when a step throws at once or
// rejects; a second end does nothing, a step registered once ending or taken back never runs, and a take-back removes
// exactly its own registration. The real worker's refusal of a reload while it ends is the runner's case
// (`plugins/runner/test/runner.test.ts`).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { workerEnding } from "../src/worker.ts";
import { eventually } from "./until.ts";

describe("a worker's end", () => {
	it("latches at once, runs each step once, then stops once", async () => {
		let stops = 0;
		const ran: string[] = [];
		const ending = workerEnding(ids.session("s1"), () => void stops++);
		const release = Promise.withResolvers<void>();
		ending.atEnd(async () => {
			ran.push("first");
			await release.promise;
		});
		ending.atEnd(async () => void ran.push("second"));
		ending.end();
		assert.equal(ending.ending, true);
		ending.end();
		assert.deepEqual([ran, stops], [["first", "second"], 0], "the stop waits for every step");
		release.resolve();
		await eventually(
			() => stops,
			(count) => count === 1,
		);
		assert.deepEqual(ran, ["first", "second"]);
	});

	// Astra, ERNDL-1250 worker-end recheck: a step that threw at once latched the worker without stopping it.
	for (const failure of ["throws at once", "rejects"] as const) {
		it(`stops once when a step ${failure}, the failure reported`, async () => {
			let stops = 0;
			const ending = workerEnding(ids.session("s1"), () => void stops++);
			const error = new Error("the step failed");
			ending.atEnd(
				failure === "throws at once"
					? () => {
							throw error;
						}
					: () => Promise.reject(error),
			);
			ending.end();
			await eventually(
				() => stops,
				(count) => count === 1,
			);
		});
	}

	// Astra, ERNDL-1250 worker-end registration recheck: one owner's take-back removed another owner's registration of
	// the same function.
	it("takes back exactly one registration: another of the same step still runs", async () => {
		let calls = 0;
		let stops = 0;
		const join = Promise.withResolvers<void>();
		const ending = workerEnding(ids.session("s1"), () => void stops++);
		const shared = async () => {
			calls++;
			await join.promise;
		};
		const takeBackA = ending.atEnd(shared);
		ending.atEnd(shared);
		takeBackA();
		ending.end();
		assert.deepEqual([calls, stops], [1, 0]);
		join.resolve();
		await eventually(
			() => stops,
			(count) => count === 1,
		);
	});

	it("runs no step registered once ending, nor one taken back", async () => {
		let stops = 0;
		const ran: string[] = [];
		const ending = workerEnding(ids.session("s1"), () => void stops++);
		const takeBack = ending.atEnd(async () => void ran.push("taken back"));
		takeBack();
		ending.end();
		ending.atEnd(async () => void ran.push("late"));
		await eventually(
			() => stops,
			(count) => count === 1,
		);
		assert.deepEqual(ran, []);
	});
});
