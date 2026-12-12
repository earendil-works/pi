// The World's computed sources (target §14): what one caller sees in one workspace, told in the batch running (inside
// the commit's `world.apply`), so its holders' frames are the commit's. The World asks a source again whole when access
// may have changed for it (`world.ts`: a change at or above the workspace, the caller's person, the kinds), and patches
// it by key when only what a row shows changed (a thing's name or view; a party's label, its own or as who set a row):
// only those keys' rows are computed again, by the row function its last whole computation left (`Computed`). Two
// shapes: a list's rows (`RowsSource`, `list-rows.ts`), kept in the list's order and told as the splices that turn the
// rows before into the rows now (Chord's `sortedSplices`: a row equal to its row before keeps its object and sends nothing), a plain ordered
// source (`self.ordered(attach)`) of immutable arrays; and one keyed value (`ValueSource`: where one target sits,
// `Locate`), told whole when it differs.

import {
	type Context,
	type FollowObserver,
	type JsonValue,
	type OrderedMember,
	type PartyKey,
	reportError,
	type Schema,
	type Static,
	sortedSplices,
	type ThingId,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import type { Caller } from "./contract.ts";
import { addTo, removeFrom } from "./keyed-sets.ts";

/** What a computed source is about: where and for whom. */
export type SourceSpec = { readonly workspace: WorkspaceId; readonly asker: Caller };

/**
 * What a source's rows are keyed by, when a patch names them: things (by id), parties (by party key), or workspaces (by
 * id: `RolePlaces`, patched by its own view, `role-places.ts`).
 */
export type Shows = "things" | "parties" | "workspaces";

/**
 * A row's key, as a patch names it: a thing's id (a things list), a party's key (the people lists) or a workspace's id
 * (`RolePlaces`).
 */
export type RowKey = ThingId | PartyKey | WorkspaceId;

/**
 * A computed list's source: what it is about, its order, how its rows are computed now, and, for one patched by key,
 * what its rows are keyed by and each row's key.
 */
export type RowsSpec<S extends Schema> = SourceSpec & {
	readonly order: OrderedMember<S>;
	readonly compute: () => Computed<Static<S>>;
	readonly keyed: Keyed<Static<S>> | undefined;
};

/**
 * A list's rows computed whole, and the row of a key now (`undefined`: not in the list) over what that computation
 * read: what the patches until the next whole computation re-row a key by (the World patches a list only where
 * nothing that computation read changed, `world.ts`, so its preparation, the caller's access there, is read once,
 * not once per patch).
 */
export type Computed<R> = {
	readonly rows: R[];
	readonly rowOf: (key: RowKey) => R | undefined;
	/**
	 * The parties a parties list's row (by key) names besides its own, as its last computation found them: who set its
	 * row, whether the label shows now or not (their label's change patches it).
	 */
	readonly namedOf?: (key: RowKey) => Iterable<PartyKey>;
	/** The parties an unkeyed list's rows name (a link's maker): their label's change asks it again. */
	readonly named?: Iterable<PartyKey>;
};

/** How a computed list's rows are keyed (see `RowsSpec`). */
export type Keyed<R> = {
	readonly kind: Shows;
	keyOf(row: R): RowKey;
};

/**
 * A computed value and the parties it names besides its target (who set a share row): their label's change patches it
 * too.
 */
export type ComputedValue<T> = { readonly value: T; readonly named: Iterable<PartyKey> };

/**
 * A computed value's source: what it is about, how its value is computed now, and what keys a patch may name (its
 * target's: a thing's, or a party's).
 */
export type ValueSpec<T extends JsonValue> = SourceSpec & {
	readonly compute: () => ComputedValue<T>;
	readonly shows: Shows | undefined;
	readonly keys: readonly RowKey[];
};

/** A source the World asks again (see the file's head). */
export interface AskedSource {
	readonly spec: SourceSpec;
	/** What a patch of it names (`undefined`: it is never patched, only asked). */
	readonly shows: Shows | undefined;
	/** Whether a patch of `key` (of what it `shows`) can change it: a keyed list any key, a keyed value its target's. */
	patches(key: RowKey): boolean;
	/** Computes it the first time, answering that (once the World filed it: its workspace's result is kept then). */
	start(): unknown;
	/** Computes it again and tells what changed, if anything. */
	ask(context: Context): void;
	/**
	 * Computes again what it shows of each of `keys` (of what it `shows`) and tells what changed, if anything; answers
	 * the party keys whose labels its patched rows showed or show (whom it may show now or no more).
	 */
	patch(keys: ReadonlySet<RowKey>, context: Context): Iterable<PartyKey>;
	/**
	 * The party keys whose labels it shows now (a row's own, who set it; `undefined`: it shows no party): a label's
	 * change patches the rows showing it, by key (`rowsNaming`).
	 */
	partyKeys(): Iterable<PartyKey> | undefined;
	/** Whether it shows party `key`'s label now (after a patch). */
	showsParty(key: RowKey): boolean;
	/** The keys of its rows showing party `key`'s label now: its own row's, and those it set. */
	rowsNaming(key: PartyKey): Iterable<RowKey>;
	/** Ends it (the World closed): its holders fail with their last value, and attach to the next World. */
	end(error: unknown): void;
}

/** No keys. */
const NO_KEYS: readonly RowKey[] = [];

/** No row for any key: a list not computed yet. */
const NO_ROW = (): undefined => undefined;

/**
 * One attached computed list (see the file's head). A patch of k keys in a list of n rows takes one of two ways, by
 * their comparisons, as a World view's settle does (`world-view.ts`): one by one, each key's row before found and its
 * row now placed by a binary search (about k * log2(n) comparisons), or one pass over the rows, the patched keys
 * dropped by a Map read each and their rows now merged back (about n); the pass when k * log2(n) > n. Either way the
 * splices come from where the patched rows were and go, the new array is one copy, and only the patched keys' entries
 * of the row index change.
 */
export class RowsSource<S extends Schema = Schema> implements AskedSource {
	readonly spec: RowsSpec<S>;
	readonly #observer: FollowObserver<unknown>;
	/** The rows told last, in order. */
	rows: readonly Static<S>[] = [];
	/** The rows told last by key (a keyed list's): what a patch finds a key's row by. */
	readonly #byKey = new Map<RowKey, Static<S>>();
	/** A parties list's rows by each party they name (their own, who set them): a label's patch. */
	readonly #naming = new Map<PartyKey, Set<RowKey>>();
	/** What each row of a parties list named when filed (`#naming`), unfiled by it. */
	readonly #names = new Map<RowKey, readonly PartyKey[]>();
	/** The parties an unkeyed list names (`Computed.named`). */
	#listNames: ReadonlySet<PartyKey> = new Set();
	/** The parties a row names besides its own, over what the last whole computation read. */
	#namedOf: (key: RowKey) => Iterable<PartyKey> = () => [];
	/** The row of a key over what the last whole computation read (see `Computed`). */
	#rowOf: (key: RowKey) => Static<S> | undefined = NO_ROW;

	constructor(spec: RowsSpec<S>, observer: FollowObserver<unknown>) {
		this.spec = spec;
		this.#observer = observer;
	}

	get shows(): Shows | undefined {
		return this.spec.keyed?.kind;
	}

	patches(_key: RowKey): boolean {
		return this.spec.keyed !== undefined;
	}

	start(): readonly Static<S>[] {
		this.#set(sorted(this.#take(this.spec.compute()), this.spec.order));
		return this.rows;
	}

	ask(context: Context): void {
		const after = sorted(this.#take(this.spec.compute()), this.spec.order);
		const ops = sortedSplices(this.rows, after, this.spec.order);
		// Filed anew even when nothing shows otherwise: who a row names may change while it reads the same (a setter
		// shown removed before and after).
		this.#set(ops.length === 0 ? this.rows : after);
		if (ops.length > 0) this.#tell(after, ops, context);
	}

	patch(keys: ReadonlySet<RowKey>, context: Context): Iterable<PartyKey> {
		// Only a keyed list is patched: the World patches the sources by what they show.
		const keyed = this.spec.keyed!;
		const named = new Set<PartyKey>();
		const out: Static<S>[] = [];
		const into: Static<S>[] = [];
		for (const key of keys) {
			const before = this.#byKey.get(key);
			const now = this.#rowOf(key);
			if (before === undefined && now === undefined) continue;
			if (before !== undefined && now !== undefined && sameValue(before as JsonValue, now as JsonValue)) {
				// Nothing to tell, but who it names may have changed while it reads the same.
				this.#refile(keyed, before, named);
				continue;
			}
			if (before !== undefined) out.push(before);
			if (now !== undefined) into.push(now);
		}
		if (out.length === 0 && into.length === 0) return named;
		const { order } = this.spec;
		into.sort((a, b) => order.compare(a, b));
		const n = this.rows.length;
		const k = out.length + into.length;
		const { after, ops } = k * Math.log2(n + 1) > n ? this.#pass(out, into, keyed) : this.#oneByOne(out, into);
		for (const row of out) this.#unkey(keyed, row, named);
		for (const row of into) this.#key(keyed, row, named);
		this.rows = after;
		this.#tell(after, ops, context);
		return named;
	}

	partyKeys(): Iterable<PartyKey> | undefined {
		if (this.spec.keyed === undefined) return this.#listNames;
		return this.spec.keyed.kind === "parties" ? this.#naming.keys() : undefined;
	}

	showsParty(key: RowKey): boolean {
		// A parties list's row keys, and the parties an unkeyed list names, are party keys.
		return this.spec.keyed === undefined ? this.#listNames.has(key as PartyKey) : this.#naming.has(key as PartyKey);
	}

	rowsNaming(key: PartyKey): Iterable<RowKey> {
		return this.#naming.get(key) ?? NO_KEYS;
	}

	end(error: unknown): void {
		this.#observer.end({ kind: "failed", error });
	}

	/** The patched rows' places by binary search: `out` (rows told) where they are, `into` (sorted) where they go. */
	#oneByOne(out: readonly Static<S>[], into: readonly Static<S>[]): Spliced<S> {
		const { order } = this.spec;
		const removed = out.map((row) => lowerBound(this.rows, row, order)).sort((a, b) => a - b);
		const gaps = into.map((row) => lowerBound(this.rows, row, order));
		return splicedFrom(this.rows, removed, into, gaps);
	}

	/**
	 * The patched rows' places in one pass over the rows: each told row whose key is patched (`out`) dropped, by a Map
	 * read, and `into` (sorted) merged in.
	 */
	#pass(out: readonly Static<S>[], into: readonly Static<S>[], keyed: Keyed<Static<S>>): Spliced<S> {
		const { order } = this.spec;
		const leaving = new Set(out.map((row) => keyed.keyOf(row)));
		const removed: number[] = [];
		const gaps: number[] = [];
		let j = 0;
		for (let i = 0; i < this.rows.length; i++) {
			const row = this.rows[i]!;
			while (j < into.length && order.compare(into[j]!, row) < 0) {
				gaps.push(i);
				j++;
			}
			if (leaving.has(keyed.keyOf(row))) removed.push(i);
		}
		while (j++ < into.length) gaps.push(this.rows.length);
		return splicedFrom(this.rows, removed, into, gaps);
	}

	/** Tells `ops`, which turn the rows told before into `after`. */
	#tell(after: readonly Static<S>[], ops: Op[], context: Context): void {
		try {
			this.#observer.advance({ kind: "value", value: after, ops, retired: false }, context);
		} catch (error) {
			reportError("things: a list's source failed", error, context);
		}
	}

	/** Takes a whole computation's row functions and the parties an unkeyed list names; answers its rows. */
	#take({ rows, rowOf, namedOf, named }: Computed<Static<S>>): Static<S>[] {
		this.#rowOf = rowOf;
		this.#namedOf = namedOf ?? (() => []);
		this.#listNames = new Set(named);
		return rows;
	}

	/** Keeps `rows` as the rows told, by key too for a keyed list (a whole computation's). */
	#set(rows: readonly Static<S>[]): void {
		this.rows = rows;
		const keyed = this.spec.keyed;
		if (keyed === undefined) return;
		this.#byKey.clear();
		this.#naming.clear();
		this.#names.clear();
		for (const row of rows) this.#key(keyed, row);
	}

	/** Files `row` by its key, and a parties list's by each party it names (each into `named`, when given). */
	#key(keyed: Keyed<Static<S>>, row: Static<S>, named?: Set<PartyKey>): void {
		const key = keyed.keyOf(row);
		this.#byKey.set(key, row);
		if (keyed.kind !== "parties") return;
		// A parties list's row keys are party keys.
		const names = [key as PartyKey, ...this.#namedOf(key)];
		this.#names.set(key, names);
		for (const party of names) {
			addTo(this.#naming, party, key);
			named?.add(party);
		}
	}

	/** Files `row`, told already and unchanged, anew by the parties it names now when they changed (see `#key`). */
	#refile(keyed: Keyed<Static<S>>, row: Static<S>, named: Set<PartyKey>): void {
		if (keyed.kind !== "parties") return;
		const key = keyed.keyOf(row);
		const before = this.#names.get(key)!;
		const now = [key as PartyKey, ...this.#namedOf(key)];
		if (now.length === before.length && now.every((party, i) => party === before[i])) return;
		this.#unkey(keyed, row, named);
		this.#key(keyed, row, named);
	}

	/** Unfiles `row` (see `#key`). */
	#unkey(keyed: Keyed<Static<S>>, row: Static<S>, named: Set<PartyKey>): void {
		const key = keyed.keyOf(row);
		this.#byKey.delete(key);
		if (keyed.kind !== "parties") return;
		for (const party of this.#names.get(key) ?? []) {
			removeFrom(this.#naming, party, key);
			named.add(party);
		}
		this.#names.delete(key);
	}
}

/** A patch's result: the rows after it and the splices that make them of the rows before. */
type Spliced<S extends Schema> = { readonly after: Static<S>[]; readonly ops: Op[] };

/** One op of a source's change (Chord's delta op; its module is not part of the API). */
type Op = ReturnType<typeof sortedSplices>[number];

/**
 * `rows` with the rows at the sorted indexes `removed` taken out and `into` (sorted) put in at their gaps `gaps` (each
 * the index in `rows` it goes before), and the ascending splices that do it: each removal and insertion in the order of
 * its place in `rows`, an insertion before a removal at the same place, at its index in the array as the splices before
 * it left it (as `sortedSplices` gives them).
 */
function splicedFrom<S extends Schema>(
	rows: readonly Static<S>[],
	removed: readonly number[],
	into: readonly Static<S>[],
	gaps: readonly number[],
): Spliced<S> {
	const after: Static<S>[] = [];
	const ops: Op[] = [];
	let from = 0;
	let i = 0;
	let j = 0;
	while (i < removed.length || j < into.length) {
		const put = j < into.length && (i >= removed.length || gaps[j]! <= removed[i]!);
		const at = put ? gaps[j]! : removed[i]!;
		for (; from < at; from++) after.push(rows[from]!);
		if (put) {
			ops.push(["p", [], after.length, 0, [into[j]! as JsonValue]]);
			after.push(into[j++]!);
		} else {
			ops.push(["p", [], after.length, 1, []]);
			from++;
			i++;
		}
	}
	for (; from < rows.length; from++) after.push(rows[from]!);
	return { after, ops };
}

/** One attached computed value (see the file's head). */
export class ValueSource<T extends JsonValue = JsonValue> implements AskedSource {
	/** What it is: its workspace changes for `ThingPlace`'s, filed at its thing's place (the World's `#refile`). */
	spec: ValueSpec<T>;
	readonly #observer: FollowObserver<unknown>;
	/** The value told last (`undefined` until it started). */
	#value: T | undefined;
	/** The parties it names besides its target now (its computation's `named`). */
	#named: ReadonlySet<PartyKey> = new Set();

	constructor(spec: ValueSpec<T>, observer: FollowObserver<unknown>) {
		this.spec = spec;
		this.#observer = observer;
	}

	get shows(): Shows | undefined {
		return this.spec.shows;
	}

	patches(key: RowKey): boolean {
		return this.spec.keys.includes(key);
	}

	showsParty(key: RowKey): boolean {
		return this.spec.shows === "parties" && (this.spec.keys.includes(key) || this.#named.has(key as PartyKey));
	}

	start(): T {
		const computed = this.spec.compute();
		this.#take(computed);
		return computed.value;
	}

	ask(context: Context): void {
		const before = this.#value;
		const computed = this.spec.compute();
		const after = computed.value;
		// Taken even when it reads the same: who it names may have changed (a setter shown removed before and after).
		this.#take(computed);
		if (sameValue(before, after)) return;
		try {
			this.#observer.advance({ kind: "value", value: after, ops: [["r", after]], retired: false }, context);
		} catch (error) {
			reportError("things: a value's source failed", error, context);
		}
	}

	/** A keyed value is one target's: a patch of its key computes it again (O(depth), `located.ts`). */
	patch(_keys: ReadonlySet<RowKey>, context: Context): Iterable<PartyKey> {
		const before = this.#named;
		this.ask(context);
		return [...before, ...this.#named];
	}

	partyKeys(): Iterable<PartyKey> | undefined {
		// A value showing parties is keyed by party keys.
		return this.spec.shows === "parties" ? [...(this.spec.keys as readonly PartyKey[]), ...this.#named] : undefined;
	}

	/** Its target's key, for its target or a party it names: a patch of it computes it again. */
	rowsNaming(key: PartyKey): Iterable<RowKey> {
		return this.showsParty(key) ? this.spec.keys : NO_KEYS;
	}

	/** Keeps `value` as the value told, and the parties it names. */
	#take({ value, named }: ComputedValue<T>): void {
		this.#value = value;
		this.#named = new Set(named);
	}

	end(error: unknown): void {
		this.#observer.end({ kind: "failed", error });
	}
}

/** `rows` sorted in `order` (the array is the caller's, sorted in place). */
export function sorted<S extends Schema>(rows: Static<S>[], order: OrderedMember<S>): Static<S>[] {
	return rows.sort((a, b) => order.compare(a, b));
}

/** Where `row` is or would go in `rows` (sorted in `order`, its key part of the order): the first not before it. */
function lowerBound<S extends Schema>(rows: readonly Static<S>[], row: Static<S>, order: OrderedMember<S>): number {
	let low = 0;
	let high = rows.length;
	while (low < high) {
		const mid = (low + high) >>> 1;
		if (order.compare(rows[mid]!, row) < 0) low = mid + 1;
		else high = mid;
	}
	return low;
}

/**
 * Whether two JSON values say the same, member by member (Chord's own comparison, `sameJson`, is not part of its API;
 * no value is serialized to compare).
 */
export function sameValue(a: JsonValue | undefined, b: JsonValue | undefined): boolean {
	if (a === b) return true;
	if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
	if (Array.isArray(a))
		return Array.isArray(b) && a.length === b.length && a.every((item, i) => sameValue(item, b[i]));
	if (Array.isArray(b)) return false;
	const keys = Object.keys(a);
	return keys.length === Object.keys(b).length && keys.every((key) => sameValue(a[key], b[key]));
}
