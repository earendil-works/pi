// The store's caches (ERNDL-1354, design §10 "Cached tables"): which cache keeps each table current, by its SQL name.
// A cache takes its place in its load's turn of the commit queue and leaves it when its attempt ends (a successor's
// attempt starts after its predecessor's ended: one cache per table at a time); a commit step keeps current the caches
// it finds here.

import type { TableCache } from "./cache.ts";

/** The cache of each cached table, by SQL name. One per store. */
export class Caches {
	readonly #byTable = new Map<string, TableCache>();

	/** The cache keeping table `table` current, if one does. */
	get(table: string): TableCache | undefined {
		return this.#byTable.get(table);
	}

	/** `cache` keeps its table current from now on: one per table, its owner's live attempt's. */
	register(cache: TableCache): void {
		this.#byTable.set(cache.table, cache);
	}

	/** `cache` keeps its table current no more (once it is still the table's). */
	unregister(cache: TableCache): void {
		if (this.#byTable.get(cache.table) === cache) this.#byTable.delete(cache.table);
	}
}
