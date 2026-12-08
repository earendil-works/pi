// The World's timer queue (target §14, "Selections", the time window): the rows the open views hold through a time
// window (`within`), each with the moment the earliest window it passes ends, in one indexed min-heap for the World and
// one timer for its top. Time only takes rows out of a view (a window passed turns false, never true), so only a held
// row needs an entry; a view sets each row's entry when it evaluates it and drops its entries when it closes or builds
// again. When the timer fires, every entry due is handed back (`due`), whose views evaluate those rows again. Nothing
// about time is stored: a new World builds its views against its own `now` and fills its queue then.
//
// Each entry is also filed by its owner (a view) and key (a row), so setting, moving and dropping one is O(log n), and
// an owner's drop O(k log n) for its k entries. The timer is reconciled after each change, or once after a batch of
// them (`batch`: a view's build sets an entry per row): armed again only when the top is earlier than the armed moment
// (a top dropped leaves it: it fires, finds nothing due and arms for the next), disarmed once nothing is left.
//
// The clock it runs on is the World's (`WorldClock`: `now` and `setTimer`, given to the World so tests move time by
// hand); `SYSTEM_CLOCK` is the system's, waiting out a delay past `setTimeout`'s limit in steps.

import { type EpochMs, epochNow } from "@earendil-works/p4/v1";

/** The World's clock (as Durable's Harness takes `now` and `setTimer`): the system's, or a test's. */
export type WorldClock = {
	/** Now, in milliseconds since the epoch. */
	readonly now: () => EpochMs;
	/** Calls `callback` once, about `delayMs` (0 or more) from now, never early; answers a function that disarms it. */
	readonly setTimer: (callback: () => void, delayMs: number) => () => void;
};

/** One entry handed back when due: its owner, and what it was set with. */
export type Expiry<O, V> = { readonly owner: O; readonly value: V };

/** One entry of the heap: when it is due, whose, under which key, with what, and its slot in the heap. */
type Entry<O, V> = { at: EpochMs; readonly owner: O; readonly key: string; value: V; slot: number };

/** The rows due to leave their views as their time windows end: one heap and one timer (see the file's head). */
export class Expiries<O, V> {
	readonly #clock: WorldClock;
	/** Told the entries due when the timer fires (each taken out of the queue first). */
	readonly #due: (due: readonly Expiry<O, V>[]) => void;
	/** Where a failure while handing entries back goes (a timer has nobody to throw to). */
	readonly #report: (error: unknown) => void;
	readonly #heap: Entry<O, V>[] = [];
	readonly #byOwner = new Map<O, Map<string, Entry<O, V>>>();
	/** Disarms the timer while one is armed, for `#armedAt`. */
	#cancel: (() => void) | undefined;
	#armedAt = 0;
	/** How many batches are running (`batch`): the timer is reconciled when the last one ends. */
	#batching = 0;

	constructor(clock: WorldClock, due: (due: readonly Expiry<O, V>[]) => void, report: (error: unknown) => void) {
		this.#clock = clock;
		this.#due = due;
		this.#report = report;
	}

	/** How many entries are queued. */
	get size(): number {
		return this.#heap.length;
	}

	/** Sets `owner`'s entry `key` to be due at `at` with `value`; `undefined` drops it. */
	set(owner: O, key: string, value: V, at: EpochMs | undefined): void {
		const entries = this.#byOwner.get(owner);
		const known = entries?.get(key);
		if (at === undefined) {
			if (known === undefined) return;
			this.#drop(known);
			this.#reconcile();
			return;
		}
		if (known !== undefined) {
			known.value = value;
			if (known.at === at) return;
			const earlier = at < known.at;
			known.at = at;
			if (earlier) this.#up(known.slot);
			else this.#down(known.slot);
			this.#reconcile();
			return;
		}
		const entry: Entry<O, V> = { at, owner, key, value, slot: this.#heap.length };
		if (entries === undefined) this.#byOwner.set(owner, new Map([[key, entry]]));
		else entries.set(key, entry);
		this.#heap.push(entry);
		this.#up(entry.slot);
		this.#reconcile();
	}

	/** Drops every entry of `owner`. */
	dropOwner(owner: O): void {
		const entries = this.#byOwner.get(owner);
		if (entries === undefined) return;
		for (const entry of [...entries.values()]) this.#drop(entry);
		this.#reconcile();
	}

	/** Runs `work`, its changes reconciling the timer once when it ends (one build's entries: one timer armed). */
	batch<T>(work: () => T): T {
		this.#batching++;
		try {
			return work();
		} finally {
			this.#batching--;
			this.#reconcile();
		}
	}

	/** Disarms the timer and forgets every entry: nothing is due any more. */
	close(): void {
		this.#cancel?.();
		this.#cancel = undefined;
		this.#heap.length = 0;
		this.#byOwner.clear();
	}

	/** Takes `entry` out of the heap and its owner's file. */
	#drop(entry: Entry<O, V>): void {
		const entries = this.#byOwner.get(entry.owner)!;
		entries.delete(entry.key);
		if (entries.size === 0) this.#byOwner.delete(entry.owner);
		const last = this.#heap.pop()!;
		if (last === entry) return;
		this.#heap[entry.slot] = last;
		last.slot = entry.slot;
		this.#up(last.slot);
		this.#down(last.slot);
	}

	/**
	 * Outside a batch: disarms the timer when nothing is queued, else arms it for the top unless it is armed for that
	 * moment or earlier.
	 */
	#reconcile(): void {
		if (this.#batching > 0) return;
		const top = this.#heap[0];
		if (top === undefined) {
			this.#cancel?.();
			this.#cancel = undefined;
			return;
		}
		if (this.#cancel !== undefined && this.#armedAt <= top.at) return;
		this.#cancel?.();
		this.#armedAt = top.at;
		this.#cancel = this.#clock.setTimer(this.#fire, Math.max(0, top.at - this.#clock.now()));
	}

	/** The timer fired: every entry due taken out and handed back (one batch), then the timer armed for the next. */
	readonly #fire = (): void => {
		this.#cancel = undefined;
		try {
			this.batch(() => {
				const now = this.#clock.now();
				const due: Expiry<O, V>[] = [];
				for (let top = this.#heap[0]; top !== undefined && top.at <= now; top = this.#heap[0]) {
					this.#drop(top);
					due.push({ owner: top.owner, value: top.value });
				}
				if (due.length > 0) this.#due(due);
			});
		} catch (error) {
			// The batch armed the timer for the next entry already.
			this.#report(error);
		}
	};

	/** Moves the entry at `slot` up while it is due before its parent. */
	#up(slot: number): void {
		const heap = this.#heap;
		const entry = heap[slot]!;
		while (slot > 0) {
			const parentSlot = (slot - 1) >> 1;
			const parent = heap[parentSlot]!;
			if (parent.at <= entry.at) break;
			heap[slot] = parent;
			parent.slot = slot;
			slot = parentSlot;
		}
		heap[slot] = entry;
		entry.slot = slot;
	}

	/** Moves the entry at `slot` down while a child is due before it. */
	#down(slot: number): void {
		const heap = this.#heap;
		const entry = heap[slot]!;
		for (;;) {
			const left = 2 * slot + 1;
			if (left >= heap.length) break;
			const right = left + 1;
			const child = right < heap.length && heap[right]!.at < heap[left]!.at ? right : left;
			if (heap[child]!.at >= entry.at) break;
			heap[slot] = heap[child]!;
			heap[slot]!.slot = slot;
			slot = child;
		}
		heap[slot] = entry;
		entry.slot = slot;
	}
}

/** Longest delay `setTimeout` supports; a longer one is waited out in steps. */
const MAX_TIMER_DELAY = 2_147_483_647;

/**
 * The system's clock: `epochNow`, and `setTimeout` with a delay past its limit waited out in steps; the timer is
 * unreferenced, as it serves open views only and must keep no process alive.
 */
export const SYSTEM_CLOCK: WorldClock = {
	now: epochNow,
	setTimer: (callback, delayMs) => {
		let handle: ReturnType<typeof setTimeout>;
		const arm = (remaining: number): void => {
			handle = setTimeout(
				() => (remaining > MAX_TIMER_DELAY ? arm(remaining - MAX_TIMER_DELAY) : callback()),
				Math.min(remaining, MAX_TIMER_DELAY),
			);
			handle.unref();
		};
		arm(delayMs);
		return () => clearTimeout(handle);
	},
};
