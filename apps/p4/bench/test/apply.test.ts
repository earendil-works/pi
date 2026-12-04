// The apply bench (`bench/apply.ts`) in the result format: run quick, it records the first apply after a start (the
// first launch's apart), the applies after a base edit and with nothing changed, under the names `bench:compare`
// matches across runs and between p4 and p3 (`--against p3`; the p3 side runs in the compares, not here). The soak's
// readings are metrics too; the soak itself takes minutes and is run by hand (`testing.md`, "Performance").

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { declared, quickRun } from "./quick-run.ts";

describe("the apply bench", () => {
	it("records its metrics, quick", { timeout: 600_000 }, async () => {
		const result = await quickRun("apply");
		assert.equal(result.bench, "apply");
		assert.deepEqual(declared(result), [
			["first apply after a start", "ms", { kind: "relative", share: 0.1 }, undefined, true, 10],
			["apply after a base edit", "ms", { kind: "relative", share: 0.1 }, undefined, false, 10],
			["apply, nothing changed since", "ms", { kind: "relative", share: 0.1 }, undefined, false, 10],
		]);
	});
});
