// The move bench (`bench/move.ts`) in the result format: run quick (300 sessions, 2 rounds), it records the largest
// project moved (the write's answer, the World's part, a report queued behind it, the lines rewritten), the pre-move
// report through the real contributions (budget 100 ms) and its parts, the World's part with workers' `Gives` and
// presence askers held below, with lists open (the World's part's budget 40 ms), and the query runs held `Workspace`
// objects add to a move (budget 0); times with the default +10 %, counts exact.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { declared, quickRun } from "./quick-run.ts";

const TIME = { kind: "relative", share: 0.1 } as const;
const COUNT = { kind: "absolute", amount: 0 } as const;

describe("the move bench", () => {
	it("records its metrics, quick", { timeout: 600_000 }, async () => {
		const result = await quickRun("move");
		assert.equal(result.bench, "move");
		assert.equal(result.quick, true);
		assert.deepEqual(declared(result), [
			["the largest project moved, removing its group uses: to the write's answer", "ms", TIME, undefined, false, 1],
			["the largest project moved, removing its group uses: the World's part", "ms", TIME, undefined, false, 1],
			["the largest project moved: to the write's answer", "ms", TIME, undefined, false, 1],
			["the largest project moved: the World's part of its commit", "ms", TIME, undefined, false, 1],
			["the largest project moved: a report queued behind it", "ms", TIME, undefined, false, 1],
			["the largest project moved: lines rewritten (live and archived)", "count", COUNT, undefined, false, 1],
			["the pre-move report: to its answer, through the real contributions", "ms", TIME, 100, false, 2],
			["the pre-move report: the lost set (two World answers)", "ms", TIME, undefined, false, 2],
			[
				"the pre-move report: the sessions' choices naming them, by the thing's index",
				"ms",
				TIME,
				undefined,
				false,
				2,
			],
			[
				"the pre-move report: the sessions' choices naming them, by each session's key",
				"ms",
				TIME,
				undefined,
				false,
				2,
			],
			["the pre-move report: lost things", "count", COUNT, undefined, false, 1],
			["the pre-move report: choices naming them", "count", COUNT, undefined, false, 1],
			[
				"the largest project moved with 200 workers' Gives held below: the World's part",
				"ms",
				TIME,
				undefined,
				false,
				2,
			],
			[
				"the largest project moved with 50 presence askers held below: the World's part",
				"ms",
				TIME,
				undefined,
				false,
				2,
			],
			["the largest project moved with lists open: to the write's answer", "ms", TIME, undefined, false, 2],
			["the largest project moved with lists open: the World's part of its commit", "ms", TIME, 40, false, 2],
			[
				"the largest project moved with lists open: until the member's by-place view shows it",
				"ms",
				TIME,
				undefined,
				false,
				2,
			],
			[
				"the largest project moved with lists open: the by-place view's pages asked again (told empty)",
				"count",
				COUNT,
				undefined,
				false,
				1,
			],
			["a move with 1,000 Workspace objects held below: the query runs they add", "count", COUNT, 0, false, 1],
		]);
	});
});
