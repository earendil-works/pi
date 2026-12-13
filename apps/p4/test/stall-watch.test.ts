// The server's watch on its own event loop: a check that runs at least 5 s late is reported with how late it ran;
// one less late is not. Fake timers and a fake clock stand for a loop that did not run.

import assert from "node:assert/strict";
import { afterEach, describe, it, mock } from "node:test";
import { STALL_CHECK_MS, STALL_MS, watchStalls } from "../src/stall-watch.ts";

describe("the server's stall watch", () => {
	afterEach(() => mock.timers.reset());

	it("reports a check that ran at least 5 s late, by how late, and none that ran on time or less late", () => {
		mock.timers.enable({ apis: ["setInterval", "Date"], now: 0 });
		const reported: number[] = [];
		watchStalls((ms) => reported.push(ms));
		mock.timers.tick(STALL_CHECK_MS);
		// The loop did not run: the clock moves on, the timer fires only once the process runs again.
		mock.timers.setTime(Date.now() + STALL_MS - 1);
		mock.timers.tick(STALL_CHECK_MS);
		assert.deepEqual(reported, [], "less than 5 s late");
		mock.timers.setTime(Date.now() + STALL_MS);
		mock.timers.tick(STALL_CHECK_MS);
		assert.deepEqual(reported, [STALL_MS]);
		mock.timers.tick(STALL_CHECK_MS);
		assert.deepEqual(reported, [STALL_MS], "on time again");
	});
});
