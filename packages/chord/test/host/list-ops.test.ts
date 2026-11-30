// The ops of a list's splices (`list-ops.ts`; D61, shared by lists over named queries and over ordered sources): rows
// of a key taken out and put back that keep their order send their own diff, the others are splices of `["rows"]`.

import { describe, expect, it } from "vitest";
import { applyImmutable, type Op } from "../../src/delta/index.ts";
import { type ListSplice, type SpliceKeys, spliceOps } from "../../src/host/list-ops.ts";
import type { JsonValue } from "../../src/json.ts";

type Item = { readonly id: string; readonly text: string };

/** A splice of a test list: rows taken out of `before` at `at`, `inserted` put in. */
type TestSplice = ListSplice & { readonly before: readonly Item[]; readonly inserted: readonly Item[] };

const KEYS: SpliceKeys<TestSplice> = {
	removed: (splice, at) => splice.before[splice.at + at]!.id,
	inserted: (splice, at) => splice.inserted[at]!.id,
	sameKey: (splice) => splice.before[splice.at]!.id === splice.inserted[0]!.id,
};

const item = (id: string, text = id): Item => ({ id, text });

/** The ops of one splice of `before`, checked to make the list's rows of `after`. */
function opsOf(before: Item[], at: number, removed: number, inserted: Item[]): Op[] {
	const ops: Op[] = [];
	const splice: TestSplice = { at, removed: { length: removed }, inserted, before };
	spliceOps(splice, KEYS, before, [...inserted], at, ops);
	const after = [...before.slice(0, at), ...inserted, ...before.slice(at + removed)];
	expect(applyImmutable({ rows: before } as JsonValue, ops)).toEqual({ rows: after });
	return ops;
}

describe("one splice's ops", () => {
	it("sends only rows gone or only new rows as one splice", () => {
		const before = [item("a"), item("b"), item("c")];
		expect(opsOf(before, 1, 1, [])).toEqual([["p", ["rows"], 1, 1, []]]);
		expect(opsOf(before, 1, 0, [item("x")])).toEqual([["p", ["rows"], 1, 0, [item("x")]]]);
	});

	it("sends a row changed in its place as its own diff, nothing when it is the same row", () => {
		const before = [item("a"), item("b"), item("c")];
		expect(opsOf(before, 1, 1, [item("b", "B")])).toEqual([["s", ["rows", 1, "text"], "B"]]);
		expect(opsOf(before, 1, 1, [before[1]!])).toEqual([]);
		// Another key in its place: a splice.
		expect(opsOf(before, 1, 1, [item("x")])).toEqual([["p", ["rows"], 1, 1, [item("x")]]]);
	});

	it("keeps the most rows that keep their order and moves the others", () => {
		const before = [item("a"), item("b"), item("c"), item("d")];
		// d moves to the front, a and c change: a, b and c stay.
		const ops = opsOf(before, 0, 4, [item("d"), item("a", "A"), item("b"), item("c", "C")]);
		expect(ops).toEqual([
			["p", ["rows"], 0, 0, [item("d")]],
			["s", ["rows", 1, "text"], "A"],
			["s", ["rows", 3, "text"], "C"],
			["p", ["rows"], 4, 1, []],
		]);
	});
});
