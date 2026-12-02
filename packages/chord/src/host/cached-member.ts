// `cached` members on the host (ERNDL-1354, design §11 "Cached tables"): the member check of an owner's implementation
// (its own `self.cache` handles, one per name of the facts, each with the rows the facts declare), and a holder's read
// handle. The read handle holds no cache: a read resolves through the reference's binding to the caches of the
// instance its object serves now, so the owner's restart moves every reader to its successor's caches. It is read only
// through a step check's `read` (and the queries served from memory): anywhere else it has nothing to read.

import type { FactData, MembersData } from "../contracts/internal.ts";
import { snapshotSchema } from "../contracts/internal.ts";
import { ChordError } from "../data/index.ts";
import { sameJson } from "../data/internal.ts";
import type { SqliteExecutor } from "../sqlite/index.ts";
import type { TableCache } from "../store/cache.ts";
import { VIEW_AT } from "../store/cache-check.ts";
import type { CheckScope } from "../store/cache-overlay.ts";
import type { Unserved } from "./named-query.ts";
import type { Binding } from "./reference.ts";

/** A `cached` member as checked: the attempt's caches, by the names of its facts. */
export type CachedCaches = ReadonlyMap<string, TableCache>;

/** Where a `cached` member stands (D125's states): the serving instance's caches, or why there are none. */
export type ResolvedCached = { readonly kind: "caches"; readonly caches: CachedCaches } | Unserved;

/** What tells an attempt's own caches from anything else: its `self.cache` handles (`AttemptCaches`). */
export type OwnCaches = { owns(value: unknown): value is TableCache };

/**
 * Checks the `cached` members of an implementation (declaration policy): each an object with exactly its facts' names,
 * each name this attempt's own cache (`own`) with the facts' row schema, key and `where`, and every index and ordered
 * index the facts declare, by name, of an equal form (it may have more of its own); a reference's read handle
 * re-exposed is refused, as anything else. Errors name the member and the cache.
 */
export function checkCached(
	cached: MembersData["cached"],
	value: (member: string) => unknown,
	own: OwnCaches | undefined,
): ReadonlyMap<string, CachedCaches> {
	const checked = new Map<string, CachedCaches>();
	for (const [member, facts] of cached) {
		const implementation = value(member);
		if (implementation instanceof ReferenceCached) {
			throw new Error(`${member}: a cached member is this factory's own caches, not a reference's read handle`);
		}
		if (typeof implementation !== "object" || implementation === null) {
			throw new Error(`${member}: a cached member is an object of this factory's self.cache handles by name`);
		}
		const fields = implementation as { readonly [name: string]: unknown };
		for (const name of Object.keys(fields)) {
			if (!facts.has(name)) throw new Error(`${member}.${name}: not a cache of the member's facts`);
		}
		const caches = new Map<string, TableCache>();
		for (const [name, fact] of facts) {
			const cache = Object.hasOwn(fields, name) ? fields[name] : undefined;
			if (own === undefined || !own.owns(cache)) {
				throw new Error(`${member}.${name}: a cache is what this factory's self.cache returned`);
			}
			checkFact(cache, fact, `${member}.${name}`);
			caches.set(name, cache);
		}
		checked.set(member, caches);
	}
	return checked;
}

/** Checks `cache` against the facts' declaration of it: its rows, key and `where`, and every declared form, by name. */
function checkFact(cache: TableCache, fact: FactData, what: string): void {
	const schema = cache.rowSchema();
	if (schema === undefined) {
		throw new Error(`${what}: the cache maps its rows to records without a schema: give its map a schema`);
	}
	const rows = snapshotSchema(schema, what).normal;
	if (!sameJson(rows, fact.row.normal)) {
		throw new Error(
			`${what}: the cache's rows are ${JSON.stringify(rows)}, the facts declare ${JSON.stringify(fact.row.normal)}`,
		);
	}
	if (cache.key.length !== fact.key.length || cache.key.some((column, at) => column !== fact.key[at])) {
		throw new Error(`${what}: the cache's key is ${cache.key.join(", ")}, the facts declare ${fact.key.join(", ")}`);
	}
	// Readers learn which rows the cache holds from the facts: its `where` is the facts', exactly.
	if (!sameJson(cache.forms.where, fact.where)) {
		const [held, declared] = [JSON.stringify(cache.forms.where), JSON.stringify(fact.where)];
		throw new Error(`${what}: the cache holds the rows where ${held}, the facts declare ${declared}`);
	}
	for (const [kind, declared, owned] of [
		["index", fact.indexes, cache.forms.indexes],
		["ordered index", fact.ordered, cache.forms.ordered],
	] as const) {
		for (const [name, form] of declared) {
			const its = owned.get(name);
			if (its === undefined) throw new Error(`${what}: the cache has no ${kind} "${name}" the facts declare`);
			if (!sameJson(its, form)) {
				throw new Error(
					`${what}: ${kind} "${name}" is ${JSON.stringify(its)}, the facts declare ${JSON.stringify(form)}`,
				);
			}
		}
	}
}

/**
 * A reference's `cached` member: a read handle per cache name (`ref.facts.links`), and, read whole, a view of every
 * cache (`read(ref.facts)`). Each read resolves through the binding to the serving instance's caches.
 */
export class ReferenceCached {
	/** The caches of the instance its object serves now; between instances the read is refused `unavailable`. */
	readonly #caches: () => CachedCaches;

	constructor(binding: Binding, member: string, names: Iterable<string>) {
		this.#caches = () => {
			const resolved = binding.resolveCached(member);
			if (resolved.kind === "caches") return resolved.caches;
			const message = `${binding.label}: cached "${member}" has no live instance to read`;
			throw new ChordError({ code: "unavailable", message }, { cause: resolved.error });
		};
		// Its caches' read handles as its own properties (`ref.facts.links`; any name of the contract's facts).
		const fields = this as unknown as { [name: string]: unknown };
		for (const name of names) fields[name] = new ReferenceCache(this.#caches, name);
	}

	/** Every cache's view through the group in `transaction` (a step check's `read`), by name. */
	[VIEW_AT](transaction: SqliteExecutor, scope: CheckScope): { readonly [name: string]: unknown } {
		const views: { [name: string]: unknown } = {};
		for (const [name, cache] of this.#caches()) views[name] = cache[VIEW_AT](transaction, scope);
		return views;
	}
}

/** One cache of a reference's `cached` member: read through a step check's `read` as the serving instance's. */
class ReferenceCache {
	readonly #caches: () => CachedCaches;
	readonly #name: string;

	constructor(caches: () => CachedCaches, name: string) {
		this.#caches = caches;
		this.#name = name;
	}

	[VIEW_AT](transaction: SqliteExecutor, scope: CheckScope): unknown {
		return this.#caches().get(this.#name)![VIEW_AT](transaction, scope);
	}
}
