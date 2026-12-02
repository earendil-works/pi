// The things fixtures' values in memory (one per server facet): per key (list object, params, caller), the rows a test
// wrote, sorted in their list's order, and its admission and keyed values, each followed by the objects reading it.
// A write tells each follower the new value and its ops (rows: `sortedSplices`, so a list window sees splices).

import {
	BACKGROUND_CONTEXT,
	type FollowAttachment,
	type FollowObserver,
	type JsonValue,
	type OrderedMember,
	sortedSplices,
} from "@earendil-works/p4/v1";

/** Who follows a value: an object's `self.follow` or `self.ordered` source. */
type Follower = FollowObserver<unknown>;

/** Chord's ops on a value (`sortedSplices` makes them for rows). */
type Ops = ReturnType<typeof sortedSplices>;

/** One followed value: what it is now, and who follows it. */
class Followed<T> {
	#value: T;
	readonly #followers = new Set<Follower>();

	constructor(value: T) {
		this.#value = value;
	}

	/** Attaches `follower`: the value now, and its detach. */
	attach(follower: Follower): FollowAttachment<T> {
		this.#followers.add(follower);
		return { value: this.#value, detach: () => this.#followers.delete(follower) };
	}

	/** Sets the value, with `ops` from the one before (a whole replace when left out). */
	set(value: T, ops?: Ops): void {
		this.#value = value;
		for (const follower of this.#followers)
			follower.advance(
				{ kind: "value", value, ops: ops ?? [["r", value as JsonValue]], retired: false },
				BACKGROUND_CONTEXT,
			);
	}

	get value(): T {
		return this.#value;
	}
}

/** Every value a test set, by key. */
export class FixtureStore {
	readonly #rows = new Map<string, Followed<JsonValue[]>>();
	readonly #admitted = new Map<string, Followed<boolean>>();
	readonly #located = new Map<string, Followed<JsonValue>>();
	readonly #ticks = new Map<string, Followed<JsonValue[]>>();
	readonly #made = new Map<string, number>();

	/** Counts one list object made of `list` for `caller`. */
	made(list: string, caller: string): void {
		const key = `${list} ${caller}`;
		this.#made.set(key, (this.#made.get(key) ?? 0) + 1);
	}

	/** How many list objects of `list` were made for `caller`. */
	madeOf(list: string, caller: string): number {
		return this.#made.get(`${list} ${caller}`) ?? 0;
	}

	/** The rows of `key`, followed. */
	rows(key: string): Followed<JsonValue[]> {
		return entry(this.#rows, key, () => []);
	}

	/** Whether `key`'s caller is admitted, followed (`false` until a test says otherwise). */
	admitted(key: string): Followed<boolean> {
		return entry(this.#admitted, key, () => false);
	}

	/** `Locate`'s answer for `key`, followed (denied until a test sets one). */
	located(key: string): Followed<JsonValue> {
		return entry(this.#located, key, () => ({ kind: "denied" }));
	}

	/** `WhoMay`'s columns for `key`, followed. */
	ticks(key: string): Followed<JsonValue[]> {
		return entry(this.#ticks, key, () => []);
	}

	/** Sets `key`'s rows, sorted by `order`, as splices of the rows before. */
	setRows(key: string, rows: readonly JsonValue[], order: OrderedMember): void {
		const followed = this.rows(key);
		const after = [...rows].sort((a, b) => order.compare(a as never, b as never));
		followed.set(after, sortedSplices(followed.value as never[], after as never[], order));
	}
}

/** `map`'s value for `key`, made with `initial` at its first use. */
function entry<T>(map: Map<string, Followed<T>>, key: string, initial: () => T): Followed<T> {
	let found = map.get(key);
	if (found === undefined) {
		found = new Followed(initial());
		map.set(key, found);
	}
	return found;
}
