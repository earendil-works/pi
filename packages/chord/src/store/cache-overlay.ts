// A commit group's pending changes to a cache (ERNDL-1354, design §10 "Cached tables"): the commits of one backend
// transaction change a cache step by step, and memory adopts them only after `COMMIT`, commit by commit (each commit's
// changes carry their rows before and after). Until then a later step of the group (its read-back's row before, its
// step check) reads the cache through this overlay; a rolled-back group's overlay is dropped and nothing of it is
// adopted. A view reads a cache through it.

import { invalid } from "../data/internal.ts";
import type { SqliteExecutor } from "../sqlite/index.ts";
import type { CacheChange, CachedIndex, CachedOrdered, CachedTable, TableCache } from "./cache.ts";
import type { CachedRow, CacheIndex, CacheValue, EntryKey, RowKey } from "./cache-index.ts";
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
	readonly #entries = new Map<CacheIndex | OrderedIndex, Map<EntryKey, Map<RowKey, Pending>>>();

	constructor(transaction: SqliteExecutor) {
		this.transaction = transaction;
	}

	/** The state of `key` after the group's steps so far; `undefined`: they did not change it. */
	row(key: RowKey): Pending | undefined {
		return this.#rows.get(key);
	}

	/** The group's changes to entry `entry` of `index`, by row key; `undefined`: none. */
	patches(index: CacheIndex | OrderedIndex, entry: EntryKey): ReadonlyMap<RowKey, Pending> | undefined {
		return this.#entries.get(index)?.get(entry);
	}

	/** The group's changes to rows, by row key (a view counts its size from them). */
	get rows(): ReadonlyMap<RowKey, Pending> {
		return this.#rows;
	}

	/** Records one step's `change`: the row's state, and its removal from before's entries and place in after's. */
	record(change: CacheChange, filings: readonly (CacheIndex | OrderedIndex)[]): void {
		const { key, before, after } = change;
		this.#rows.set(key, { row: after });
		for (const index of filings) {
			if (before !== undefined)
				for (const entry of index.entriesOf(before)) this.#patch(index, entry, key, undefined);
			if (after !== undefined) for (const entry of index.entriesOf(after)) this.#patch(index, entry, key, after);
		}
	}

	#patch(index: CacheIndex | OrderedIndex, entry: EntryKey, key: RowKey, row: CachedRow | undefined): void {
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
 * `read` gives. Its reads copy the entries the group changed; the rest are the adopted ones.
 */
export class CacheView implements CachedTable<CachedRow, object> {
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
		const index = this.#cache.indexNamed(name);
		return {
			get: (...values) => {
				this.#assertOpen();
				const entry = index.entryOf(values);
				const adopted = index.rowsAt(entry);
				const patches = entry === undefined ? undefined : this.#overlay?.patches(index, entry);
				if (patches === undefined) return adopted;
				const rows = new Map(adopted);
				for (const [key, { row }] of patches) {
					if (row === undefined) rows.delete(key);
					else rows.set(key, row);
				}
				return rows;
			},
		};
	}

	ordered(name: string): CachedOrdered<CachedRow, readonly CacheValue[]> {
		const ordered = this.#cache.orderedNamed(name);
		return {
			rows: (...values) => {
				this.#assertOpen();
				const entry = ordered.entryOf(values);
				const adopted = ordered.rowsAt(entry);
				const patches = entry === undefined ? undefined : this.#overlay?.patches(ordered, entry);
				if (patches === undefined) return adopted;
				const rows = adopted.filter((row) => !patches.has(this.#cache.keyOfRow(row)));
				for (const { row } of patches.values()) if (row !== undefined) rows.push(row);
				return rows.sort((a, b) => ordered.compare(a, b));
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

	#assertOpen(): void {
		if (!this.#scope.open)
			throw invalid("args", `${this.#cache.label}: read through a step check's read after the check`);
	}
}
