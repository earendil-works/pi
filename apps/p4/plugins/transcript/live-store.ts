// What a conversation is doing right now, kept apart from its committed rows (the performance rule: a token never
// rebuilds rows): Durable's `pi.live` (the streaming answer, the tool slots with running output, the run, compactions,
// a failed run) and `pi.inbox` (queued inputs), cut into slices a component subscribes to by key. A new view value
// marks only the slices whose object changed (the page's replica shares unchanged subtrees, so one identity comparison
// per slice), and listeners hear of them once per frame, however fast the values come: a token re-renders the streaming
// answer alone, a slot's output its card alone.

import type { LiveState } from "@earendil-works/p4/v1/web";

/** A tool slot as `pi.live` publishes it, as far as cards read it. */
export type LiveSlot = NonNullable<LiveState["tools"]>[number];

/** A nested call's slot (a script's call), as cards read it. */
export type LiveNestedSlot = NonNullable<LiveState["nestedTools"]>[number];

/**
 * A queued input of `pi.inbox`, as the transcript shows it: its mode as Durable's inbox has it, its content, and the
 * entry it is placed as (an input entry's kind and data: who sent it; none for a plain input).
 */
export type QueuedInput = {
	readonly id: number;
	readonly mode: "steer" | "followUp" | "write";
	readonly content?: unknown;
	readonly entry?: { readonly kind: string; readonly data?: unknown };
};

/** The slices a component subscribes to, by key. */
export type LiveSlices = {
	/** The streaming answer: the committed partial of the in-flight response. */
	readonly answer: NonNullable<LiveState["generation"]>["message"] | undefined;
	/** Whether a run is going on (busy), and its failure once it ended without an answer. */
	readonly busy: boolean;
	readonly failure: LiveState["runFailure"];
	readonly compactions: LiveState["compactions"];
	readonly queued: readonly QueuedInput[];
	/** The current round's slots, by call id. */
	readonly slots: ReadonlyMap<string, LiveSlot>;
	/** Running scripts' nested slots, by the calling call's id. */
	readonly nested: ReadonlyMap<string, readonly LiveNestedSlot[]>;
};

/**
 * A slice's key: one of the whole slices (`slots` and `nested` change at every frame a call's output does: for what
 * follows every call, such as the calls ending), or one call's slot or nested slots.
 */
export type SliceKey = keyof LiveSlices | `slot:${string}` | `nested:${string}`;

/** Told when the store's first listener comes and its last goes (the model follows the view while it has one). */
export type Listened = { first(): void; last(): void };

/** Runs `flush` at the next frame; the returned function cancels it. */
export type Schedule = (flush: () => void) => () => void;

/** The page's frames (`requestAnimationFrame`): a hidden page flushes when it shows again. */
export const FRAMES: Schedule = (flush) => {
	const frame = requestAnimationFrame(flush);
	return () => cancelAnimationFrame(frame);
};

const NO_SLOTS: ReadonlyMap<string, LiveSlot> = new Map();
const NO_NESTED: ReadonlyMap<string, readonly LiveNestedSlot[]> = new Map();
const NO_QUEUED: readonly QueuedInput[] = [];

/** The slices before anything arrived: idle, nothing streaming or queued. */
const IDLE: LiveSlices = {
	answer: undefined,
	busy: false,
	failure: undefined,
	compactions: undefined,
	queued: NO_QUEUED,
	slots: NO_SLOTS,
	nested: NO_NESTED,
};

/** One conversation's live slices (see the file's head). */
export class LiveStore {
	readonly #schedule: Schedule;
	/** What listeners have read: the slices as of the last flush. */
	#shown: LiveSlices = IDLE;
	/** The newest slices, shown at the next flush. */
	#next: LiveSlices = IDLE;
	#live: LiveState | undefined;
	#inbox: unknown;
	readonly #dirty = new Set<SliceKey>();
	readonly #listeners = new Map<SliceKey, Set<() => void>>();
	#count = 0;
	readonly #listened: Listened | undefined;
	#cancel: (() => void) | undefined;

	constructor(schedule: Schedule, listened?: Listened) {
		this.#schedule = schedule;
		this.#listened = listened;
	}

	/** Takes a view's documents: marks the slices that changed, to be shown at the next frame. */
	set(docs: Readonly<Record<string, unknown>>): void {
		const live = docs["pi.live"] as LiveState | undefined;
		const inbox = docs["pi.inbox"] as { readonly items?: readonly QueuedInput[] } | undefined;
		const prior = this.#live;
		if (live === prior && inbox === this.#inbox) return;
		this.#live = live;
		this.#inbox = inbox;
		const before = this.#next;
		const tools = live?.tools;
		const nestedTools = live?.nestedTools;
		// Slots whose array is the one before (an inbox change, another part of `pi.live`) are not walked again.
		const next: LiveSlices = {
			answer: live?.generation?.message,
			busy: live?.run !== undefined,
			failure: live?.runFailure,
			compactions: live?.compactions,
			queued: inbox?.items ?? NO_QUEUED,
			slots: tools === prior?.tools ? before.slots : tools === undefined ? NO_SLOTS : slotsOf(tools, before.slots),
			nested:
				nestedTools === prior?.nestedTools
					? before.nested
					: nestedTools === undefined
						? NO_NESTED
						: nestedOf(nestedTools, before.nested),
		};
		this.#next = next;
		for (const key of ["answer", "busy", "failure", "compactions", "queued", "slots", "nested"] as const) {
			if (next[key] !== before[key]) this.#dirty.add(key);
		}
		markChanged(before.slots, next.slots, "slot:", this.#dirty);
		markChanged(before.nested, next.nested, "nested:", this.#dirty);
		if (this.#dirty.size > 0) this.#cancel ??= this.#schedule(() => this.#flush());
	}

	/** Slice `key` as of the last frame. */
	get<K extends SliceKey>(key: K): SliceOf<K> {
		return sliceOf(this.#shown, key) as SliceOf<K>;
	}

	/** Calls `listener` at each frame that changed slice `key`; the returned function unsubscribes. */
	subscribe(key: SliceKey, listener: () => void): () => void {
		let listeners = this.#listeners.get(key);
		if (listeners === undefined) {
			listeners = new Set();
			this.#listeners.set(key, listeners);
		}
		// One entry per subscription, so the same function subscribed twice counts twice until both end.
		const entry = () => listener();
		listeners.add(entry);
		this.#count++;
		if (this.#count === 1) this.#listened?.first();
		return () => {
			if (!listeners.delete(entry)) return;
			if (listeners.size === 0) this.#listeners.delete(key);
			this.#count--;
			if (this.#count === 0) this.#listened?.last();
		};
	}

	/**
	 * Settles what is pending at once, without waiting for the frame: the first view's slices show with its rows, and
	 * a part that comes back after the last one went reads the newest slices, even when the next view's documents are
	 * the same objects.
	 */
	settle(): void {
		if (this.#cancel === undefined) return;
		this.#cancel();
		this.#flush();
	}

	#flush(): void {
		this.#cancel = undefined;
		this.#shown = this.#next;
		const dirty = [...this.#dirty];
		this.#dirty.clear();
		for (const key of dirty) for (const listener of this.#listeners.get(key) ?? []) listener();
	}
}

/** What slice `key` holds. */
export type SliceOf<K extends SliceKey> = K extends `slot:${string}`
	? LiveSlot | undefined
	: K extends `nested:${string}`
		? readonly LiveNestedSlot[] | undefined
		: K extends keyof LiveSlices
			? LiveSlices[K]
			: never;

/** Slice `key` of `slices`. */
function sliceOf(slices: LiveSlices, key: SliceKey): unknown {
	if (key.startsWith("slot:")) return slices.slots.get(key.slice(5));
	if (key.startsWith("nested:")) return slices.nested.get(key.slice(7));
	return slices[key as keyof LiveSlices];
}

/** The slots by call id: `before` itself when every slot is the same object. */
function slotsOf(tools: readonly LiveSlot[], before: ReadonlyMap<string, LiveSlot>): ReadonlyMap<string, LiveSlot> {
	if (tools.length === before.size && tools.every((slot) => before.get(slot.callId) === slot)) return before;
	return new Map(tools.map((slot) => [slot.callId, slot]));
}

/**
 * The nested slots by the calling call's id, each group kept as it was when none of its slots changed, and `before`
 * itself when every group was.
 */
function nestedOf(
	slots: readonly LiveNestedSlot[],
	before: ReadonlyMap<string, readonly LiveNestedSlot[]>,
): ReadonlyMap<string, readonly LiveNestedSlot[]> {
	const grouped = new Map<string, LiveNestedSlot[]>();
	for (const slot of slots) {
		const group = grouped.get(slot.parentCallId);
		if (group === undefined) grouped.set(slot.parentCallId, [slot]);
		else group.push(slot);
	}
	const kept = new Map<string, readonly LiveNestedSlot[]>();
	let same = grouped.size === before.size;
	for (const [parent, group] of grouped) {
		const old = before.get(parent);
		const groupKept = old !== undefined && sameItems(old, group) ? old : group;
		if (groupKept !== old) same = false;
		kept.set(parent, groupKept);
	}
	// Every group kept: the map before itself, so the `nested` slice is unchanged (no listener hears of it).
	return same ? before : kept;
}

/** Marks `prefix + id` dirty for every id whose value differs between `before` and `next`. */
function markChanged<V>(
	before: ReadonlyMap<string, V>,
	next: ReadonlyMap<string, V>,
	prefix: "slot:" | "nested:",
	dirty: Set<SliceKey>,
): void {
	if (before === next) return;
	for (const [id, value] of next) if (before.get(id) !== value) dirty.add(`${prefix}${id}`);
	for (const id of before.keys()) if (!next.has(id)) dirty.add(`${prefix}${id}`);
}

/** Whether `a` and `b` hold the same objects in the same order. */
function sameItems<T>(a: readonly T[], b: readonly T[]): boolean {
	return a.length === b.length && a.every((item, index) => item === b[index]);
}
