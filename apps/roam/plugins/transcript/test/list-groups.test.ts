// The list's groups (`list/groups.ts`): a row keeps its group whatever comes around it.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { type Grouped, grouped } from "../list/groups.ts";

/** Rows `from` to `to`, by key. */
const keys = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => `r${from + i}`);

/** Each group as its rows; one that hangs past the column after a `+`. */
const drawn = (rows: readonly string[], of: Grouped) =>
	of.groups.map((group) => `${group.hangs ? "+" : ""}${rows.slice(group.from, group.to).join(" ")}`);

describe("the list's groups", () => {
	it("open with the settled rows in the column and the others hanging past it", () => {
		const rows = keys(1, 8);
		assert.deepEqual(drawn(rows, grouped(rows, 0, 6)), ["r1 r2 r3 r4 r5", "r6", "+r7 r8"]);
	});

	it("keep each row's group as older rows come above, in groups of their own", () => {
		const first = grouped(keys(10, 16), 0, 7);
		const rows = keys(3, 16);
		const second = grouped(rows, 0, 14, first);
		assert.deepEqual(drawn(rows, second), ["r3 r4", "r5 r6 r7 r8 r9", "r10 r11 r12 r13 r14", "r15 r16"]);
		assert.equal(second.of.get("r10")!.id, first.of.get("r10")!.id);
		assert.equal(second.of.get("r16")!.id, first.of.get("r16")!.id);
	});

	it("hang what comes after the last row, filling the last such group", () => {
		let rows = keys(1, 3);
		let groups = grouped(rows, 0, 3);
		for (const to of [4, 8, 9, 10]) {
			rows = keys(1, to);
			groups = grouped(rows, 0, to, groups);
		}
		assert.deepEqual(drawn(rows, groups), ["r1 r2 r3", "+r4 r5 r6 r7 r8", "+r9 r10"]);
	});

	it("keep rows that come between two of a group among them, and a filled gap in the column", () => {
		const first = grouped(["a", "b", "c", "d", "e", "f"], 0, 6);
		const among = ["a", "b", "x", "y", "z", "c", "d", "e", "f"];
		assert.deepEqual(drawn(among, grouped(among, 0, 9, first)), ["a b x y z c d e", "f"]);
		const gap = ["a", "b", "c", "d", ...keys(1, 12), "f"];
		assert.deepEqual(drawn(gap, grouped(gap, 0, gap.length, first)), [
			"a b c d r1",
			"r2 r3 r4 r5 r6",
			"r7 r8 r9 r10 r11",
			"r12",
			"f",
		]);
	});

	it("open anew once none of the rows is left", () => {
		const first = grouped(keys(1, 3), 0, 3);
		const rows = ["a", "b"];
		const second = grouped(rows, 0, 1, first);
		assert.deepEqual(drawn(rows, second), ["a", "+b"]);
		assert.ok(second.groups.every((group) => group.id >= first.next));
	});

	it("leave out what isn't drawn, and a group that lost its first rows keeps the rest", () => {
		const first = grouped(keys(1, 12), 0, 12);
		const rows = keys(1, 13);
		const second = grouped(rows, 7, 13, first);
		assert.deepEqual(drawn(rows, second), ["r8 r9 r10", "r11 r12", "+r13"]);
		assert.equal(second.of.get("r8")!.id, first.of.get("r8")!.id);
	});
});
