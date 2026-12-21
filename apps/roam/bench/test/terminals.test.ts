// The terminals bench (`bench/terminals.ts`) in the result format: run quick, it records the full frames and the frames
// after a repaint per second, and the heap allocated per full frame.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { declared, quickRun } from "./quick-run.ts";

describe("the terminals bench", () => {
	it("records its metrics, quick", { timeout: 600_000 }, async () => {
		const result = await quickRun("terminals");
		assert.equal(result.bench, "terminals");
		assert.deepEqual(declared(result), [
			["terminals: a full frame", "ops/s", { kind: "relative", share: 0.1 }, undefined, true, 10],
			[
				"terminals: a frame after ten rows repainted",
				"ops/s",
				{ kind: "relative", share: 0.1 },
				undefined,
				true,
				10,
			],
			["terminals: a full frame, allocated", "bytes/op", { kind: "absolute", amount: 8 }, undefined, false, 3],
		]);
	});
});
