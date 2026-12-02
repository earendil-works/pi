// The World's computed sources (target §14): what one caller sees in one workspace, computed whole when the World asks
// again (`world.ts`: a change at or above the workspace, the caller's person, the kinds, a shown field of one of its
// things, a group under a manager at or above it), and told in the batch running (inside the commit's `world.apply`),
// so its holders' frames are the commit's. Two shapes: a list's rows (`RowsSource`, `list-rows.ts`), kept in the list's
// order and told as the splices that turn the rows before into the rows now (Chord's `sortedSplices`: a row equal to
// its row before keeps its object and sends nothing), a plain ordered source (`self.ordered(attach)`) of immutable
// arrays; and one keyed value (`ValueSource`: where one target sits, `Locate`), told whole when it differs.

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

/**
 * A computed list's source: what it is about, its order, how its rows are computed now, and for one whose rows name
 * parties each row's party key (a party's label or groups changing ask the sources showing it: `undefined` for none).
 */
export type RowsSpec<S extends Schema> = SourceSpec & {
	readonly order: OrderedMember<S>;
	readonly compute: () => Static<S>[];
	readonly parties: PartyKeys<Static<S>> | undefined;
};

/** How a computed list's rows name their parties: each row's party key. */
export type PartyKeys<R> = { keyOf(row: R): string };

/** A computed value's source: what it is about, and how its value is computed now. */
export type ValueSpec<T extends JsonValue> = SourceSpec & { readonly compute: () => T };

/** A source the World asks again (see the file's head). */
export interface AskedSource {
	readonly spec: SourceSpec;
	/** Computes it the first time, answering that (once the World filed it: its workspace's result is kept then). */
	start(): unknown;
	/** Computes it again and tells what changed, if anything. */
	ask(context: Context): void;
	/** The party keys its rows name now (`undefined`: none it shows a party by: its spec names no party). */
	partyKeys(): ReadonlySet<string> | undefined;
	/** Ends it (the World closed): its holders fail with their last value, and attach to the next World. */
	end(error: unknown): void;
}

/** One attached computed list (see the file's head). */
export class RowsSource<S extends Schema = Schema> implements AskedSource {
	readonly spec: RowsSpec<S>;
	readonly #observer: FollowObserver<unknown>;
	/** The rows told last, in order. */
	rows: readonly Static<S>[] = [];

	constructor(spec: RowsSpec<S>, observer: FollowObserver<unknown>) {
		this.spec = spec;
		this.#observer = observer;
	}

	start(): readonly Static<S>[] {
		this.rows = sorted(this.spec.compute(), this.spec.order);
		return this.rows;
	}

	ask(context: Context): void {
		const after = sorted(this.spec.compute(), this.spec.order);
		const ops = sortedSplices(this.rows, after, this.spec.order);
		if (ops.length === 0) return;
		this.rows = after;
		try {
			this.#observer.advance({ kind: "value", value: after, ops, retired: false }, context);
		} catch (error) {
			reportError("things: a list's source failed", error, context);
		}
	}

	partyKeys(): ReadonlySet<string> | undefined {
		const { parties } = this.spec;
		if (parties === undefined) return undefined;
		const keys = new Set<string>();
		for (const row of this.rows) keys.add(parties.keyOf(row));
		return keys;
	}

	end(error: unknown): void {
		this.#observer.end({ kind: "failed", error });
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

	partyKeys(): undefined {
		return undefined;
	}

	end(error: unknown): void {
		this.#observer.end({ kind: "failed", error });
	}
}

/** `rows` sorted in `order` (the array is the caller's, sorted in place). */
function sorted<S extends Schema>(rows: Static<S>[], order: OrderedMember<S>): Static<S>[] {
	return rows.sort((a, b) => order.compare(a, b));
}

/** Whether two JSON values say the same, member by member. */
function sameValue(a: JsonValue | undefined, b: JsonValue | undefined): boolean {
	if (a === b) return true;
	if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
	if (Array.isArray(a))
		return Array.isArray(b) && a.length === b.length && a.every((item, i) => sameValue(item, b[i]));
	if (Array.isArray(b)) return false;
	const keys = Object.keys(a);
	return keys.length === Object.keys(b).length && keys.every((key) => sameValue(a[key], b[key]));
}
