// The route bench (`bench/route.ts`) in the result format: run quick, p4's side and p3's (`--app p3`) record the same
// names, so `bench:compare -- --against p3 route` pairs them.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { declared, quickRun } from "./quick-run.ts";

describe("the route bench", () => {
	it("records its metrics, quick, under the same names on both sides", { timeout: 600_000 }, async () => {
		for (const args of [[], ["--app", "p3"]]) {
			const result = await quickRun("route", args);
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
		}
	});
});
