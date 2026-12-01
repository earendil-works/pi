// An attempt's cached tables (ERNDL-1354, design §10 "Cached tables"): `self.cache(table, spec)` in the factory of the
// table's owner declares one over a table the factory declared; the activation loads every one after its tables are
// prepared, inside the host data gate and before the object goes live (a failed load fails it `broken`, as a live
// query's first run); the attempt's end takes them out of the store's caches, and their reads throw from then on. A
// restart's successor loads its own afresh.

import type { Context } from "../context/index.ts";
import type { ChordError } from "../data/index.ts";
import { type DeclaredSpec, TableCache } from "../store/cache.ts";
import type { ChordStore } from "../store/store.ts";
import type { TableDefinition } from "../store/table.ts";

/** The caches one attempt declared, in declaration order. */
export class AttemptCaches {
	readonly #caches: { readonly cache: TableCache; readonly store: ChordStore }[] = [];

	/**
	 * Declares a cache of table `definition` (one the factory declared, `table` its SQL name in `store`), its spec
	 * checked; one per table. A reload's staging declares into its own, which it never loads.
	 */
	declare(
		definition: TableDefinition,
		table: string,
		store: ChordStore,
		spec: DeclaredSpec,
		label: string,
	): TableCache {
		if (this.#caches.some(({ cache }) => cache.table === table)) {
			throw new Error(`${label}: table "${definition.name}" is cached twice`);
		}
		const cache = new TableCache(definition, table, spec, label);
		this.#caches.push({ cache, store });
		return cache;
	}

	/** Whether `value` is one of its caches (a `cached` member's implementation must be). */
	owns(value: unknown): value is TableCache {
		return this.#caches.some(({ cache }) => cache === value);
	}

	/** Loads every cache, one after another (each in a turn of its store's commit queue); a failure throws. */
	async load(context: Context): Promise<void> {
		for (const { cache, store } of this.#caches) await cache.load(store, context);
	}

	/** The attempt ended: its caches leave their stores' caches, and their reads throw `error` (the object's). */
	end(error: ChordError): void {
		for (const { cache, store } of this.#caches) cache.end(store, error);
	}
}
