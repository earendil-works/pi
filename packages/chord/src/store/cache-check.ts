// Step checks (ERNDL-1354, design §6 and §10 "Cached tables"): `tx.check((read) => …)` declares a check a transaction's
// commit runs in its commit step, before its writes, against the caches as adopted plus the overlay of its group's
// earlier steps. Any throw refuses the commit with that error; nothing else of the commit is written. So a permission
// and the write it permits are one decision, with no queue of the plugin's own.

import type { CachedRowsOf } from "../contracts/index.ts";
import { invalid } from "../data/internal.ts";
import type { SqliteExecutor } from "../sqlite/index.ts";
import type { CachedTable } from "./cache.ts";
import type { CheckScope } from "./cache-overlay.ts";
import type { StagedWrite } from "./step.ts";
import type { StoreWrite } from "./writes.ts";

/** Values an index read takes, by index name. */
type ValuesByName = { readonly [name: string]: readonly unknown[] };

/** A cache's key as a read handle without the table's types takes it: the key columns' values. */
export type CacheKey = { readonly [column: string]: string | number };

/** A cache read through a step: the row type known, its keys and index values as data. */
export type CachedRead<R> = CachedTable<R, CacheKey>;

/** What a step check reads with: an own cache, a `cached` member's caches, or one of them, through the step. */
export interface CheckRead {
	<R, K, I extends ValuesByName, O extends ValuesByName>(cache: CachedTable<R, K, I, O>): CachedTable<R, K, I, O>;
	<R>(cache: CachedRowsOf<R>): CachedRead<R>;
	<T extends { readonly [name: string]: CachedRowsOf<unknown> }>(
		facts: T,
	): { readonly [N in keyof T]: T[N] extends CachedRowsOf<infer R> ? CachedRead<R> : never };
}

/** What a check's `read` takes: something that gives its view through a step's group (a cache, a read handle). */
export const VIEW_AT: unique symbol = Symbol("chord.cache.viewAt");

/** A cache or read handle a check reads: its view through the group in `transaction`, valid while `scope` is open. */
export type Viewable = { [VIEW_AT](transaction: SqliteExecutor, scope: CheckScope): unknown };

const NO_WRITES: readonly StoreWrite[] = [];

/**
 * Stages `check` in the commit's first phase (before its writes): it runs with a `read` of the step, valid only while
 * it runs; a throw calls `refused` with the error and refuses the commit with it.
 */
export function stageCheck(check: (read: CheckRead) => void, refused: (error: unknown) => void): StagedWrite {
	return {
		order: "check",
		apply: async (step) => {
			const scope: CheckScope = { open: true };
			const read = (cache: Viewable): unknown => {
				if (!scope.open) throw invalid("args", "a step check's read used after its check");
				return cache[VIEW_AT](step.executor, scope);
			};
			try {
				// Plugin code reads through `read`; what it passes is a cache or a read handle (the types say so).
				check(read as unknown as CheckRead);
			} catch (error) {
				refused(error);
				throw error;
			} finally {
				scope.open = false;
			}
			return NO_WRITES;
		},
	};
}
