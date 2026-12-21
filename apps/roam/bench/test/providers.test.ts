// The providers bench (`bench/providers.ts`) in the result format: run quick (3 timed runs, the heap at 20 and 100
// sessions, two readings of each worker heap row), it records each measure under its name with its unit and threshold:
// times with the default +10 % and their cold run apart, sizes +10 %, the heap per session with its own threshold,
// the worker heap rows with the default +0.5 MiB.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { declared, quickRun } from "./quick-run.ts";

const TIME = { kind: "relative", share: 0.1 } as const;
const SIZE = { kind: "relative", share: 0.1 } as const;
const PER_SESSION = { kind: "absolute", amount: 1024 } as const;
const MIB = { kind: "absolute", amount: 0.5 } as const;

describe("the providers bench", () => {
	it("records its metrics, quick", { timeout: 600_000 }, async () => {
		const result = await quickRun("providers");
		assert.equal(result.bench, "providers");
		assert.equal(result.quick, true);
		assert.deepEqual(declared(result), [
			["SessionModels cold to complete, 1 model provider", "ms", TIME, undefined, true, 3],
			["SessionModels cold to complete, 5 model providers", "ms", TIME, undefined, true, 3],
			["a model provider's Use reaching the last of 100 SessionModels holders", "ms", TIME, undefined, true, 5],
			["a worker's definitions of 3 models in use, JSON", "bytes", SIZE, undefined, false, 1],
			["its provider's whole model list as definitions, JSON", "bytes", SIZE, undefined, false, 1],
			["heap per session holding SessionModels, 20 sessions", "bytes/op", PER_SESSION, undefined, false, 1],
			["heap per session holding SessionModels, 100 sessions", "bytes/op", PER_SESSION, undefined, false, 1],
			["worker heap: one provider's request code", "MiB", MIB, undefined, false, 2],
			["worker heap: all of pi-ai's providers", "MiB", MIB, undefined, false, 2],
		]);
	});
});
