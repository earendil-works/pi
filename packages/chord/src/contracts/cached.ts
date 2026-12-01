// `cached` members (ERNDL-1354, design §11 "Cached tables"): a local contract's member through which other objects
// on the host read the owner's cached tables. `cachedFacts({ links: LinkRow, … })` declares a record of named caches
// by their rows' schemas; `cached(facts)` makes it a member. The owner implements it with its `self.cache` handles, by
// name; a holder's reference has a read handle per cache, read only where Chord tracks or checks the reads (a step
// check's `read`, the queries served from memory).

import type { Schema, Static } from "./schema.ts";
import { type Snapshot, snapshotSchema } from "./snapshot.ts";

/** A record of named caches as a contract declares them: each cache's row schema (an `obj(...)` of its columns). */
export type FactsShape = { readonly [name: string]: Schema };

/** A `cached` member as a contract version has it: its caches' row snapshots, by name. */
export type CachedData = ReadonlyMap<string, Snapshot>;

/** A record of named caches: their row schemas, and their snapshots as contracts keep them. */
export class CachedFacts<F extends FactsShape = FactsShape> {
	readonly facts: F;
	readonly data: CachedData;

	constructor(facts: F, data: CachedData) {
		this.facts = facts;
		this.data = data;
	}
}

/** Declares a record of named caches: each name with the schema of its cache's rows (an `obj(...)` of the columns). */
export function cachedFacts<const F extends FactsShape>(facts: F): CachedFacts<F> {
	// Declaration policy: JavaScript callers reach these checks.
	if (typeof facts !== "object" || facts === null || Array.isArray(facts)) {
		throw new Error("cachedFacts(facts): expected an object of row schemas by cache name");
	}
	const data = new Map(Object.entries(facts).map(([name, row]) => [name, snapshotSchema(row, `cachedFacts.${name}`)]));
	if (data.size === 0) throw new Error("cachedFacts(facts): at least one cache");
	return new CachedFacts(facts, data);
}

/** A `cached` member's declaration: the record of caches it reads. */
export class CachedMember<F extends FactsShape = FactsShape> {
	readonly facts: CachedFacts<F>;

	constructor(facts: CachedFacts<F>) {
		this.facts = facts;
	}
}

/** Declares a `cached` member of a `local` contract: the owner's caches of `facts`, read by holders on the host. */
export function cached<F extends FactsShape>(facts: CachedFacts<F>): CachedMember<F> {
	if (!(facts instanceof CachedFacts)) throw new Error("cached(facts): expected cachedFacts(...)");
	return new CachedMember(facts);
}

/** A cache of rows `R`, as a `cached` member names it: the owner's `self.cache` handle, or a holder's read handle. */
export interface CachedRowsOf<R> {
	/** Type only: its rows. */
	readonly "~row"?: R;
}

/** What implements a `cached` member of facts `F`, and what a reference has of it: a cache per name. */
export type CachedFactsOf<F extends FactsShape> = { readonly [N in keyof F]: CachedRowsOf<Static<F[N]>> };
