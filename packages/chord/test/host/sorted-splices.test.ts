// `sortedSplices` (ERNDL-1317, D232 2): the ops that turn a sorted array into another, top-level splices in ascending
// order by a merge walk; equal rows of a key keep `before`'s objects (put back into `after`), so they send nothing.

import { describe, expect, it } from "vitest";
import { applyImmutable } from "../../src/delta/index.ts";
import { sortedSplices } from "../../src/host/index.ts";
import { type Row, Rows, row, rowsOf, sorted } from "./fixtures/ordered.ts";

/** The ops from `before` to `after` (sorted), checked to make `after` and to be ascending top-level splices. */
function splicesOf(before: Row[], after: Row[]) {
	const next = sorted(after);
	const ops = sortedSplices(before, next, Rows);
	expect(applyImmutable(before, ops)).toEqual(next);
	let reached = 0;
	let shift = 0;
	for (const op of ops) {
		expect(op[0]).toBe("p");
		expect(op[1]).toEqual([]);
		const [, , at, removed, inserted] = op as readonly ["p", [], number, number, Row[]];
		expect(at - shift).toBeGreaterThanOrEqual(reached);
		reached = at - shift + removed;
		shift += inserted.length - removed;
	}
	return { ops, next };
}

describe("the merge walk", () => {
	it("inserts, removes and keeps runs, each change one splice", () => {
		const before = rowsOf("bdf");
		expect(splicesOf(before, rowsOf("abdf")).ops).toEqual([["p", [], 0, 0, [row("a")]]]);
		expect(splicesOf(before, rowsOf("bf")).ops).toEqual([["p", [], 1, 1, []]]);
		expect(splicesOf(before, rowsOf("bdfg")).ops).toEqual([["p", [], 3, 0, [row("g")]]]);
		// Two changes apart: two splices, the second at its place after the first's rows.
		expect(splicesOf(before, rowsOf("abcdf")).ops).toEqual([
			["p", [], 0, 0, [row("a")]],
			["p", [], 2, 0, [row("c")]],
		]);
		// Neighbouring changes: one splice.
		expect(splicesOf(before, rowsOf("bce")).ops).toEqual([["p", [], 1, 2, [row("c"), row("e")]]]);
	});

	it("moves a row whose order fields changed: out at its old place, in at its new one", () => {
		const before = rowsOf("abcd");
		const moved = { ...row("b"), name: "z" };
		const { ops } = splicesOf(before, [row("a"), moved, row("c"), row("d")]);
		expect(ops).toEqual([
			["p", [], 1, 1, []],
			["p", [], 3, 0, [moved]],
		]);
	});

	it("changes a row of a key in its place as one row out and one in", () => {
		const before = [row("a"), { ...row("b"), hidden: false }, row("c")];
		const changed = { ...row("b"), name: "bb" };
		expect(splicesOf(before, [row("a"), changed, row("c")]).ops).toEqual([["p", [], 1, 1, [changed]]]);
	});

	it("puts equal rows back as before's objects and sends nothing for them", () => {
		const before = rowsOf("abc");
		const after = rowsOf("abc").map((each) => ({ ...each }));
		const { ops, next } = splicesOf(before, after);
		expect(ops).toEqual([]);
		expect(next.every((each, at) => each === before[at])).toBe(true);
	});

	it("goes from and to no rows", () => {
		expect(splicesOf([], rowsOf("ab")).ops).toEqual([["p", [], 0, 0, rowsOf("ab")]]);
		expect(splicesOf(rowsOf("ab"), []).ops).toEqual([["p", [], 0, 2, []]]);
		expect(splicesOf([], []).ops).toEqual([]);
	});

	it("keeps the order across hidden rows: a row hidden moves behind the shown ones", () => {
		const before = rowsOf("abc");
		const hidden = row("a", true);
		expect(splicesOf(before, [hidden, row("b"), row("c")]).ops).toEqual([
			["p", [], 0, 1, []],
			["p", [], 2, 0, [hidden]],
		]);
	});

	it("follows a random sequence of changes exactly", () => {
		let seed = 7;
		const random = () => {
			seed = (seed * 1103515245 + 12345) % 2147483648;
			return seed / 2147483648;
		};
		let current = rowsOf("acegikmoqsuwy");
		for (let round = 0; round < 200; round++) {
			const next = current
				.filter(() => random() > 0.2)
				.map((each) => (random() < 0.1 ? { ...each, name: `${each.name}${round}` } : each));
			for (let add = 0; add < 3; add++) next.push(row(String.fromCharCode(97 + Math.floor(random() * 26)) + round));
			current = splicesOf(current, next).next;
		}
	});
});
