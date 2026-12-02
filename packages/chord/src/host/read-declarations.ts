// The declarations of reads (slice 14 §3, §4): what `self.queries`, `self.liveQuery`, `self.count` and `self.list`
// check and build. The checks are pure, so an attempt and staging's recording `self` make the same ones (a reload
// whose new code declares a read wrongly keeps the plugin on its old code); the builders make what an attempt opens.

import type { Context } from "../context/index.ts";
import type { Snapshot } from "../contracts/internal.ts";
import { queryArguments } from "../contracts/internal.ts";
import { ChordError } from "../data/index.ts";
import { asChordError, waitingFor } from "../data/internal.ts";
import type { JsonValue } from "../json.ts";
import type { Batch, Dependent, FramedOwner } from "../state/internal.ts";
import { LiveQuery } from "../store/live-query.ts";
import type { ReadSite } from "../store/open-query.ts";
import type { LiveShape } from "../store/shared-read.ts";
import type { ChordStore } from "../store/store.ts";
import type { WindowPages } from "../store/window.ts";
import { type Blocked, type Parking, waitingOn } from "./dependencies.ts";
import type { AnyHost } from "./host.ts";
import { List } from "./list.ts";
import type { ListMemory } from "./list-lifecycle.ts";
import { NamedQueryHandle } from "./named-query.ts";
import { OrderedList } from "./ordered-list.ts";
import { GivenOrdered, ReferenceOrdered } from "./ordered-member.ts";
import { OrderedSource } from "./ordered-source.ts";
import { type GivenArguments, GivenQuery, Reader } from "./query-reader.ts";
import { LOADING } from "./ref-state.ts";
import { resolveWatchable } from "./reference.ts";

/** Every reader has a value: the shared answer. */
const READY: Parking = { kind: "ready" };

/** What a check its attempt gave up on ends with: nobody reads it (the attempt checks again). */
const SUPERSEDED: Parking = { kind: "parked", shown: LOADING, firstPass: false, cause: undefined };

/**
 * Opens each of `readers` in turn (slice 14 §3.2), named to `long` as `label` while its first run is awaited, as one
 * step of a parked attempt (or of an admission): ready once all have values; else parked on the first that is not,
 * `loading` while its read has not run yet (a table it reads is being created or migrated), `failed { waiting }` on
 * a read it waits on; or broken (its own code). Parked, it says why (`cause`), as a parked dependency does: an
 * admission parked on a read is its attempt's first check, which a reload's report waits for. A reader that is not
 * ready is followed by `wake` from then on: its next adoption (its table ready, a good run after a failed one)
 * checks again. A check whose `current` says it was given up on (its attempt's holders let go meanwhile) stops before
 * the next reader.
 */
export async function openReaders(
	readers: readonly Reader[],
	wake: Dependent,
	long: Blocked,
	label: string,
	context: Context,
	current?: () => boolean,
): Promise<Parking> {
	for (const reader of readers) {
		long.blockedBy({ label, state: "loading" });
		const opened = await reader.open(context);
		// A check its attempt gave up on meanwhile (`current`) installs no wake and opens no further reader.
		if (current?.() === false) return SUPERSEDED;
		if (opened.kind === "ready") continue;
		reader.source.dependents.add(wake);
		if (opened.kind === "loading") {
			const loading = new ChordError({ code: "unavailable", message: `${label} is loading` });
			return { kind: "parked", shown: LOADING, firstPass: false, cause: waitingFor(label, loading) };
		}
		long.blockedBy({ label, state: "failed" });
		const error = asChordError(opened.error, label);
		if (opened.kind === "broken") return { kind: "broken", error };
		const shown = waitingOn(label, error);
		return { kind: "parked", shown, firstPass: true, cause: shown.cause };
	}
	return READY;
}

/** One entry of `self.queries`' builders, checked: its builder, and its argument schema when it brings one. */
export type NamedBuilder = {
	readonly name: string;
	readonly builder: (args: unknown) => unknown;
	readonly args: Snapshot | undefined;
};

/**
 * The builders `self.queries` was given, checked (declaration policy: plugin code is bundled without type checks):
 * each a function (a query the contract lists) or `[argsSchema, builder]` (a private one), the schema closed.
 */
export function namedBuilders(label: string, builders: unknown): NamedBuilder[] {
	if (typeof builders !== "object" || builders === null) throw new Error(`${label}: self.queries: builders by name`);
	return Object.entries(builders).map(([name, entry]) => {
		const [schema, builder]: readonly unknown[] = Array.isArray(entry) ? entry : [undefined, entry];
		if (typeof builder !== "function") throw new Error(`${label}: self.queries: "${name}" has no builder`);
		const args = schema === undefined ? undefined : queryArguments(schema, `${label}: query "${name}": args`);
		// The builder is plugin code: what it returns is checked when a read opens.
		return { name, builder: builder as (args: unknown) => unknown, args };
	});
}

/** The page size `{ first: n }` of a live query: a positive integer (a bound is required). */
export function firstOf(label: string, options: unknown): number {
	const first = positiveFirst(options);
	if (first === undefined) throw new Error(`${label}: self.liveQuery: { first: n } is required, a positive integer`);
	return first;
}

/** A whole list's pages: one, every row. */
const WHOLE: WindowPages = { kind: "whole" };

/**
 * A list's pages: none given, the whole list (no end, no `more`); else `{ first: n }`, a positive integer.
 * Options given without it are refused naming both forms.
 */
export function pagesOf(label: string, options: unknown): WindowPages {
	if (options === undefined) return WHOLE;
	const first = positiveFirst(options);
	if (first === undefined) {
		throw new Error(`${label}: self.list: { first: n } is a positive integer; omit the options for a whole list`);
	}
	return { kind: "pages", first };
}

/**
 * `options.first` when it is a positive integer, else `undefined`: plugin code is bundled without type checks, so
 * `options` may be anything (`null` included).
 */
function positiveFirst(options: unknown): number | undefined {
	const first: unknown = (options as { readonly first?: unknown } | null | undefined)?.first;
	return Number.isSafeInteger(first) && (first as number) >= 1 ? (first as number) : undefined;
}

/** Checks a list's name (non-empty, once per object: its end is kept by it) and remembers it in `listed`. */
export function listName(label: string, name: unknown, listed: Set<string>): string {
	if (typeof name !== "string" || name === "") throw new Error(`${label}: self.list: a list has a name`);
	if (listed.has(name)) throw new Error(`${label}: list "${name}" is declared twice`);
	listed.add(name);
	return name;
}

/**
 * What a list reads (declaration policy): a reference's ordered member (ERNDL-1317), or its one source
 * `[[namedQuery, args]]` (lists over several sources are not built yet: `slices.md`, "Carry-over", slice 14). The
 * object's own `self.ordered` source is refused (D232 6c): a list reads an ordered member through a reference.
 */
export function listSource(
	label: string,
	sources: unknown,
):
	| { readonly kind: "query"; readonly source: readonly [unknown, unknown] }
	| {
			readonly kind: "ordered";
			readonly member: ReferenceOrdered;
	  } {
	if (sources instanceof ReferenceOrdered) return { kind: "ordered", member: sources };
	if (sources instanceof OrderedSource) throw ownOrderedRefused(label);
	return { kind: "query", source: oneSource(label, sources) };
}

/** The refusal of a list over its object's own ordered source (D232 6c). */
export function ownOrderedRefused(label: string): Error {
	return new Error(
		`${label}: self.list reads a reference's ordered member, not this object's own self.ordered source`,
	);
}

/**
 * The one source `[namedQuery, args]` of a list (lists over several sources are not built yet: `slices.md`,
 * "Carry-over", slice 14).
 */
export function oneSource(label: string, sources: unknown): readonly [unknown, unknown] {
	const source: unknown = Array.isArray(sources) && sources.length === 1 ? sources[0] : undefined;
	if (!Array.isArray(source) || source.length !== 2) {
		throw new Error(`${label}: self.list: a reference's ordered member, or one source, [[namedQuery, args]]`);
	}
	return [source[0], source[1]];
}

/** The refusal of what `self.liveQuery`, `self.count` or `self.list` (`declaration`) was given as its named query. */
export function namedQueryExpected(label: string, declaration: string): Error {
	const hint = "a table of this object is read with self.query";
	return new Error(`${label}: self.${declaration} reads a named query; ${hint}`);
}

/** The refusal of a named query given to `self.query` as its table. */
export function tableExpected(label: string): Error {
	return new Error(`${label}: self.query reads a table of this object; a named query is read with self.liveQuery`);
}

/** The refusal of a table given to `self.query` or `self.queries` (`declaration`) that the factory did not declare. */
export function undeclaredTable(label: string, declaration: string): Error {
	return new Error(`${label}: self.${declaration}: the table is not one this factory declared`);
}

/** Where an attempt's readers live: the store and batch, the object's label, its failure reports and its wake. */
export type ReaderSite = {
	readonly site: ReadSite;
	readonly label: string;
	/** Reports a failed run of `query` after the reader went live (`query_failed`, once per episode). */
	report(query: string, error: unknown): void;
	/** Tells the attempt, waiting on a reader, to open it again. */
	wake(): void;
};

/**
 * Where a list over an ordered member lives (ERNDL-1317): its host's batch, its object's label, its failure reports
 * and its attempt's wake; no store (its rows are its source's).
 */
export type OrderedSite = Pick<ReaderSite, "label" | "report" | "wake"> & { readonly batch: Batch };

/** Where the lists over ordered members `label` declares on `host` live. */
export function orderedSite(host: AnyHost, label: string, wake: () => void): OrderedSite {
	return {
		batch: host.batch,
		label,
		report: (member, error) => host.report({ kind: "query_failed", object: label, query: member, error }),
		wake,
	};
}

/**
 * Where the readers `label` declares on `host` live (an attempt's, an admission's): a reader needs the host's store.
 * `wake` tells whoever waits on a reader to open it again.
 */
export function readerSite(host: AnyHost, label: string, wake: () => void): ReaderSite {
	if (host.store === undefined) throw new Error(`${label}: reading a named query needs a store`);
	return new HostReaderSite(host, host.store, label, wake);
}

/**
 * A reader site as a class that is its own read site (`site` returns it): an object for the site, one for the reader
 * site and a report closure with its context cost 200 B per reader (an attempt makes one per declaration), this 56 B.
 */
class HostReaderSite implements ReaderSite, ReadSite {
	readonly store: ChordStore;
	readonly batch: Batch;
	readonly label: string;
	readonly wake: () => void;
	readonly #host: AnyHost;

	constructor(host: AnyHost, store: ChordStore, label: string, wake: () => void) {
		this.#host = host;
		this.store = store;
		this.batch = host.batch;
		this.label = label;
		this.wake = wake;
	}

	/** It is its own read site. */
	get site(): ReadSite {
		return this;
	}

	report(query: string, error: unknown): void {
		this.#host.report({ kind: "query_failed", object: this.label, query, error });
	}
}

/** The reader of `self.liveQuery(query, args, range)`: its value the first `range.first` rows as `{ rows, more }`. */
export function rowsReader(
	at: ReaderSite,
	query: unknown,
	args: unknown,
	range: unknown,
): { readonly reader: Reader; readonly source: LiveQuery } {
	const shape = { kind: "rows", range: { limit: firstOf(at.label, range) }, present } as const;
	return liveReader(at, "liveQuery", query, args, shape);
}

/** A live query's value of its rows: `{ rows, more }`. */
function present(rows: JsonValue[], more: boolean): JsonValue {
	return { rows, more };
}

/** The reader of `self.liveQuery(query, args, range)` (shape `rows`) or of `self.count(query, args)` (`count`). */
export function liveReader(
	at: ReaderSite,
	declaration: string,
	query: unknown,
	args: unknown,
	shape: LiveShape,
): { readonly reader: Reader; readonly source: LiveQuery } {
	const given = givenQuery(at, declaration, query, args);
	const source = new LiveQuery(at.site, new ReaderOwner(at, given), shape);
	return { reader: new Reader(given, source, at.wake), source };
}

/**
 * The reader of `self.list(name, [[query, args]], { first })`; `memory` is what the object keeps of the list, which a
 * pause forgets only while `serving` (its attempt is not sealed: a restart's successor reads it).
 */
export function listReader(
	at: ReaderSite,
	name: string,
	source: readonly [unknown, unknown],
	pages: WindowPages,
	memory: { memory: ListMemory },
	serving: () => boolean,
): { readonly reader: Reader; readonly list: List } {
	const given = givenQuery(at, `list "${name}"`, source[0], source[1]);
	const kept = { name, pages, memory, serving };
	const list = new List(at.site, new ReaderOwner(at, given), given.handle, kept);
	return { reader: new Reader(given, list, at.wake), list };
}

/**
 * The reader of `self.list(name, ref.rows, { first })` over a reference's ordered member (ERNDL-1317); `memory` and
 * `serving` as for `listReader`.
 */
export function orderedListReader(
	at: OrderedSite,
	name: string,
	member: ReferenceOrdered,
	pages: WindowPages,
	memory: { memory: ListMemory },
	serving: () => boolean,
): { readonly reader: Reader<OrderedSource>; readonly list: OrderedList } {
	const kept = { name, pages, memory, serving };
	const list = new OrderedList(at.batch, new OrderedListOwner(at, member), member, kept);
	return { reader: new Reader(new GivenOrdered(member), list, at.wake), list };
}

/**
 * The named query a reader was given with its arguments, checked: a named query (a table of the object is the old
 * form's argument), and arguments that are JSON (their schema checks them when the read opens) or a watchable of them.
 */
function givenQuery(at: ReaderSite, declaration: string, query: unknown, args: unknown): GivenQuery {
	if (!(query instanceof NamedQueryHandle)) throw namedQueryExpected(at.label, declaration);
	const source = resolveWatchable(args);
	const given: GivenArguments =
		source === undefined ? { kind: "fixed", value: args as JsonValue } : { kind: "following", source };
	return new GivenQuery(query, given, at.site.batch);
}

/**
 * Who an ordered list belongs to: its object, reporting a failure of its path or a `project` that threw under the
 * member's name, on a microtask once the failing call is applied.
 */
class OrderedListOwner implements FramedOwner {
	readonly label: string;
	readonly #at: OrderedSite;
	readonly #member: ReferenceOrdered;

	constructor(at: OrderedSite, member: ReferenceOrdered) {
		this.label = at.label;
		this.#at = at;
		this.#member = member;
	}

	/**
	 * Reports a failure of the list on a microtask, once the call that failed it is applied: a report's handler that
	 * corrects the ordered source (the record a projection could not read dropped) makes a call of its own, applied
	 * against what the failing one left, never in the middle of it.
	 */
	report(error: unknown): void {
		// The member's label now: its binding names its target only while bound, and the report names the failing call's.
		const query = this.#member.label;
		queueMicrotask(() => this.#at.report(query, error));
	}
}

/**
 * Who a reader's source belongs to: its object, reporting failures under the query's name. A class: an object with a
 * closure and its context cost 144 B per reader, this 40 B (the hold-memory bench's live query).
 */
class ReaderOwner implements FramedOwner {
	readonly label: string;
	readonly #at: ReaderSite;
	readonly #given: GivenQuery;

	constructor(at: ReaderSite, given: GivenQuery) {
		this.label = at.label;
		this.#at = at;
		this.#given = given;
	}

	report(error: unknown): void {
		this.#at.report(this.#given.handle.label, error);
	}
}
