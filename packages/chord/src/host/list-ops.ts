// The ops of a list's splices (D61, ERNDL-1177; shared with lists over an ordered source, ERNDL-1317): within a
// splice, the rows of a key it takes out and puts back that keep their order relative to each other stay where they
// stand and send their own diff at `["rows", i]`; the other rows taken out and put in are splices of `["rows"]`. No
// whole-value diff.

import { diffRevisions, type Op, opAt } from "../delta/index.ts";
import type { JsonValue } from "../json.ts";

/**
 * One splice of a list's rows: at `at` of the rows before, `removed.length` taken out and `inserted.length` put in (its
 * rows are its keys' business: `SpliceKeys`).
 */
export type ListSplice = {
	readonly at: number;
	readonly removed: { readonly length: number };
	readonly inserted: { readonly length: number };
};

/**
 * How the rows of a splice of `S` are told apart: each row's identity (its key, a `Map` key: made once per row), by its
 * place in the splice; and whether the splice's first row taken out and first put in have one key (compared without
 * making identities: an edit in place, the common splice).
 */
export interface SpliceKeys<S> {
	removed(splice: S, at: number): unknown;
	inserted(splice: S, at: number): unknown;
	sameKey(splice: S): boolean;
}

/**
 * Appends the ops of one splice of a list's rows at `index` of its value to `ops` (`before`: the value's rows, `put`:
 * the rows the splice puts in, as the value holds them: an array of the caller's, which an op may take). The rows that
 * stay where they stand (`staying`) send their own diff at `["rows", i]`, none when one is the same row; the other rows
 * taken out and put in (rows gone, new rows, rows that moved past the ones that stay) are splices, the ones next to
 * each other in one op.
 */
export function spliceOps<S extends ListSplice>(
	splice: S,
	keys: SpliceKeys<S>,
	before: readonly JsonValue[],
	put: JsonValue[],
	index: number,
	ops: Op[],
): void {
	const removed = splice.removed.length;
	if (removed === 0 || put.length === 0) {
		// Only rows gone or only new rows (most splices): nothing stays.
		ops.push(["p", ["rows"], index, removed, put]);
		return;
	}
	if (removed === 1 && put.length === 1) {
		// One row out and one in where it stood (an edit in place, most often): it stays when it is of the same key.
		if (keys.sameKey(splice)) stayOps(before[splice.at]!, put[0]!, index, ops);
		else ops.push(["p", ["rows"], index, 1, put]);
		return;
	}
	const stays = staying(splice, keys);
	let pending: { at: number; removed: number; rows: JsonValue[] } | undefined;
	const flush = () => {
		if (pending !== undefined) ops.push(["p", ["rows"], pending.at, pending.removed, pending.rows]);
		pending = undefined;
	};
	let o = 0;
	let i = 0;
	let at = index;
	while (o < removed || i < put.length) {
		if (o < removed && stays[o] === GOES) {
			pending ??= { at, removed: 0, rows: [] };
			pending.removed++;
			o++;
		} else if (o === removed || stays[o] !== i) {
			// Put in before the next row that stays: rows that stay keep their order, so this one does not stay.
			pending ??= { at, removed: 0, rows: [] };
			pending.rows.push(put[i]!);
			i++;
			at++;
		} else {
			flush();
			stayOps(before[splice.at + o]!, put[i]!, at, ops);
			o++;
			i++;
			at++;
		}
	}
	flush();
}

/** The ops of a row that stays at `at`: its own diff, nothing when it is the same row. */
function stayOps(was: JsonValue, now: JsonValue, at: number, ops: Op[]): void {
	if (was !== now) for (const op of diffRevisions(was, now)) ops.push(opAt(["rows", at], op));
}

/** A row taken out that does not stay (`staying`). */
const GOES = -1;

/**
 * Which rows a splice takes out stay where they stand: for each, the index of the row of its key the splice puts in, or
 * `GOES`. The most rows that keep their order relative to each other stay: the longest run of rows put in whose places
 * before rise (patience sorting, O(k log k) for the splice's k rows); a row that moved past them goes and comes back.
 */
function staying<S extends ListSplice>(splice: S, keys: SpliceKeys<S>): Int32Array {
	const { removed, inserted } = splice;
	const stays = new Int32Array(removed.length).fill(GOES);
	const outAt = new Map<unknown, number>();
	for (let o = 0; o < removed.length; o++) outAt.set(keys.removed(splice, o), o);
	// Per row put in: its key's place before (or `GOES`), and the row before it in the best run it ends.
	const from = new Int32Array(inserted.length).fill(GOES);
	const previous = new Int32Array(inserted.length).fill(GOES);
	// `ends[n]`: the row put in that ends the best run of n + 1 rows found so far (the one whose place is lowest).
	const ends: number[] = [];
	for (let i = 0; i < inserted.length; i++) {
		const place = outAt.get(keys.inserted(splice, i));
		if (place === undefined) continue;
		from[i] = place;
		let low = 0;
		let high = ends.length;
		while (low < high) {
			const middle = (low + high) >> 1;
			if (from[ends[middle]!]! < place) low = middle + 1;
			else high = middle;
		}
		if (low > 0) previous[i] = ends[low - 1]!;
		ends[low] = i;
	}
	for (let i = ends.length === 0 ? GOES : ends[ends.length - 1]!; i !== GOES; i = previous[i]!) stays[from[i]!] = i;
	return stays;
}
