// An attempt's cached tables (ERNDL-1354, design §10 "Cached tables"): `self.cache(table, spec)` in the factory of the
// table's owner declares one over a table the factory declared; the activation loads every one after its tables are
// prepared, inside the host data gate and before the object goes live (a failed load fails it `broken`, as a live
// query's first run); the attempt's end takes them out of the store's caches and stops a load under way, and their
// reads throw from then on. The caches of one attempt share one interner (an id held by rows of several of its tables
// is one string) and one commit feed (`self.subscribeCommit`, ERNDL-1389). A restart's successor loads its own afresh.

import type { Context } from "../context/index.ts";
import type { ChordError } from "../data/index.ts";
import { type DeclaredSpec, TableCache } from "../store/cache.ts";
import type { CommitFeed } from "../store/cache-commit.ts";
import { Interner } from "../store/interner.ts";
import type { ChordStore } from "../store/store.ts";
import type { TableDefinition } from "../store/table.ts";

/** The caches one attempt declared, in declaration order, over its host's store, their interner and commit feed. */
export class AttemptCaches {
	readonly #store: ChordStore;
	readonly #interner = new Interner();
	readonly #commits: CommitFeed;
	readonly #caches: TableCache[] = [];

	constructor(store: ChordStore, commits: CommitFeed) {
		this.#store = store;
		this.#commits = commits;
	}

	/**
	 * Declares a cache of table `definition` (one the factory declared, `table` its SQL name), its spec checked; one
	 * per table. A reload's staging declares into its own, which it never loads.
	 */
	declare(definition: TableDefinition, table: string, spec: DeclaredSpec, label: string): TableCache {
		if (this.#caches.some((cache) => cache.table === table)) {
			throw new Error(`${label}: table "${definition.name}" is cached twice`);
		}
		const cache = new TableCache(definition, table, spec, this.#interner, this.#commits, label);
		this.#caches.push(cache);
		return cache;
	}

	/** Whether `value` is one of its caches (a `cached` member's implementation must be). */
	owns(value: unknown): value is TableCache {
		return this.#caches.some((cache) => cache === value);
	}

	/**
	 * Loads every cache, one after another (each in a turn of the store's commit queue), their throwing change and
	 * commit listeners reported to `report`; a failure throws.
	 */
	async load(report: (error: unknown) => void, context: Context): Promise<void> {
		this.#commits.start(report);
		for (const cache of this.#caches) await cache.load(this.#store, report, context);
	}

	/**
	 * The attempt ended: its caches leave the store's caches (a load under way stops), their reads throw `error`, and
	 * its commit listeners are dropped.
	 */
	end(error: ChordError): void {
		for (const cache of this.#caches) cache.end(this.#store, error);
		this.#commits.end();
	}
}
