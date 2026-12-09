// A window's rows (`window-rows.ts`; D61, D70): the splices that take rows out and put rows in at their places, the
// one copy that applies them, the adopted rows changed by key, and a commit group's changes laid over the rows before
// the group without changing them.

import { afterEach, describe, expect, it } from "vitest";
import { BACKGROUND_CONTEXT as context } from "../../src/context/index.ts";
import { int } from "../../src/contracts/index.ts";
import { defineColumns } from "../../src/store/column-set.ts";
import { exists } from "../../src/store/expression.ts";
import { query } from "../../src/store/query.ts";
import { ReadPlan, type StoredRead } from "../../src/store/read-plan.ts";
import type { ChordStore } from "../../src/store/store.ts";
import { defineTable } from "../../src/store/table.ts";
import { GroupRows, spliced, splicesOf, WindowRows, type WindowSplice } from "../../src/store/window-rows.ts";
import { memoryStore, tableIn } from "../support.ts";

const Rows = defineTable("rows", {
	version: 1,
	columns: { id: int(), touched: int() },
	key: ["id"],
});
const Gates = defineColumns("gates.columns", { columns: { row: int() }, key: ["row"] });
const GateRows = defineTable("gates", { version: 1, columns: { ...Gates.columns }, key: ["row"], exposes: Gates });

let store: ChordStore | undefined;
afterEach(async () => {
	await store?.close(context);
	store = undefined;
});

/** A plan of the rows newest first; `gated`: only rows with a gate (`exists`). */
async function plan(gated = false): Promise<ReadPlan> {
	store = await memoryStore();
	const tables = new Map();
	for (const definition of [Rows, GateRows]) tables.set(definition, (await tableIn(store, definition)).sql.table);
	store.reads.bind(Gates.name, { table: tables.get(GateRows), definition: GateRows }, tables);
	const q = gated
		? query(Rows)
				.where((r) => exists(Gates, { row: r.id }))
				.orderBy((r) => r.touched, "desc")
		: query(Rows).orderBy((r) => r.touched, "desc");
	return new ReadPlan(q, tables.get(Rows), {}, "rows", store.reads);
}

/** Rows of `ids`, touched at their id. */
const rowsOf = (...ids: number[]): StoredRead[] => ids.map((id) => ({ id, touched: id }));
const idsOf = (rows: readonly StoredRead[]) => rows.map((row) => row.id);
/** `rows` by the identity of their key (one column: the id itself). */
const byId = (rows: readonly StoredRead[]) => new Map(rows.map((row) => [row.id, row]));
const apply = (rows: readonly StoredRead[], splices: readonly WindowSplice[]) =>
	spliced(rows, splices, (at) => splices[at]!.inserted);

describe("splices", () => {
	it("put a row in front, between and behind, each at its place", async () => {
		const p = await plan();
		const rows = rowsOf(9, 7, 5);
		const splices = splicesOf(p, rows, [], byId(rowsOf(10, 6, 1)));
		expect(splices.map(({ at, removed, inserted }) => [at, removed.length, idsOf(inserted)])).toEqual([
			[0, 0, [10]],
			[2, 0, [6]],
			[3, 0, [1]],
		]);
		expect(idsOf(apply(rows, splices))).toEqual([10, 9, 7, 6, 5, 1]);
	});

	it("take rows out where they stand; rows next to each other are one splice", async () => {
		const p = await plan();
		const rows = rowsOf(9, 7, 5, 3, 1);
		const splices = splicesOf(p, rows, [rows[1]!, rows[2]!, rows[4]!], new Map());
		expect(splices.map(({ at, removed }) => [at, idsOf(removed)])).toEqual([
			[1, [7, 5]],
			[4, [1]],
		]);
		expect(idsOf(apply(rows, splices))).toEqual([9, 3]);
	});

	it("a row replaced where it stands is one splice of one row out and one in; a moved row two", async () => {
		const p = await plan();
		const rows = rowsOf(9, 7, 5);
		const edited = { id: 7, touched: 7, title: "new" };
		const inPlace = splicesOf(p, rows, [rows[1]!], byId([edited]));
		expect(inPlace).toEqual([{ at: 1, removed: [rows[1]], inserted: [edited], ids: undefined }]);
		const moved = { id: 5, touched: 10 };
		const move = splicesOf(p, rows, [rows[2]!], byId([moved]));
		expect(move.map(({ at, removed, inserted }) => [at, idsOf(removed), idsOf(inserted)])).toEqual([
			[0, [], [5]],
			[2, [5], []],
		]);
		expect(apply(rows, move).map((row) => row.touched)).toEqual([10, 9, 7]);
	});

	it("rows put in on both sides of a row taken out join its splice, in order", async () => {
		const p = await plan();
		const rows = rowsOf(9, 7, 5);
		const splices = splicesOf(p, rows, [rows[1]!], byId(rowsOf(8, 6)));
		expect(splices.map(({ at, removed, inserted }) => [at, idsOf(removed), idsOf(inserted)])).toEqual([
			[1, [7], [8, 6]],
		]);
		expect(idsOf(apply(rows, splices))).toEqual([9, 8, 6, 5]);
	});

	it("are applied to any array kept beside the rows, with its own rows put in", async () => {
		const p = await plan();
		const rows = rowsOf(9, 7, 5);
		const splices = splicesOf(p, rows, [rows[0]!], byId(rowsOf(6)));
		const labels = spliced(["nine", "seven", "five"], splices, (at) => splices[at]!.inserted.map(() => "six"));
		expect(labels).toEqual(["seven", "six", "five"]);
	});
});

describe("adopted rows", () => {
	it("change by key with a run of splices, and say which keys were put in and taken out, one put back among them", async () => {
		const p = await plan();
		const before = rowsOf(9, 7, 5);
		const held = new WindowRows(p, before, undefined);
		const replaced = { id: 7, touched: 7, title: "new" };
		const splices = splicesOf(p, before, [before[1]!, before[2]!], byId([replaced, ...rowsOf(10)]));
		const after = apply(before, splices);
		// 7 was taken out and put back: the commit index keeps it, since the adopted rows still have it.
		expect(held.apply(after, splices)).toEqual({ entered: [10, 7], left: [7, 5] });
		expect(held.rows).toBe(after);
		expect([held.row(7), held.row(5), held.row(10)?.id]).toEqual([replaced, undefined, 10]);
		expect([...held.byKey.keys()].sort()).toEqual([10, 7, 9]);
	});

	it("keep their rows by what they pair with in another table, changed with them", async () => {
		const p = await plan(true);
		const gate = p.uses.find((use) => use.role === "exists")!;
		const before = rowsOf(9, 7);
		const held = new WindowRows(p, before, undefined);
		expect([...held.paired(gate, 7)]).toEqual([before[1]]);
		held.apply([before[0]!], splicesOf(p, before, [before[1]!], new Map()));
		expect([...held.paired(gate, 7)]).toEqual([]);
	});
});

describe("a commit group's rows", () => {
	it("are the group's changes over the rows before it, which stay as they were", async () => {
		const p = await plan(true);
		const gate = p.uses.find((use) => use.role === "exists")!;
		const before = rowsOf(9, 7, 5);
		const base = new WindowRows(p, before, undefined);
		const group = new GroupRows(p, base);
		const first = splicesOf(p, before, [before[1]!], byId(rowsOf(10)));
		const firstRows = apply(before, first);
		expect(group.apply(firstRows, first)).toEqual([10]);
		const second = splicesOf(p, group.rows, [group.row(10)!], byId([{ id: 7, touched: 8 }]));
		group.apply(apply(group.rows, second), second);
		expect(idsOf(group.rows)).toEqual([9, 7, 5]);
		expect([group.row(10), group.row(7)?.touched, group.row(9)]).toEqual([undefined, 8, before[0]]);
		expect([[...group.paired(gate, 7)].map((row) => row.touched), [...group.paired(gate, 10)]]).toEqual([[8], []]);
		// The group's view of the keys it touched; the base keeps its rows.
		expect([...group.changed.keys()].sort()).toEqual([10, 7]);
		expect([idsOf(base.rows), base.row(7), base.row(10)]).toEqual([[9, 7, 5], before[1], undefined]);
	});
});
