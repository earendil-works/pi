// Live sources a page stand-in's server objects follow (`self.follow`, `self.ordered`): a value and a set of rows held
// outside Chord, as the things layer's World holds its own, each telling its attached observers every change. A value
// tells a change only when it differs (field by field); rows stay in their member's order and a change is told as the
// sorted splices between the rows before and after (`sortedSplices`), so a row that did not change keeps its object on
// the page and sends nothing. A test makes its own with `standInValue` and `standInRows` and sets them live; the page
// stand-in's model keeps one per thing it shows the same way (`model.ts`).

import {
	type Context,
	type FollowObserver,
	type JsonValue,
	type OrderedMember,
	type OrderedRows,
	type Schema,
	type Self,
	type Static,
	sortedSplices,
	type Watchable,
} from "@earendil-works/p4/v1";

/** An observer attached to a source, with the context its attachment ran under. */
type Attached = { readonly observer: FollowObserver<unknown>; readonly context: Context };

/** A value a stand-in object follows (`watch`), changed live by the test (`set`). */
export class StandInValue<T extends JsonValue> {
	#value: T;
	readonly #attached = new Set<Attached>();

	constructor(initial: T) {
		this.#value = initial;
	}

	/** The value now. */
	get value(): T {
		return this.#value;
	}

	/** Sets the value: told to every object following it, unless it is equal to the value now. */
	set(next: T): void {
		if (sameValue(this.#value, next)) return;
		this.#value = next;
		for (const { observer, context } of [...this.#attached]) {
			observer.advance({ kind: "value", value: next, ops: [["r", next]], retired: false }, context);
		}
	}

	/** The value as a member of the object `self` builds: followed while the object lives. */
	watch(self: Pick<Self, "follow">): Watchable<T> {
		return self.follow<T>(async (observer, context) => {
			const attached = { observer, context };
			this.#attached.add(attached);
			return { value: this.#value, detach: () => void this.#attached.delete(attached) };
		});
	}
}

/** Rows a stand-in's ordered member reads (`ordered`), in their member's order, changed live by the test (`set`). */
export class StandInRows<S extends Schema> {
	readonly order: OrderedMember<S>;
	#rows: Static<S>[];
	readonly #attached = new Set<Attached>();

	constructor(order: OrderedMember<S>, rows: readonly Static<S>[]) {
		this.order = order;
		this.#rows = this.#sorted(rows);
	}

	/** The rows now, in the member's order. */
	get rows(): readonly Static<S>[] {
		return this.#rows;
	}

	/** Sets the rows (any order): their splices told to every list over them; none when nothing changed. */
	set(rows: readonly Static<S>[]): void {
		const next = this.#sorted(rows);
		const ops = sortedSplices(this.#rows, next, this.order);
		if (ops.length === 0) return;
		this.#rows = next;
		for (const { observer, context } of [...this.#attached]) {
			observer.advance({ kind: "value", value: next, ops, retired: false }, context);
		}
	}

	/** The rows as the ordered member of the object `self` builds, attached while a list reads them. */
	ordered(self: Pick<Self, "ordered">): OrderedRows<Static<S>> {
		return self.ordered(async (observer, context) => {
			const attached = { observer, context };
			this.#attached.add(attached);
			// Rows of an ordered member are JSON objects (its row is an `obj(...)`).
			return { value: this.#rows as JsonValue[], detach: () => void this.#attached.delete(attached) };
		}) as OrderedRows<Static<S>>;
	}

	/** `rows` in the member's order, a new array (`sortedSplices` puts unchanged rows' objects back into it). */
	#sorted(rows: readonly Static<S>[]): Static<S>[] {
		return [...rows].sort((a, b) => this.order.compare(a, b));
	}
}

/** Whether two JSON values are equal, field by field. */
export function sameValue(a: JsonValue | undefined, b: JsonValue | undefined): boolean {
	if (Object.is(a, b)) return true;
	if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
	if (Array.isArray(a) || Array.isArray(b)) {
		if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
		return a.every((each, at) => sameValue(each, b[at]));
	}
	const keys = Object.keys(a);
	if (keys.length !== Object.keys(b).length) return false;
	return keys.every((key) => Object.hasOwn(b, key) && sameValue(a[key], b[key]));
}
