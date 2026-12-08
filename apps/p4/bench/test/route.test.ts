// The route bench (`bench/route.ts`) in the result format: run quick, it records the navigations per second and the
// heap allocated per navigation.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { declared, quickRun } from "./quick-run.ts";

describe("the route bench", () => {
	it("records its metrics, quick", { timeout: 600_000 }, async () => {
		const result = await quickRun("route");
		assert.equal(result.bench, "route");
		assert.deepEqual(declared(result), [
			["route: a navigation (parse and format)", "ops/s", { kind: "relative", share: 0.1 }, undefined, true, 10],
			[
				"route: a navigation (parse and format), allocated",
				"bytes/op",
				{ kind: "absolute", amount: 8 },
				undefined,
				false,
				3,
			],
		]);
	});
});
