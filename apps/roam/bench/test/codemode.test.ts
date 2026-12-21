// The code-mode bench (`bench/codemode.ts`) in the result format: run quick, it records each row as a metric (the
// workers' memory idle, after scripts, with scripts computing and waiting, and after; the scripts' times with the
// first apart; another conversation's answers; the replays with their cold first apart), each with its declared
// threshold, and no budget from source (a release run carries the 55 MiB budget on its settled rows only).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Threshold } from "../support/result.ts";
import { declared, quickRun } from "./quick-run.ts";

const TIME: Threshold = { kind: "relative", share: 0.1 };
const MIB: Threshold = { kind: "absolute", amount: 0.5 };

/** A worker row of the quick run's 3 workers. */
const worker = (name: string) => [name, "MiB", MIB, undefined, false, 3];

describe("the code-mode bench", () => {
	it("records its metrics, quick", { timeout: 600_000 }, async () => {
		const result = await quickRun("codemode");
		assert.equal(result.bench, "codemode");
		assert.equal(result.quick, true);
		assert.deepEqual(declared(result), [
			worker("worker, idle, code mode installed and unused"),
			[
				"a worker's first script, send to its first call (the wasm compiled, a thread and a VM started)",
				"ms",
				TIME,
				undefined,
				false,
				3,
			],
			["a worker's first script, send to settled", "ms", TIME, undefined, false, 3],
			worker("worker, after 1 script"),
			worker("worker, after 10 scripts"),
			worker("worker, after 50 scripts"),
			worker("worker, after 100 scripts"),
			["a later script, send to settled, every worker at once", "ms", TIME, undefined, false, 10],
			worker("worker, one script computing"),
			worker("worker, three scripts computing at once"),
			["another conversation's answer while three scripts compute", "ms", TIME, undefined, false, 3],
			["another conversation's answer while none does", "ms", TIME, undefined, false, 3],
			worker("worker, one script waiting on a parked call"),
			worker("worker, three scripts waiting on a parked call"),
			worker("worker, peak while scripts computed or waited"),
			worker("worker, after the computing and waiting scripts ended"),
			["replay: a script with 10 journaled calls, reopen to live", "ms", TIME, undefined, true, 2],
			["replay: a script with 100 journaled calls, reopen to live", "ms", TIME, undefined, true, 2],
		]);
	});
});
