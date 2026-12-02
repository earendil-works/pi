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
export type CacheChanges = { readonly cache: TableCache; readonly changes: readonly CacheChange[] };

/**
 * Tells each owner of `changed` (one adopted commit's caches with changes, in the commit's order) once, with all of its
 * caches, owners in the order of their first cache: grouped in one pass, and nothing made for an owner with no commit
 * listener.
 */
export function tellOwners(changed: readonly CacheChanges[]): void {
	let owners: Map<CommitFeed, CacheChanges[]> | undefined;
	// Indexed: no iterator on the path of a commit no owner listens to.
	for (let at = 0; at < changed.length; at++) {
		const each = changed[at]!;
		const { commits } = each.cache;
		if (!commits.listening) continue;
		owners ??= new Map();
		const caches = owners.get(commits);
		if (caches === undefined) owners.set(commits, [each]);
		else caches.push(each);
	}
	if (owners !== undefined) for (const [commits, caches] of owners) commits.tell(caches);
}

/**
 * A commit listener's subscription: one per `subscribeCommit` call, so a function declared twice is told twice. Only a
 * factory adds them, never during a call.
 */
type Subscription = { readonly listener: (commit: CommitChanges) => void };

/** The commit listeners of one owner's caches, in declaration order; its caches hold it. */
export class CommitFeed {
	readonly #subscriptions = new Set<Subscription>();
	/** Where a throwing listener's error goes (its host's `onError`), from its caches' load on. */
	#report: ((error: unknown) => void) | undefined;

	/** Whether it has a listener: an owner with none is never told, and costs a commit nothing. */
	get listening(): boolean {
		return this.#subscriptions.size > 0;
	}

	/** Calls `listener` with each adopted commit's changes to its caches, until its owner ends. */
	listen(listener: (commit: CommitChanges) => void): void {
		this.#subscriptions.add({ listener });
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
		// No copy: nothing adds a listener during a call, and a `Set` skips one deleted or cleared meanwhile.
		for (const subscription of this.#subscriptions) {
			try {
				subscription.listener(commit);
			} catch (error) {
				// As a throwing watch listener: it ends, and the commit (adopted already) stands.
				this.#subscriptions.delete(subscription);
				this.#report!(error);
			}
		}
	}

	/** Its owner ended: its listeners are dropped. */
	end(): void {
		this.#subscriptions.clear();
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
