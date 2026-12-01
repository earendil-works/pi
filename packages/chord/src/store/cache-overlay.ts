// A commit group's pending changes to a cache (ERNDL-1354, design §10 "Cached tables"): the commits of one backend
// transaction change a cache step by step, and memory adopts them only after `COMMIT`, commit by commit. Until then a
// later step of the group (its read-back's row before, its step check) reads the cache through this overlay; a
// rolled-back group's overlay is dropped and nothing of it is adopted. A view reads a cache through it.

import { invalid } from "../data/internal.ts";
import type { SqliteExecutor } from "../sqlite/index.ts";
import type { CacheChange, CachedIndex, CachedOrdered, CachedTable, TableCache } from "./cache.ts";
import type { CachedRow, CacheIndex, CacheValue, EntryKey, RowKey } from "./cache-index.ts";
import type { OrderedIndex } from "./cache-ordered.ts";

/** A row key's state in an overlay: its row (`undefined`: absent) and the step that set it. */
type Pending = { readonly row: CachedRow | undefined; readonly tag: OverlayTag };

/** One step's part of an overlay: the places it set, cleared when the step is adopted (unless a later step set them). */
export class OverlayTag {
	readonly set: [Map<RowKey, Pending>, RowKey][] = [];
}

/** Where a step check's reads are valid: open while its check runs. */
export type CheckScope = { open: boolean };

/**
 * The pending changes of one commit group to one cache: each row key's state after the group's steps so far, and the
 * same per index entry (the rows put in or taken out of it), each tagged with the step that set it.
 */
export class Overlay {
	/** The group's backend transaction: a step of another one finds this overlay stale. */
	readonly transaction: SqliteExecutor;
	readonly #rows = new Map<RowKey, Pending>();
	readonly #entries = new Map<CacheIndex | OrderedIndex, Map<EntryKey, Map<RowKey, Pending>>>();
	/** Places a step not yet adopted set: the overlay is empty once none is left. */
	#pending = 0;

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

	/** Records one step's `change` (tagged `tag`): the row's state, and its removal from before's entries and place in after's. */
	record(change: CacheChange, tag: OverlayTag, filings: readonly (CacheIndex | OrderedIndex)[]): void {
		const { key, before, after } = change;
		this.#set(this.#rows, key, { row: after, tag });
		for (const index of filings) {
			if (before !== undefined)
				for (const entry of index.entriesOf(before)) this.#patch(index, entry, key, undefined, tag);
			if (after !== undefined)
				for (const entry of index.entriesOf(after)) this.#patch(index, entry, key, after, tag);
		}
	}

	/** Step `tag` was adopted: the places it set and no later step changed go; `true` once nothing is left. */
	adopted(tag: OverlayTag): boolean {
		for (const [map, key] of tag.set) {
			if (map.get(key)?.tag !== tag) continue;
			map.delete(key);
			this.#pending--;
		}
		return this.#pending === 0;
	}

	#patch(
		index: CacheIndex | OrderedIndex,
		entry: EntryKey,
		key: RowKey,
		row: CachedRow | undefined,
		tag: OverlayTag,
	): void {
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
		this.#set(patches, key, { row, tag });
	}

	#set(map: Map<RowKey, Pending>, key: RowKey, pending: Pending): void {
		if (!map.has(key)) this.#pending++;
		map.set(key, pending);
		pending.tag.set.push([map, key]);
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
