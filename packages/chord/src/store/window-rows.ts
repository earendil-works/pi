// A window's rows as the store keeps them (decision "A list is its query's rows through one end", ERNDL-1177; D61,
// D70): in the order of its query, by key, and by the value each row pairs with in another table. A commit that follows
// its written rows finds the rows they change by key and their places by a binary search, and changes them by splices:
// the work of a change is its own rows, plus one flat copy of the new row array (the run's own array, D70). A commit
// group's later steps read the window through the group's changes laid over the rows before it (`GroupRows`), so a
// rolled-back group is dropped whole and the adopted rows change only when a run is adopted.

import { compareScalar } from "./evaluate.ts";
import { identity, type ReadPlan, type StoredRead, type Use } from "./read-plan.ts";
import type { Scalar } from "./rows.ts";

/**
 * One change of a window's rows at `at` of the rows it was made on: the rows taken out there and the rows put in, with
 * the identities of their keys for a key of several columns (`ids`: made once, for the window's maps and whoever
 * decodes the rows; `undefined` for a key of one column, whose identity is the value itself).
 */
export type WindowSplice = {
	readonly at: number;
	readonly removed: readonly StoredRead[];
	readonly inserted: readonly StoredRead[];
	readonly ids: readonly unknown[] | undefined;
};

/**
 * The keys a change of a window's adopted rows put in, and those it took out (one put back among them: the commit index
 * unfiles only a key no view keeps, `ReadIndex.keysLeft`).
 */
export type KeyChange = { readonly entered: readonly unknown[]; readonly left: readonly unknown[] };

/** A window's rows as a step's follow reads them: in order, by key, and by what they pair with. */
export interface WindowView {
	/** The rows in the query's order. */
	readonly rows: readonly StoredRead[];
	/** The row of key `id` (`identity` of its key), if the window holds it. */
	row(id: unknown): StoredRead | undefined;
	/** The rows the window holds that pair with `value` (`identity` of `use.pairs`) through `use`. */
	paired(use: Use, value: unknown): Iterable<StoredRead>;
}

/** No rows: the shared empty list (no rows pair with a value, none are behind an end, a window not run yet). */
export const NO_ROWS: readonly StoredRead[] = [];

/** The rows that pair with one value: the row itself while there is one, a set of them from the second on. */
type Pairing = StoredRead | Set<StoredRead>;

/**
 * A window's adopted rows: its run's row array, its rows by key (the keys the commit index files the window by, as a
 * live view) and by the value they pair with per use of another table. Made whole from a run's rows; changed by key by
 * each adopted run of splices.
 */
export class WindowRows implements WindowView {
	readonly kind = "rows";
	readonly #plan: ReadPlan;
	#rows: readonly StoredRead[];
	/** By the identity of each row's key: the commit index files the window by these keys (a live view). */
	readonly byKey = new Map<unknown, StoredRead>();
	/** Per use that pairs with another table, its rows by the identity of their pair values; made by the first. */
	readonly #byPair: Map<Use, Map<unknown, Pairing>> | undefined;

	/** The window's `rows`, with the identities of their keys (`identities`) for a key of several columns. */
	constructor(plan: ReadPlan, rows: readonly StoredRead[], ids: readonly unknown[] | undefined) {
		this.#plan = plan;
		this.#rows = rows;
		this.#byPair = pairings(plan);
		const key = plan.query.table.key;
		for (let at = 0; at < rows.length; at++) {
			const row = rows[at]!;
			this.byKey.set(ids === undefined ? identity(key, row) : ids[at], row);
			if (this.#byPair !== undefined) for (const [use, byValue] of this.#byPair) pair(byValue, use, row);
		}
	}

	get rows(): readonly StoredRead[] {
		return this.#rows;
	}

	row(id: unknown): StoredRead | undefined {
		return this.byKey.get(id);
	}

	paired(use: Use, value: unknown): Iterable<StoredRead> {
		return rowsOf(this.#byPair?.get(use)?.get(value));
	}

	/**
	 * Takes `rows`, its rows changed by `splices` (a run of them adopted): its maps change by the splices' rows alone.
	 * The keys put in and taken out.
	 */
	apply(rows: readonly StoredRead[], splices: readonly WindowSplice[]): KeyChange {
		this.#rows = rows;
		const { byKey } = this;
		let left: unknown[] | undefined;
		const entered = changeBy(this.#plan, splices, this.#byPair, (id, row) => {
			if (row !== null) byKey.set(id, row);
			else {
				byKey.delete(id);
				left ??= [];
				left.push(id);
			}
		});
		return { entered, left: left ?? NO_KEYS };
	}
}

/**
 * A window as a commit group's later step reads it: the rows the group's steps left (`rows`), over the rows before
 * the group (`base`: the adopted ones, or a step's whole run). Each key a step changed is in `changed` with its row now
 * (`null`: it left), the commit index's view of the keys the group touched; the rows the steps put in are kept by what
 * they pair with. The base is never changed by it: a rolled-back group is dropped with it.
 */
export class GroupRows implements WindowView {
	readonly kind = "group";
	readonly base: WindowRows;
	readonly #plan: ReadPlan;
	#rows: readonly StoredRead[];
	/** Every key a step of the group changed, with its row now; `null`: it left. */
	readonly changed = new Map<unknown, StoredRead | null>();
	/** The rows the group's steps put in, by the identity of their pair values per use of another table. */
	readonly #byPair: Map<Use, Map<unknown, Pairing>> | undefined;

	constructor(plan: ReadPlan, base: WindowRows) {
		this.#plan = plan;
		this.base = base;
		this.#rows = base.rows;
		this.#byPair = pairings(plan);
	}

	get rows(): readonly StoredRead[] {
		return this.#rows;
	}

	row(id: unknown): StoredRead | undefined {
		const changed = this.changed.get(id);
		return changed === undefined ? this.base.row(id) : (changed ?? undefined);
	}

	/** The base's rows of `value` the group left alone, and the ones the group put in. */
	*paired(use: Use, value: unknown): Iterable<StoredRead> {
		const key = this.#plan.query.table.key;
		for (const row of this.base.paired(use, value)) if (!this.changed.has(identity(key, row))) yield row;
		yield* rowsOf(this.#byPair?.get(use)?.get(value));
	}

	/** Takes a step's run: `rows`, its rows changed by `splices`. The keys put in. */
	apply(rows: readonly StoredRead[], splices: readonly WindowSplice[]): readonly unknown[] {
		this.#rows = rows;
		const { changed } = this;
		return changeBy(this.#plan, splices, this.#byPair, (id, row) => changed.set(id, row));
	}
}

/**
 * The splices that take `leaving` out of `rows` and put `entering` (by the identity of its key) in, each at its place
 * in the order (a binary search per row): sorted by place, none touching another. `leaving` are rows of `rows`;
 * `entering` rows of none of its keys but those leaving.
 */
export function splicesOf(
	plan: ReadPlan,
	rows: readonly StoredRead[],
	leaving: Iterable<StoredRead>,
	entering: ReadonlyMap<unknown, StoredRead>,
): WindowSplice[] {
	// Order columns end with the key: a row's place is unique, and a leaving row is found where it stands.
	const out = [...leaving].map((row) => placeOf(plan, rows, row)).sort((a, b) => a - b);
	const ins = [...entering].sort(([, a], [, b]) => compareRows(plan, a, b));
	const at = ins.map(([, row]) => placeOf(plan, rows, row));
	const keyed = plan.query.table.key.length > 1;
	const splices: WindowSplice[] = [];
	let [o, i] = [0, 0];
	while (o < out.length || i < ins.length) {
		let cursor = i < ins.length && (o === out.length || at[i]! <= out[o]!) ? at[i]! : out[o]!;
		const ids: unknown[] | undefined = keyed ? [] : undefined;
		const splice = { at: cursor, removed: [] as StoredRead[], inserted: [] as StoredRead[], ids };
		// Rows put in before the row at `cursor`, then that row taken out, as long as they follow one another.
		for (;;) {
			if (i < ins.length && at[i] === cursor) {
				const [id, row] = ins[i++]!;
				splice.inserted.push(row);
				ids?.push(id);
			} else if (o < out.length && out[o] === cursor) {
				splice.removed.push(rows[cursor]!);
				o++;
				cursor++;
			} else break;
		}
		splices.push(splice);
	}
	return splices;
}

/** The identities of the keys of `rows` for a key of several columns, made once per row; `undefined` for one column. */
export function identities(plan: ReadPlan, rows: readonly StoredRead[]): unknown[] | undefined {
	const key = plan.query.table.key;
	return key.length === 1 ? undefined : rows.map((row) => identity(key, row));
}

/**
 * `base` changed by `splices` (made on it, in its order), with `inserted(index)` put in for the splice at `index`: one
 * new array, its unchanged runs copied in one pass (D70: the one walk of a change's rows).
 */
export function spliced<T>(
	base: readonly T[],
	splices: readonly { readonly at: number; readonly removed: { readonly length: number } }[],
	inserted: (index: number) => readonly T[],
): T[] {
	let length = base.length;
	for (let at = 0; at < splices.length; at++) length += inserted(at).length - splices[at]!.removed.length;
	const result = new Array<T>(length);
	let [from, to] = [0, 0];
	for (let index = 0; index < splices.length; index++) {
		const splice = splices[index]!;
		while (from < splice.at) result[to++] = base[from++]!;
		for (const row of inserted(index)) result[to++] = row;
		from += splice.removed.length;
	}
	while (from < base.length) result[to++] = base[from++]!;
	return result;
}

/** How `a` and `b` compare in the plan's order: negative when `a` comes first. */
function compareRows(plan: ReadPlan, a: StoredRead, b: StoredRead): number {
	const { columns, direction } = plan.order;
	for (const name of columns) {
		// Order columns are non-`opt` `str` or `int` ones (checked when the query was built).
		const order = compareScalar(a[name] as Scalar, b[name] as Scalar);
		if (order !== 0) return direction === "asc" ? order : -order;
	}
	return 0;
}

/** Where `row` stands in `rows`, or would: the number of rows before it in the plan's order. */
function placeOf(plan: ReadPlan, rows: readonly StoredRead[], row: StoredRead): number {
	let [low, high] = [0, rows.length];
	while (low < high) {
		const middle = (low + high) >>> 1;
		if (compareRows(plan, rows[middle]!, row) < 0) low = middle + 1;
		else high = middle;
	}
	return low;
}

/**
 * Applies `splices` by key: `take(id, null)` for each row taken out, then `take(id, row)` for each row put in (a key
 * taken out and put back is the new row's), and the pair maps changed to match. The keys put in.
 */
function changeBy(
	plan: ReadPlan,
	splices: readonly WindowSplice[],
	byPair: Map<Use, Map<unknown, Pairing>> | undefined,
	take: (id: unknown, row: StoredRead | null) => void,
): unknown[] {
	const key = plan.query.table.key;
	const entered: unknown[] = [];
	for (const { removed } of splices) {
		for (const row of removed) {
			const id = identity(key, row);
			take(id, null);
			if (byPair !== undefined) for (const [use, byValue] of byPair) unpair(byValue, use, row);
		}
	}
	for (const { inserted, ids } of splices) {
		for (let at = 0; at < inserted.length; at++) {
			const row = inserted[at]!;
			const id = ids === undefined ? identity(key, row) : ids[at];
			take(id, row);
			entered.push(id);
			if (byPair !== undefined) for (const [use, byValue] of byPair) pair(byValue, use, row);
		}
	}
	return entered;
}

/** No keys: the shared empty list. */
const NO_KEYS: readonly unknown[] = [];

/** An empty map per use of `plan` that pairs with another table; `undefined` when none does (most windows). */
function pairings(plan: ReadPlan): Map<Use, Map<unknown, Pairing>> | undefined {
	let byPair: Map<Use, Map<unknown, Pairing>> | undefined;
	for (const use of plan.uses) {
		if (use.role === "own" || use.pairs === undefined) continue;
		byPair ??= new Map();
		byPair.set(use, new Map());
	}
	return byPair;
}

/** Files `row` under its pair value of `use`. */
function pair(byValue: Map<unknown, Pairing>, use: Use, row: StoredRead): void {
	// Only uses with pair columns are kept (`pairings`).
	const value = identity(use.pairs!, row);
	const pairing = byValue.get(value);
	if (pairing === undefined) byValue.set(value, row);
	else if (pairing instanceof Set) pairing.add(row);
	else if (pairing !== row) byValue.set(value, new Set([pairing, row]));
}

/** Takes `row` from under its pair value of `use`. */
function unpair(byValue: Map<unknown, Pairing>, use: Use, row: StoredRead): void {
	const value = identity(use.pairs!, row);
	const pairing = byValue.get(value);
	if (pairing instanceof Set) {
		pairing.delete(row);
		if (pairing.size === 0) byValue.delete(value);
	} else if (pairing === row) byValue.delete(value);
}

/** The rows of a pairing. */
function rowsOf(pairing: Pairing | undefined): Iterable<StoredRead> {
	if (pairing === undefined) return NO_ROWS;
	return pairing instanceof Set ? pairing : [pairing];
}
