// The server's watch on its own event loop: a check that runs at least 5 s late on the monotonic clock is reported
// with how late it ran; one less late is not, nor a step of the wall clock. Fake timers and a stand-in monotonic clock
// stand for a loop that did not run.

import assert from "node:assert/strict";
import { afterEach, describe, it, mock } from "node:test";
import { STALL_CHECK_MS, STALL_MS, watchStalls } from "../src/stall-watch.ts";

describe("the server's stall watch", () => {
	afterEach(() => {
		mock.restoreAll();
		mock.timers.reset();
	});

	it("reports a check that ran at least 5 s late, by how late, and none that ran on time, less late or after a wall clock step", () => {
		let now = 0;
		mock.method(performance, "now", () => now);
		mock.timers.enable({ apis: ["setInterval", "Date"], now: 0 });
		const reported: number[] = [];
		watchStalls((ms) => reported.push(ms));
		/** One check, `late` ms after it was due: the loop did not run meanwhile, then runs it. */
		const check = (late: number): void => {
			now += STALL_CHECK_MS + late;
			mock.timers.tick(STALL_CHECK_MS);
		};
		check(0);
		check(STALL_MS - 1);
		assert.deepEqual(reported, [], "on time, then less than 5 s late");
		check(STALL_MS);
		assert.deepEqual(reported, [STALL_MS]);
		// The wall clock steps 30 s (NTP), the monotonic one does not.
		mock.timers.setTime(Date.now() + 30_000);
		check(0);
		assert.deepEqual(reported, [STALL_MS], "a wall clock step is no stall");
	});
});
