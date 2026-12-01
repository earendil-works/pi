// Step checks (ERNDL-1354, design §6 and §10 "Cached tables"): `tx.check((read) => …)` declares a check a transaction's
// commit runs in its commit step, before its writes, against the caches as adopted plus the overlay of its group's
// earlier steps. A check is synchronous (a promise is a type error, and refused from untyped code); any throw refuses
// the commit with that error; nothing else of the commit is written. So a permission and the write it permits are one
// decision, with no queue of the plugin's own.

import type { CachedFact, FactDeclaration, Static } from "../contracts/index.ts";
import { invalid } from "../data/internal.ts";
import { NO_ITEMS } from "../lists.ts";
import type { SqliteExecutor } from "../sqlite/index.ts";
import type { CachedTable, ValuesByName, ValuesOf } from "./cache.ts";
import type { CheckScope } from "./cache-overlay.ts";
import type { StagedWrite } from "./step.ts";

/** The key of a cache declared by `D`: its key fields with the row's types. */
type FactKey<D extends FactDeclaration> = {
	readonly [P in D["key"][number]]: P extends keyof Static<D["row"]> ? Static<D["row"]>[P] : never;
};

/** A cache a `cached` member declares (`D`), read through a step: typed by its rows, key and forms. */
export type FactRead<D extends FactDeclaration> = CachedTable<
	Static<D["row"]>,
	FactKey<D>,
	D extends { readonly indexes: infer I } ? ValuesOf<Static<D["row"]>, I> : Record<never, never>,
	D extends { readonly ordered: infer O } ? ValuesOf<Static<D["row"]>, O> : Record<never, never>
>;

/** What a step check reads with: an own cache, a `cached` member's caches, or one of them, through the step. */
export interface CheckRead {
	<R, K, I extends ValuesByName, O extends ValuesByName>(cache: CachedTable<R, K, I, O>): CachedTable<R, K, I, O>;
	<D extends FactDeclaration>(cache: CachedFact<D>): FactRead<D>;
	<T extends { readonly [name: string]: CachedFact<FactDeclaration> }>(
		facts: T,
	): { readonly [N in keyof T]: T[N] extends CachedFact<infer D> ? FactRead<D> : never };
}

/**
 * What a check returns: ignored, and anything but a promise-like (a check runs to its end in the commit step). One
 * union, no type parameter, so `Parameters<Tx["check"]>[0]` still refuses an async function.
 */
export type CheckResult =
	// biome-ignore lint/suspicious/noConfusingVoidType: a check calling a `void` helper returns `void`, which only `void` takes.
	void | null | boolean | number | string | symbol | bigint | (object & { readonly then?: never });

/** What a check's `read` takes: something that gives its view through a step's group (a cache, a read handle). */
export const VIEW_AT: unique symbol = Symbol("chord.cache.viewAt");

/** A cache or read handle a check reads: its view through the group in `transaction`, valid while `scope` is open. */
export type Viewable = { [VIEW_AT](transaction: SqliteExecutor, scope: CheckScope): unknown };

/**
 * Stages `check` in the commit's first phase (before its writes): it runs with a `read` of the step, valid only while
 * it runs. A throw, or a promise returned (refused `invalid/args`, the promise's own outcome ignored), calls `refused`
 * with the error and refuses the commit with it.
 */
export function stageCheck(check: (read: CheckRead) => unknown, refused: (error: unknown) => void): StagedWrite {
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
				const result = check(read as unknown as CheckRead);
				// Plugin code bundled without type checks may return a promise: its reads would come after the step.
				if (isThenable(result)) {
					result.then(undefined, () => {});
					throw invalid("args", "a step check is synchronous: it returned a promise");
				}
			} catch (error) {
				refused(error);
				throw error;
			} finally {
				scope.open = false;
			}
			return NO_ITEMS;
		},
	};
}

/** Whether `value` (a check's result, plugin code: a trust boundary) is a promise-like. */
function isThenable(value: unknown): value is PromiseLike<unknown> {
	return (
		(typeof value === "object" || typeof value === "function") &&
		value !== null &&
		typeof (value as { readonly then?: unknown }).then === "function"
	);
}
