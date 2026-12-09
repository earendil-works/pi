// The whole lists' bench (`bench/lists.ts`) in the result format: run quick (a level of 300, 2 rounds), it records a
// large level's first value, heap and one child made until the last of 30 watchers shows it; a stream of facts updates
// on a watched level of sessions at 50 and 500 running (updates per second, a publication until its watcher's value,
// the heap per update); a viewer's paths to presence built and built again; the coding rail's first values and heap; a
// person renamed while 30 people lists show them, its time and heap.
// Times with the default +10 %, rates with the default -10 %, heaps with +0.5 MiB, bytes per update with +10 %.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { declared, quickRun } from "./quick-run.ts";

const TIME = { kind: "relative", share: 0.1 } as const;
const MEMORY = { kind: "absolute", amount: 0.5 } as const;

describe("the lists bench", () => {
	it("records its metrics, quick", { timeout: 600_000 }, async () => {
		const result = await quickRun("lists");
		assert.equal(result.bench, "lists");
		assert.equal(result.quick, true);
		assert.deepEqual(
			declared(result).map(([name, unit, , , , n]) => [name, unit, n]),
			[
				["a large level: its first value, whole", "ms", 2],
				["a large level: the heap one open level holds", "MiB", 2],
				["a large level: one child made, until the last of 30 watchers shows it", "ms", 2],
				["a level of sessions, 50 running: facts updates absorbed", "ops/s", 1],
				["a level of sessions, 50 running: a publication until its watcher's value", "ms", 1],
				["a level of sessions, 50 running: heap allocated per update", "bytes/op", 1],
				["a level of sessions, 500 running: facts updates absorbed", "ops/s", 1],
				["a level of sessions, 500 running: a publication until its watcher's value", "ms", 1],
				["a level of sessions, 500 running: heap allocated per update", "bytes/op", 1],
				["paths to presence, team 50: built at the first inert hold (Coding's children)", "ms", 2],
				["paths to presence, team 50: a put-in, built again", "ms", 2],
				["the coding rail, team 50: Coding and a project expanded, first values", "ms", 2],
				["the coding rail, team 50: the heap its open levels hold", "MiB", 2],
				["a person renamed, team 50: the commit followed, 30 open people lists patched", "ms", 2],
				["a person renamed, team 50: the heap after", "MiB", 2],
			],
		);
		assert.deepEqual(declared(result)[0]![2], TIME);
		assert.deepEqual(declared(result)[1]![2], MEMORY);
	});
});
