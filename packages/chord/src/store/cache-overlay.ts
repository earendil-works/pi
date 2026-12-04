// A commit group's pending changes to a cache (ERNDL-1354, design §10 "Cached tables"): the commits of one backend
// transaction change a cache step by step, and memory adopts them only after `COMMIT`, commit by commit (each commit's
// changes carry their rows before and after). Until then a later step of the group (its read-back's row before, its
// step check) reads the cache through this overlay; a rolled-back group's overlay is dropped and nothing of it is
// adopted. A view reads a cache through it.

import type { CacheValue } from "../contracts/index.ts";
import { invalid } from "../data/internal.ts";
import type { SqliteExecutor } from "../sqlite/index.ts";
import type { CacheChange, CachedIndex, CachedOrdered, CachedRead, TableCache } from "./cache.ts";
import type { CachedRow, CacheIndex, Route, RowKey } from "./cache-index.ts";
import type { OrderedIndex } from "./cache-ordered.ts";

/** Where a step check's reads are valid: open while its check runs. */
export type CheckScope = { open: boolean };

/** A row key's state in an overlay: its row after the group's steps so far (`undefined`: absent). */
type Pending = { readonly row: CachedRow | undefined };

/**
 * The pending changes of one commit group to one cache: each row key's state after the group's steps so far, and the
 * same per index entry (the rows put in or taken out of it). It lives from the group's first change to the adoption of
 * its first commit (every step ran before `COMMIT`), or until the group rolls back.
 */
export class Overlay {
	/** The group's backend transaction: a step of another one finds this overlay stale. */
	readonly transaction: SqliteExecutor;
	readonly #rows = new Map<RowKey, Pending>();
	readonly #entries = new Map<CacheIndex | OrderedIndex, Map<Route, Map<RowKey, Pending>>>();

	constructor(transaction: SqliteExecutor) {
		this.transaction = transaction;
	}

	/** The state of `key` after the group's steps so far; `undefined`: they did not change it. */
	row(key: RowKey): Pending | undefined {
		return this.#rows.get(key);
	}

	/** The group's changes to entry `entry` of `index`, by row key; `undefined`: none. */
	patches(index: CacheIndex | OrderedIndex, entry: Route): ReadonlyMap<RowKey, Pending> | undefined {
		return this.#entries.get(index)?.get(entry);
	}

	/** The group's changes to rows, by row key (a view counts its size and walks its rows from them). */
	get rows(): ReadonlyMap<RowKey, Pending> {
		return this.#rows;
	}

	/** Records one step's `change`: the row's state, and its removal from before's entries and place in after's. */
	record(change: CacheChange, filings: readonly (CacheIndex | OrderedIndex)[]): void {
		const { key, before, after } = change;
		this.#rows.set(key, { row: after });
		for (const index of filings) {
			if (before !== undefined)
				for (const route of index.routesOf(before)) this.#patch(index, route, key, undefined);
			if (after !== undefined) for (const route of index.routesOf(after)) this.#patch(index, route, key, after);
		}
	}

	#patch(index: CacheIndex | OrderedIndex, entry: Route, key: RowKey, row: CachedRow | undefined): void {
		let entries = this.#entries.get(index);
		if (entries === undefined) {
			entries = new Map();
			this.#entries.set(index, entries);
		}
		let patches = entries.get(entry);
		if (patches === undefined) {
			patches = new Map();
			entries.set(entry, patches);
		}
		patches.set(key, { row });
	}
}

/**
 * A cache read through a group's overlay (or as adopted, without one), while `scope` is open: what a step check's
 * `read` gives. An entry the group changed reads as the adopted one with the group's rows laid over it (an index's
 * without a copy, an ordered one's copied and its changed rows placed by binary search); the rest are the adopted ones.
 */
export class CacheView implements CachedRead<CachedRow, object> {
	readonly #cache: TableCache;
	readonly #overlay: Overlay | undefined;
	readonly #scope: CheckScope;

	constructor(cache: TableCache, overlay: Overlay | undefined, scope: CheckScope) {
		this.#cache = cache;
		this.#overlay = overlay;
		this.#scope = scope;
	}

	get(key: object): CachedRow | undefined {
		this.#assertOpen();
		const rowKey = this.#cache.keyOfKey(key);
		if (rowKey === undefined) return undefined;
		const pending = this.#overlay?.row(rowKey);
		return pending === undefined ? this.#cache.adopted(rowKey) : pending.row;
	}

	index(name: string): CachedIndex<CachedRow, readonly CacheValue[]> {
		const index = this.#cache.index(name);
		return {
			get: (...values) => {
				this.#assertOpen();
				const adopted = index.rowsOf(values);
				const route = index.routeOf(values);
				const patches = route === undefined ? undefined : this.#overlay?.patches(index, route);
				return patches === undefined ? adopted : new PatchedRows(adopted, patches);
			},
		};
	}

	ordered(name: string): CachedOrdered<CachedRow, readonly CacheValue[]> {
		const ordered = this.#cache.ordered(name);
		return {
			rows: (...values) => {
				this.#assertOpen();
				const route = ordered.routeOf(values);
				const patches = route === undefined ? undefined : this.#overlay?.patches(ordered, route);
				if (patches === undefined) return ordered.rowsOf(values);
				return ordered.patched(values, patches, (key) => this.#cache.adopted(key));
			},
		};
	}

	get size(): number {
		this.#assertOpen();
		let size = this.#cache.adoptedSize;
		for (const [key, { row }] of this.#overlay?.rows ?? []) {
			const adopted = this.#cache.hasAdopted(key);
			if (row !== undefined && !adopted) size++;
			else if (row === undefined && adopted) size--;
		}
		return size;
	}

	/**
	 * Every row as the group's steps so far leave it: without an overlay the adopted rows' own iterator; with one, a
	 * generator over every adopted key and every key the overlay holds (one it deleted too), yielding the adopted rows it
	 * holds no change of, then its present rows: O(adopted keys + overlay keys), one iterator result for each of those
	 * keys and each row yielded.
	 */
	rows(): IterableIterator<CachedRow> {
		this.#assertOpen();
		const overlay = this.#overlay;
		return overlay === undefined ? this.#cache.adoptedRows() : this.#patched(overlay);
	}

	/** The adopted rows `overlay` did not change, by key (no entry pair per row), then the present rows it holds. */
	*#patched(overlay: Overlay): IterableIterator<CachedRow> {
		const cache = this.#cache;
		const pending = overlay.rows;
		for (const key of cache.adoptedKeys()) if (!pending.has(key)) yield cache.adopted(key)!;
		for (const { row } of pending.values()) if (row !== undefined) yield row;
	}

	#assertOpen(): void {
		if (!this.#scope.open)
			throw invalid("args", `${this.#cache.label}: read through a step check's read after the check`);
	}
}

/**
 * An index entry as a group's changes leave it: the adopted rows with `patches` laid over them (a row by row key,
 * `undefined` for one gone), read without copying the entry; its size counted once.
 */
class PatchedRows implements ReadonlyMap<RowKey, CachedRow> {
	readonly #adopted: ReadonlyMap<RowKey, CachedRow>;
	readonly #patches: ReadonlyMap<RowKey, { readonly row: CachedRow | undefined }>;
	readonly size: number;

	constructor(
		adopted: ReadonlyMap<RowKey, CachedRow>,
		patches: ReadonlyMap<RowKey, { readonly row: CachedRow | undefined }>,
	) {
		this.#adopted = adopted;
		this.#patches = patches;
		let size = adopted.size;
		for (const [key, { row }] of patches) {
			const held = adopted.has(key);
			if (row !== undefined && !held) size++;
			else if (row === undefined && held) size--;
		}
		this.size = size;
	}

	get(key: RowKey): CachedRow | undefined {
		const patch = this.#patches.get(key);
		return patch === undefined ? this.#adopted.get(key) : patch.row;
	}

	has(key: RowKey): boolean {
		return this.get(key) !== undefined;
	}

	*entries(): MapIterator<[RowKey, CachedRow]> {
		for (const entry of this.#adopted) if (!this.#patches.has(entry[0])) yield entry;
		for (const [key, { row }] of this.#patches) if (row !== undefined) yield [key, row];
	}

	*keys(): MapIterator<RowKey> {
		for (const [key] of this.entries()) yield key;
	}

	*values(): MapIterator<CachedRow> {
		for (const [, row] of this.entries()) yield row;
	}

	[Symbol.iterator](): MapIterator<[RowKey, CachedRow]> {
		return this.entries();
	}

	forEach(
		callback: (row: CachedRow, key: RowKey, map: ReadonlyMap<RowKey, CachedRow>) => void,
		thisArg?: unknown,
	): void {
		for (const [key, row] of this.entries()) callback.call(thisArg, row, key, this);
	}
}
