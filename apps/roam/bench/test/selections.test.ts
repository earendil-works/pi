// The Selections' bench (`bench/selections.ts`) in the result format: run quick (400 sessions and 400 things, 10 rounds),
// it records, for a Selection of sessions and one of things alike, one opened, its heap, and the World's time in the
// commits that reach 50 people's; the things grouped by place at a role change and as a session goes Private and is
// archived; and an owner's opened. Times with the default +10 %, heaps with +0.5 MiB.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { declared, quickRun } from "./quick-run.ts";

const TIME = { kind: "relative", share: 0.1 } as const;
const MEMORY = { kind: "absolute", amount: 0.5 } as const;

describe("the Selections bench", () => {
	it("records its metrics, quick", { timeout: 600_000 }, async () => {
		const result = await quickRun("selections");
		assert.equal(result.bench, "selections");
		const people = (what: string) => [
			[`one person's ${what}: opened`, "ms", TIME, undefined, true, 10],
			[`one person's ${what}: the heap one open Selection holds`, "MiB", MEMORY, undefined, false, 1],
			[`50 people's ${what}: the group's role changed above them all`, "ms", TIME, undefined, false, 10],
			[`50 people's ${what}: the group's role changed high in the tree`, "ms", TIME, undefined, false, 10],
			[`50 people's ${what}: one person's role changed high in the tree`, "ms", TIME, undefined, false, 10],
			[`50 people's ${what}: a role on one of them`, "ms", TIME, undefined, false, 10],
			[`50 people's ${what}: one's activity`, "ms", TIME, undefined, false, 10],
		];
		assert.deepEqual(declared(result), [
			...people("sessions"),
			...people("things"),
			["50 people's things by place: one person's role at a folder changed", "ms", TIME, undefined, false, 10],
			...["holding a thing", "holding none"].flatMap((what) =>
				["Private", "archived"].map((change) => [
					`50 people's things by place: a session ${what} ${change}`,
					"ms",
					TIME,
					undefined,
					false,
					10,
				]),
			),
			["an owner's things: opened", "ms", TIME, undefined, true, 10],
		]);
	});
});
