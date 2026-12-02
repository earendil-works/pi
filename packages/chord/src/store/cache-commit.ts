// One owner's commit feed (ERNDL-1389, design §10 "Cached tables"): `self.subscribeCommit(listener)` in a factory calls
// `listener` once per adopted commit that changed any of the attempt's caches, with all of them, after every cache of
// the commit adopted it and its per-table listeners ran, inside the commit's publication. The commit is the boundary,
// so an owner whose tables a commit changes together never sees one table's change before another's.

import { invalid } from "../data/internal.ts";
import { NO_ITEMS } from "../lists.ts";
import type { CacheChange, CachedChange, CachedTable, TableCache } from "./cache.ts";

/** One adopted commit's changes to the caches of one object (`self.subscribeCommit`). */
export interface CommitChanges {
	/**
	 * This commit's changes to `cache`, one of this object's caches: its rows before and after, an array the listener
	 * may keep; empty when the commit left it unchanged. A cache of another object throws `invalid/args`. Its key type
	 * is `never` so a cache of any key is taken.
	 */
	changes<R>(cache: CachedTable<R, never>): readonly CachedChange<R>[];
}

/** One cache's changes in an adopted commit. */
type CacheChanges = { readonly cache: TableCache; readonly changes: readonly CacheChange[] };

/** A commit listener's subscription: one per `subscribeCommit` call (a function declared twice is told twice). */
type Subscription = { readonly listener: (commit: CommitChanges) => void };

/** The commit listeners of one owner's caches, in declaration order; its caches hold it. */
export class CommitFeed {
	readonly #subscriptions: Subscription[] = [];
	/** Where a throwing listener's error goes (its host's `onError`), from its caches' load on. */
	#report: ((error: unknown) => void) | undefined;

	/** Whether it has a listener: a commit changing none of its caches, or one it has none for, costs nothing. */
	get listening(): boolean {
		return this.#subscriptions.length > 0;
	}

	/** Calls `listener` with each adopted commit's changes to its caches, until its owner ends. */
	listen(listener: (commit: CommitChanges) => void): void {
		this.#subscriptions.push({ listener });
	}

	/** Its caches load: from now on a listener that throws is reported to `report`. */
	start(report: (error: unknown) => void): void {
		this.#report = report;
	}

	/**
	 * Tells its listeners one adopted commit's `changed` caches (each its own, with changes), inside its publication;
	 * one that throws is removed and reported, and the commit stands.
	 */
	tell(changed: readonly CacheChanges[]): void {
		const commit = new Commit(changed, this);
		for (const subscription of [...this.#subscriptions]) {
			// Ended meanwhile (its owner's end clears it), or removed for a throw: not called.
			if (!this.#subscriptions.includes(subscription)) continue;
			try {
				subscription.listener(commit);
			} catch (error) {
				// As a throwing watch listener: it ends, and the commit (adopted already) stands.
				this.#subscriptions.splice(this.#subscriptions.indexOf(subscription), 1);
				this.#report!(error);
			}
		}
	}

	/** Its owner ended: its listeners are dropped. */
	end(): void {
		this.#subscriptions.length = 0;
	}
}

/** One commit as one owner's listeners get it: its changed caches, and the feed they belong to. */
class Commit implements CommitChanges {
	readonly #changed: readonly CacheChanges[];
	readonly #feed: CommitFeed;

	constructor(changed: readonly CacheChanges[], feed: CommitFeed) {
		this.#changed = changed;
		this.#feed = feed;
	}

	changes<R>(cache: CachedTable<R, never>): readonly CachedChange<R>[] {
		// Every cache a factory holds is a `TableCache` (`self.cache` makes them); its rows are `R`.
		const table = cache as unknown as TableCache;
		for (const { cache: each, changes } of this.#changed) {
			if (each === table) return changes as readonly CachedChange<R>[];
		}
		// Plugin code may pass any cache: the types cannot tell one attempt's cache from another's.
		if (table.commits !== this.#feed) throw invalid("args", `${table.label} is not a cache of this object`);
		return NO_ITEMS;
	}
}
