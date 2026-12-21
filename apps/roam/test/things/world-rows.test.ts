// A computed list's source (`world-rows.ts`): a patch re-rows only its keys through the row function the last whole
// computation left, keeps the row index of the other keys as it is, and tells ascending splices that turn the rows
// before into the rows after, one by one by binary search for a few keys and in one pass for many (k * log2(n) against
// n comparisons); a row patched to an equal one tells nothing.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type FollowObserver, type ThingListRow } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { ThingRowOrder } from "../../src/things/lists.ts";
import { type RowKey, RowsSource } from "../../src/things/world-rows.ts";
import { seeded } from "./seeded.ts";

/** A thing row named `name`, of id `id`. */
const row = (id: string, name: string): ThingListRow => ({
	thing: ids.thing(id),
	kind: ids.kind("test.board"),
	implements: ids.kind(""),
	name,
	view: null,
	from: null,
	level: 0,
	hidden: false,
	available: true,
	letIn: true,
	fixed: false,
	kept: null,
	blocked: null,
	shares: false,
	ticks: ["read"],
	places: true,
});

/** One splice op as a source tells it. */
type Splice = readonly ["p", readonly [], number, number, readonly ThingListRow[]];

/**
 * A source over `rows`, its whole computation counted, its rows by key `now` (the patches' row function), its keys
 * indexed and its comparisons counted, and the ops of each call it told.
 */
function source(rows: readonly ThingListRow[], now: Map<RowKey, ThingListRow | undefined>) {
	const counts = { indexed: 0, rowOf: 0, compared: 0 };
	const told: Splice[][] = [];
	const observer: FollowObserver<unknown> = {
		advance: (call) => void (call.kind === "value" && told.push(call.ops as unknown as Splice[])),
		end: () => {},
	};
	const order = {
		...ThingRowOrder,
		compare: (a: ThingListRow, b: ThingListRow) => {
			counts.compared++;
			return ThingRowOrder.compare(a, b);
		},
	};
	const rowsSource = new RowsSource(
		{
			workspace: ids.workspace("w"),
			asker: { kind: "server" },
			order,
			compute: () => ({
				rows: [...rows],
				rowOf: (key) => {
					counts.rowOf++;
					return now.has(key) ? now.get(key) : rows.find(({ thing }) => thing === key);
				},
			}),
			keyed: {
				kind: "things",
				keyOf: ({ thing }) => {
					counts.indexed++;
					return thing;
				},
			},
		},
		observer,
	);
	rowsSource.start();
	return { rowsSource, counts, told };
}

/** `rows` with `ops` applied one after another, each checked to be at or after what the one before put in. */
function replayed(rows: readonly ThingListRow[], ops: readonly Splice[]): ThingListRow[] {
	const after = [...rows];
	let end = 0;
	for (const [, , at, removed, put] of ops) {
		assert.ok(at >= end, `a splice at ${at} before the end ${end} of the one before`);
		after.splice(at, removed, ...put);
		end = at + put.length;
	}
	return after;
}

/** `rows` with each of `now`'s keys re-rowed (`undefined`: gone), sorted as the list is. */
function expected(rows: readonly ThingListRow[], now: Map<RowKey, ThingListRow | undefined>): ThingListRow[] {
	const kept = rows.filter(({ thing }) => !now.has(thing));
	for (const row of now.values()) if (row !== undefined) kept.push(row);
	return kept.sort((a, b) => ThingRowOrder.compare(a, b));
}

const idList = (n: number) => Array.from({ length: n }, (_, i) => String(i).padStart(4, "0"));

describe("a patch of a computed list", () => {
	// Astra, round 6, item 9: a one-row patch cleared and rebuilt the whole key index (24 / 96 keys indexed).
	it("re-rows its key once and indexes only that key, the rest of the index kept", () => {
		for (const n of [24, 96]) {
			const rows = idList(n).map((id) => row(id, `b${id}`));
			const now = new Map([[rows[5]!.thing, row(rows[5]!.thing, "aaa")]]);
			const { rowsSource, counts, told } = source(rows, now);
			counts.indexed = 0;
			rowsSource.patch(new Set(now.keys()), context);
			assert.deepEqual([counts.rowOf, counts.indexed], [1, 2]);
			assert.deepEqual(rowsSource.rows, expected(rows, now));
			assert.deepEqual(replayed(rows, told[0]!), rowsSource.rows);
		}
	});

	it("tells nothing for a row patched to an equal one, and keeps its object", () => {
		const rows = idList(8).map((id) => row(id, `b${id}`));
		const { rowsSource, told } = source(rows, new Map([[rows[3]!.thing, row(rows[3]!.thing, rows[3]!.name)]]));
		rowsSource.patch(new Set([rows[3]!.thing]), context);
		assert.deepEqual(told, []);
		assert.equal(rowsSource.rows[3], rows[3]);
	});

	it("places a few keys by binary search and many in one pass: k * log2(n) against n comparisons", () => {
		const n = 1024;
		const rows = idList(n).map((id) => row(id, `b${id}`));
		const one = new Map([[rows[700]!.thing, row(rows[700]!.thing, "a")]]);
		const few = source(rows, one);
		few.counts.compared = 0;
		few.rowsSource.patch(new Set(one.keys()), context);
		// Two binary searches of a 1,024-row list: about 2 * 10.
		assert.ok(few.counts.compared <= 2 * 11, `${few.counts.compared}`);
		const many = new Map(rows.filter((_, i) => i % 4 === 0).map(({ thing }) => [thing, row(thing, `z${thing}`)]));
		const pass = source(rows, many);
		pass.counts.compared = 0;
		pass.rowsSource.patch(new Set(many.keys()), context);
		// 256 keys: the pass (a comparison a held row, the new rows sorted), not 512 binary searches (about 5,100).
		assert.ok(pass.counts.compared <= n + 256 * 10, `${pass.counts.compared}`);
		assert.deepEqual(pass.rowsSource.rows, expected(rows, many));
		assert.deepEqual(replayed(rows, pass.told[0]!), pass.rowsSource.rows);
	});

	// Astra, round 7, item 8: the generator before (a linear congruential one, multiplied past the exact integers, its
	// low bits taken) left 190 of 200 lists one row long and 195 rounds with nothing to place.
	it("ends with the rows a whole computation sorts, by ascending splices, after random patches of either way", () => {
		const random = seeded(7);
		const below = (n: number) => Math.floor(random() * n);
		// What the rounds exercised: each way of placing, and patches mixing rows gone, new and moved.
		const seen = { oneByOne: 0, pass: 0, mixed: 0 };
		for (let round = 0; round < 2_000; round++) {
			const n = 1 + below(64);
			const rows = idList(n)
				.map((id) => row(id, `n${below(16)}`))
				.sort((a, b) => ThingRowOrder.compare(a, b));
			const now = new Map<RowKey, ThingListRow | undefined>();
			for (let k = below(n + 4); k > 0; k--) {
				const id = ids.thing(String(below(n + 8)).padStart(4, "0"));
				now.set(id, below(4) === 0 ? undefined : row(id, `n${below(16)}`));
			}
			const { rowsSource, told } = source(rows, now);
			rowsSource.patch(new Set(now.keys()), context);
			assert.deepEqual(rowsSource.rows, expected(rows, now));
			assert.deepEqual(told.length === 0 ? rows : replayed(rows, told[0]!), rowsSource.rows);
			const { k, gone, added, moved } = changesOf(rows, now);
			if (k === 0) continue;
			if (k * Math.log2(n + 1) > n) seen.pass++;
			else seen.oneByOne++;
			if (gone > 0 && added > 0 && moved > 0) seen.mixed++;
		}
		assert.ok(seen.oneByOne >= 200 && seen.pass >= 200 && seen.mixed >= 200, JSON.stringify(seen));
	});
});

/** What patching `rows` with `now` changes: the rows taken out and put in (`k`), and how many are gone, new, moved. */
function changesOf(rows: readonly ThingListRow[], now: ReadonlyMap<string, ThingListRow | undefined>) {
	const before = new Map(rows.map((each) => [each.thing, each]));
	let [k, gone, added, moved] = [0, 0, 0, 0];
	for (const [key, after] of now) {
		const was = before.get(ids.thing(key));
		if (was === undefined && after === undefined) continue;
		if (was !== undefined && after !== undefined && was.name === after.name) continue;
		k += (was === undefined ? 0 : 1) + (after === undefined ? 0 : 1);
		if (after === undefined) gone++;
		else if (was === undefined) added++;
		else moved++;
	}
	return { k, gone, added, moved };
}
