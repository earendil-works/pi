// The machines' bench (`bench/environments.ts`) in the result format: run quick (3 rounds, 10 pickers, 1,000 env
// calls), it records the picker's first value and a tick change reaching it with the default +10 %, the heap one open
// picker holds per picker with +25 %, the query runs of a tick change as a count, and the machine part's env per call
// beside a direct NodeExecutionEnv with the default +10 %.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { declared, quickRun } from "./quick-run.ts";

const TIME = { kind: "relative", share: 0.1 } as const;
const COUNT = { kind: "absolute", amount: 0 } as const;
const HEAP = { kind: "relative", share: 0.25 } as const;

describe("the environments bench", () => {
	it("records its metrics, quick", { timeout: 600_000 }, async () => {
		const result = await quickRun("environments");
		assert.equal(result.bench, "environments");
		assert.equal(result.quick, true);
		assert.deepEqual(declared(result), [
			["Machines: its first value, 200 things given beside 4 machines", "ms", TIME, undefined, false, 3],
			[
				"Machines: the Agents' Work withheld on a machine, until an open picker shows it",
				"ms",
				TIME,
				undefined,
				false,
				3,
			],
			["Machines: the heap one open picker holds", "bytes/op", HEAP, undefined, false, 1],
			[
				"Machines: Chord's query runs for a tick change reaching an open picker",
				"count",
				COUNT,
				undefined,
				false,
				1,
			],
			["the machine part's env, per call", "ms", TIME, undefined, false, 3],
			["a direct NodeExecutionEnv, per call", "ms", TIME, undefined, false, 3],
		]);
	});
});
