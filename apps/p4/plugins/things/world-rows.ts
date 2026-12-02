// The World's computed sources (target §14): what one caller sees in one workspace, told in the batch running (inside
// the commit's `world.apply`), so its holders' frames are the commit's. The World asks a source again whole when access
// may have changed for it (`world.ts`: a change at or above the workspace, the caller's person, the kinds, a group
// under a manager at or above it), and patches it by key when only what a row shows changed (a thing's name, view or
// link count; a party's label): only that key's row is computed again. Two shapes: a list's rows (`RowsSource`,
// `list-rows.ts`), kept in the list's order and told as the splices that turn the rows before into the rows now
// (Chord's `sortedSplices`: a row equal to its row before keeps its object and sends nothing), a plain ordered source
// (`self.ordered(attach)`) of immutable arrays; and one keyed value (`ValueSource`: where one target sits, `Locate`; a
// Who may table's head), told whole when it differs.

import {
	type Context,
	type FollowObserver,
	type JsonValue,
	type OrderedMember,
	reportError,
	type Schema,
	type Static,
	sortedSplices,
} from "@earendil-works/p4/v1";
import type { Asker } from "./callers.ts";

/**
 * What a computed source is about: where and for whom, and whether it reads groups' rows (a group made, renamed or
 * gone under a manager at or above `workspace` asks it again).
 */
export type SourceSpec = { readonly workspace: string; readonly asker: Asker; readonly groups: boolean };

/** What a source's rows are keyed by, when a patch names them: things (by id), or parties (by party key). */
export type Shows = "things" | "parties";

/**
 * A computed list's source: what it is about, its order, how its rows are computed now, and, for one patched by key,
 * what its rows are keyed by, each row's key and the row of a key now (`undefined`: not in the list).
 */
export type RowsSpec<S extends Schema> = SourceSpec & {
	readonly order: OrderedMember<S>;
	readonly compute: () => Static<S>[];
	readonly keyed: Keyed<Static<S>> | undefined;
};

/** How a computed list's rows are keyed (see `RowsSpec`). */
export type Keyed<R> = {
	readonly of: Shows;
	keyOf(row: R): string;
	rowOf(key: string): R | undefined;
};

/**
 * A computed value's source: what it is about, how its value is computed now, and what keys a patch may name (its
 * target's: a thing's, or a party's).
 */
export type ValueSpec<T extends JsonValue> = SourceSpec & {
	readonly compute: () => T;
	readonly shows: Shows | undefined;
	readonly keys: readonly string[];
};

/** A source the World asks again (see the file's head). */
export interface AskedSource {
	readonly spec: SourceSpec;
	/** What a patch of it names (`undefined`: it is never patched, only asked). */
	readonly shows: Shows | undefined;
	/** Computes it the first time, answering that (once the World filed it: its workspace's result is kept then). */
	start(): unknown;
	/** Computes it again and tells what changed, if anything. */
	ask(context: Context): void;
	/** Computes again what it shows of each of `keys` (of what it `shows`) and tells what changed, if anything. */
	patch(keys: ReadonlySet<string>, context: Context): void;
	/** The party keys it shows now (`undefined`: it shows no party): a label's change patches it by key. */
	partyKeys(): Iterable<string> | undefined;
	/** Ends it (the World closed): its holders fail with their last value, and attach to the next World. */
	end(error: unknown): void;
}

/** One attached computed list (see the file's head). */
export class RowsSource<S extends Schema = Schema> implements AskedSource {
	readonly spec: RowsSpec<S>;
	readonly #observer: FollowObserver<unknown>;
	/** The rows told last, in order. */
	rows: readonly Static<S>[] = [];
	/** The rows told last by key (a keyed list's): what a patch finds a key's row by. */
	readonly #byKey = new Map<string, Static<S>>();

	constructor(spec: RowsSpec<S>, observer: FollowObserver<unknown>) {
		this.spec = spec;
		this.#observer = observer;
	}

	get shows(): Shows | undefined {
		return this.spec.keyed?.of;
	}

	start(): readonly Static<S>[] {
		this.#set(sorted(this.spec.compute(), this.spec.order));
		return this.rows;
	}

	ask(context: Context): void {
		this.#tell(sorted(this.spec.compute(), this.spec.order), context);
	}

	patch(keys: ReadonlySet<string>, context: Context): void {
		// Only a keyed list is patched: the World patches the sources by what they show.
		const keyed = this.spec.keyed!;
		const { order } = this.spec;
		let after: Static<S>[] | undefined;
		for (const key of keys) {
			const before = this.#byKey.get(key);
			const now = keyed.rowOf(key);
			if (before === undefined && now === undefined) continue;
			after ??= [...this.rows];
			if (before !== undefined) after.splice(lowerBound(after, before, order), 1);
			if (now !== undefined) after.splice(lowerBound(after, now, order), 0, now);
		}
		if (after !== undefined) this.#tell(after, context);
	}

	partyKeys(): Iterable<string> | undefined {
		return this.spec.keyed?.of === "parties" ? this.#byKey.keys() : undefined;
	}

	end(error: unknown): void {
		this.#observer.end({ kind: "failed", error });
	}

	/** Tells the splices from the rows told last to `after` (in order), when anything changed. */
	#tell(after: Static<S>[], context: Context): void {
		const ops = sortedSplices(this.rows, after, this.spec.order);
		if (ops.length === 0) return;
		this.#set(after);
		try {
			this.#observer.advance({ kind: "value", value: after, ops, retired: false }, context);
		} catch (error) {
			reportError("things: a list's source failed", error, context);
		}
	}

	/** Keeps `rows` as the rows told, by key too for a keyed list. */
	#set(rows: readonly Static<S>[]): void {
		this.rows = rows;
		const keyed = this.spec.keyed;
		if (keyed === undefined) return;
		this.#byKey.clear();
		for (const row of rows) this.#byKey.set(keyed.keyOf(row), row);
	}
}

/** One attached computed value (see the file's head). */
export class ValueSource<T extends JsonValue = JsonValue> implements AskedSource {
	readonly spec: ValueSpec<T>;
	readonly #observer: FollowObserver<unknown>;
	/** The value told last (`undefined` until it started). */
	#value: T | undefined;

	constructor(spec: ValueSpec<T>, observer: FollowObserver<unknown>) {
		this.spec = spec;
		this.#observer = observer;
	}

	get shows(): Shows | undefined {
		return this.spec.shows;
	}

	start(): T {
		const value = this.spec.compute();
		this.#value = value;
		return value;
	}

	ask(context: Context): void {
		const after = this.spec.compute();
		if (sameValue(this.#value, after)) return;
		this.#value = after;
		try {
			this.#observer.advance({ kind: "value", value: after, ops: [["r", after]], retired: false }, context);
		} catch (error) {
			reportError("things: a value's source failed", error, context);
		}
	}

	/** A keyed value is one target's: a patch of its key computes it again (O(depth), `located.ts`). */
	patch(_keys: ReadonlySet<string>, context: Context): void {
		this.ask(context);
	}

	partyKeys(): Iterable<string> | undefined {
		return this.spec.shows === "parties" ? this.spec.keys : undefined;
	}

	end(error: unknown): void {
		this.#observer.end({ kind: "failed", error });
	}
}

/** `rows` sorted in `order` (the array is the caller's, sorted in place). */
function sorted<S extends Schema>(rows: Static<S>[], order: OrderedMember<S>): Static<S>[] {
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
function sameValue(a: JsonValue | undefined, b: JsonValue | undefined): boolean {
	if (a === b) return true;
	if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
	if (Array.isArray(a))
		return Array.isArray(b) && a.length === b.length && a.every((item, i) => sameValue(item, b[i]));
	if (Array.isArray(b)) return false;
	const keys = Object.keys(a);
	return keys.length === Object.keys(b).length && keys.every((key) => sameValue(a[key], b[key]));
}
