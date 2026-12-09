// The archive bench (`bench/archive.ts`) in the result format: run quick (300 sessions, 2 rounds), it records the
// largest project archived and restored (the write's answer, the World's part, a report queued behind it) and the
// archived fold's opening and change, and Pi's archive list's (the coding rail's), times with the default +10 %, the
// heap the open fold holds with the default +0.5 MiB, the fold's first page as a count.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { declared, quickRun } from "./quick-run.ts";

const TIME = { kind: "relative", share: 0.1 } as const;
const COUNT = { kind: "absolute", amount: 0 } as const;
const MEMORY = { kind: "absolute", amount: 0.5 } as const;

describe("the archive bench", () => {
	it("records its metrics, quick", { timeout: 600_000 }, async () => {
		const result = await quickRun("archive");
		assert.equal(result.bench, "archive");
		assert.equal(result.quick, true);
		assert.deepEqual(declared(result), [
			["the largest project archived or restored: to the write's answer", "ms", TIME, undefined, false, 4],
			["the largest project archived or restored: the World's part of its commit", "ms", TIME, undefined, false, 4],
			["the largest project archived or restored: a report queued behind it", "ms", TIME, undefined, false, 4],
			["the archived fold of the largest project: its opening", "ms", TIME, undefined, false, 2],
			["the archived fold of the largest project: a session archived, until shown", "ms", TIME, undefined, false, 2],
			["the archived fold of the largest project: the heap it holds while open", "MiB", MEMORY, undefined, false, 2],
			["the archived fold of the largest project: its first page's rows", "count", COUNT, undefined, false, 1],
			["Pi's archive list (the coding rail's): its opening", "ms", TIME, undefined, false, 2],
			["Pi's archive list (the coding rail's): a session archived, until shown", "ms", TIME, undefined, false, 2],
		]);
	});
});
