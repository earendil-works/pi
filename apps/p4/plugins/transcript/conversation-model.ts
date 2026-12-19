// What the page holds of one conversation, shared by every part that shows it.
// Entries never change once committed, so the transcript only grows, and a merge that adds nothing keeps the previous
// items. Components subscribe to the items, the ledger or one live slice; nothing they hear of re-renders the others.
// One model per held feed, kept while the feed lives. Every call it makes (the watch, a page, a gap) goes through the
// `overlap` of the component that asked for it (`useAction`; they may be out together, none waits): the model has no
// context of its own.

import { type Context, isChordError, reportError, withAbortSignal } from "@earendil-works/p4/v1";
import type { EntriesPage, EntriesQuery, ImageRef } from "@earendil-works/p4/v1/sessions";
import {
	type Action,
	ConversationTranscript,
	type ConversationView,
	type EntryLoader,
	type EntryRecord,
	type TranscriptItem,
} from "@earendil-works/p4/v1/web";
import type { EntryId } from "@earendil-works/pi-durable";
import type { UsageLedger } from "./conversation-figures.ts";
import { LiveStore, type Schedule } from "./live-store.ts";
import type { Gap } from "./rows.ts";

/** The parts of a feed the model uses (Read's): its view, one object for the reference's life, and two methods. */
export type FeedRef = {
	readonly view: { readonly value: unknown; watch(context: Context): Promise<FeedWatch> };
	entries(query: EntriesQuery, context: Context): Promise<EntriesPage>;
	image(ref: ImageRef, context: Context): Promise<Uint8Array>;
};

/** A watch of the feed's view, as the model starts and stops it (Chord's `WatchHandle`, as far as the model uses it). */
type FeedWatch = {
	readonly value: unknown;
	start(
		listener: (call: { kind: "value"; value: unknown } | { kind: "failed"; error: unknown }) => Promise<void>,
	): void;
	stop(): Promise<unknown>;
};

/**
 * What the model has: waiting for a view (on first open, after losing Read or on return to a view that changed
 * while nobody followed), a conversation that isn't there, a failed watch or value (until a value comes again,
 * or it is followed again: Retry, the next first follower), or the conversation.
 */
export type ModelState = "waiting" | "missing" | "failed" | "ready";

/**
 * Where loading earlier entries stands: more to load, loading, the last load failed (it waits for `retryEarlier`, a
 * press: the list asks for earlier entries at every scroll frame), or the conversation's start reached.
 */
export type Earlier = "more" | "loading" | "failed" | "start";

/**
 * A component's way to run a call (`useAction`'s `overlap`), through which the model makes one: the watch, a page and a
 * gap's page may be out together, so none waits for another.
 */
export type Run = Action["overlap"];

/** One page of earlier entries or of a gap: as many as `entries` answers at most. */
const PAGE = 100;
const REVEAL_CONTEXT = 32;

/** One held conversation (see the file's head). */
export class ConversationModel {
	readonly live: LiveStore;
	readonly feed: FeedRef;
	readonly #transcript: ConversationTranscript;
	#items: readonly TranscriptItem[] = [];
	#ledger: UsageLedger | undefined;
	/** The latest view merged: a page that completes publishes the items as of it, never its own older answer. */
	#view: ConversationView | undefined;
	#earlier: Earlier = "start";
	/** A bounded read left history sparse. Closing or replacing its view does not ask for the intervening pages. */
	#sparse = false;
	#state: ModelState = "waiting";
	/**
	 * The gaps loading or whose last load failed, by item: Durable keeps a gap's item while its bounds stay, and one that
	 * shrank is a new gap. One load per gap at a time, whatever asks (a row drawn again asks again); a failed gap waits
	 * for `retryGap`, a press (a drawn gap would load again at once). Weak: a gap filled, shrunk or gone takes its record
	 * along.
	 */
	readonly #gaps = new WeakMap<Gap, "loading" | "failed">();
	readonly #listeners = new Set<() => void>();
	/** How many parts follow the view now: the first starts the watch, the last one gone stops it. */
	#followers = 0;
	#watch: { readonly abort: AbortController; handle: FeedWatch | undefined } | undefined;

	constructor(feed: FeedRef, schedule: Schedule) {
		this.feed = feed;
		this.live = new LiveStore(schedule);
		this.#transcript = new ConversationTranscript(loaderOf(feed), { pageSize: PAGE });
	}

	/** The transcript's items: the same array until a commit or a page changes them. */
	items(): readonly TranscriptItem[] {
		return this.#items;
	}

	/** The conversation's spend ledger (`pi.usage`): the same object until a commit records a response; none yet. */
	ledger(): UsageLedger | undefined {
		return this.#ledger;
	}

	/** Whether the view is ready to show, including on return when an older view can no longer open the rows. */
	state(): ModelState {
		// While nobody followed, the page's reference could move on. Don't initialize the rows' reveals from an
		// older view. The first follower takes the new view (or handles a read error) in its layout effect.
		if (this.#followers === 0 && this.#state === "ready") {
			try {
				if (this.feed.view.value !== this.#view) return "waiting";
			} catch {
				return "waiting";
			}
		}
		return this.#state;
	}

	/** Where loading earlier entries stands. */
	earlier(): Earlier {
		return this.#earlier;
	}

	/** Whether the gaps left by bounded reads need a press to load. */
	loadGapsManually(): boolean {
		return this.#sparse;
	}

	/** Whether `gap`'s last load failed. */
	gapFailed(gap: Gap): boolean {
		return this.#gaps.get(gap) === "failed";
	}

	/**
	 * Calls `listener` when the items, the ledger, `state` or `earlier` change. One function for the model's life
	 * (`useSyncExternalStore` subscribes again whenever its `subscribe` changes).
	 */
	readonly subscribe = (listener: () => void): (() => void) => {
		// One entry per subscription, so the same function subscribed twice hears twice until both end.
		const entry = () => listener();
		this.#listeners.add(entry);
		return () => {
			this.#listeners.delete(entry);
		};
	};

	/**
	 * Follows the view until the returned function is called (once counts): the first follower starts the watch
	 * through `run`, the last one gone stops it and settles the live slices.
	 */
	follow(run: Run): () => void {
		this.#followers++;
		if (this.#followers === 1) this.#follow(run);
		let followed = true;
		return () => {
			if (!followed) return;
			followed = false;
			this.#followers--;
			if (this.#followers === 0) this.#unfollow();
		};
	}

	/**
	 * Loads the page before the oldest entry held through `run`, only while the view is ready: one load at a time,
	 * none after a failure until `retryEarlier`.
	 */
	loadEarlier(run: Run): void {
		if (this.#state !== "ready" || this.#earlier !== "more") return;
		this.#earlier = "loading";
		this.#notify();
		void run((ctx) => this.#transcript.loadEarlier(ctx).catch(cancelDeniedPage)).then((loaded) => {
			if (loaded.kind === "done") {
				this.#take(loaded.value === undefined ? this.#items : this.#current(loaded.value.items), "more");
				return;
			}
			this.#earlier = "failed";
			this.#notify();
			reportError("transcript: earlier entries", loaded.error);
		});
	}

	/** Loads the earlier page again through `run` after its load failed (the reader's Retry). */
	retryEarlier(run: Run): void {
		if (this.#earlier !== "failed") return;
		this.#earlier = "more";
		this.loadEarlier(run);
	}

	/** Load a contiguous window around a committed entry and merge it into the current conversation. */
	async reveal(entry: EntryId, ctx: Context): Promise<boolean> {
		ctx.abortSignal?.throwIfAborted();
		if (this.#state !== "ready") return false;
		if (holdsEntry(this.#items, entry)) return true;
		const [older, newer] = await Promise.all([
			this.feed.entries({ maxEntry: entry, order: "descending", limit: REVEAL_CONTEXT + 2 }, ctx),
			this.feed.entries({ minEntry: entry, order: "ascending", limit: REVEAL_CONTEXT + 1 }, ctx),
		]);
		ctx.abortSignal?.throwIfAborted();
		const view = this.#view;
		// AgentConversation checks these records at its worker boundary, as for the ordinary page loader.
		const previous = older.items as readonly EntryRecord[];
		const following = newer.items as readonly EntryRecord[];
		if (this.#state !== "ready" || view === undefined || previous.at(-1)?.id !== entry) return false;
		// The descending page includes the target and one extra predecessor if history continues. That actual entry
		// gives Durable the exclusive window boundary, even when IDs between adjacent entries belong to other branches.
		const before = older.more ? previous[0]!.id : undefined;
		const entries = [...previous.slice(before === undefined ? 0 : 1), ...following.filter((item) => item.id > entry)];
		this.#transcript.merge({
			conversation: view.conversation,
			docs: view.docs,
			...(before === undefined ? {} : { before }),
			entries,
		});
		const merged = this.#transcript.merge(view);
		this.#take(merged.items, this.#earlier === "start" ? "more" : this.#earlier, true);
		return true;
	}

	/**
	 * Loads the next page of `gap` through `run`, only while the view is ready: none while a load of it is out
	 * (whoever asks), none after a failure until `retryGap`, none for a gap the items no longer show (a row's effect
	 * may run after a value or a page replaced it: Durable would load the gap it became, past that one's Retry).
	 */
	fillGap(gap: Gap, run: Run): void {
		if (this.#state !== "ready") return;
		// One pass over the items per gap asked for: a gap loading or failed is found in the map first.
		if (this.#gaps.has(gap) || !this.#items.includes(gap)) return;
		this.#gaps.set(gap, "loading");
		void run((ctx) => this.#transcript.fillGap(gap, ctx).catch(cancelDeniedPage)).then((filled) => {
			if (filled.kind === "done") {
				this.#gaps.delete(gap);
				if (filled.value !== undefined) this.#take(this.#current(filled.value.items), this.#earlier);
				return;
			}
			// A gap no longer shown records no failure: no row waits for its Retry.
			if (!this.#items.includes(gap)) {
				this.#gaps.delete(gap);
				return;
			}
			this.#gaps.set(gap, "failed");
			this.#notify();
			reportError("transcript: a gap's entries", filled.error);
		});
	}

	/** Loads `gap` again through `run` after its load failed (the reader's Retry). */
	retryGap(gap: Gap, run: Run): void {
		if (!this.gapFailed(gap)) return;
		this.#gaps.delete(gap);
		this.#notify();
		this.fillGap(gap, run);
	}

	/** Follows the view again through `run` after its watch or its latest value failed (the reader's Retry). */
	retry(run: Run): void {
		if (this.#state !== "failed" || this.#followers === 0) return;
		this.#follow(run);
	}

	/**
	 * Starts a watch of the view through `run`, retiring the one before (a failed one Retry replaces): one watch at a
	 * time.
	 */
	#follow(run: Run): void {
		this.#stopWatch();
		if (this.#state === "failed") {
			this.#state = "waiting";
			this.#notify();
		} else if (this.#state === "ready" || (this.#state === "waiting" && this.#view === undefined)) this.#firstView();
		const abort = new AbortController();
		const watch: { abort: AbortController; handle: FeedWatch | undefined } = { abort, handle: undefined };
		this.#watch = watch;
		void run((ctx) => this.feed.view.watch(withAbortSignal(abort.signal, ctx))).then((watched) => {
			if (watched.kind === "failed") {
				if (!abort.signal.aborted) this.#fail(watched.error);
				return;
			}
			const handle = watched.value;
			if (abort.signal.aborted) {
				void handle.stop();
				return;
			}
			watch.handle = handle;
			// The watch can open with a newer value. Only the exact view already shown needs no second merge.
			const initial = handle.value;
			if (this.#state !== "ready" || initial !== this.#view) this.#merge(initial);
			// A failed value shows as failed (the rows held are no longer current); the watch keeps listening, and its
			// next value is current again.
			handle.start(async (call) => {
				if (abort.signal.aborted) return;
				if (call.kind === "value") this.#merge(call.value);
				else this.#fail(call.error);
			});
		});
	}

	/** Take the admitted view on opening or return. Leave absence and recovery after lost Read to the watch. */
	#firstView(): void {
		let value: unknown;
		try {
			value = this.feed.view.value;
		} catch (error) {
			// The grant can change before the follower commits, or the member may have no value yet.
			if (isChordError(error, "not_ready") || isChordError(error, "forbidden")) this.#state = "waiting";
			else this.#fail(error);
			return;
		}
		if (value === this.#view) return;
		// A changed view opens like the first: settle its live slices before publishing its rows.
		this.#state = "waiting";
		if (value !== null) this.#merge(value);
	}

	#fail(error: unknown): void {
		// Losing Read can reach the watch before the hold stops it. The hold shows unavailable; the model waits
		// for a fresh view if Read comes back, without offering Retry for an access change.
		const denied = isChordError(error, "forbidden");
		this.#state = denied ? "waiting" : "failed";
		this.#notify();
		if (!denied) reportError("transcript: the conversation's view", error);
	}

	#stopWatch(): void {
		const watch = this.#watch;
		this.#watch = undefined;
		watch?.abort.abort();
		void watch?.handle?.stop();
	}

	#unfollow(): void {
		this.#stopWatch();
		this.live.settle();
	}

	#merge(value: unknown): void {
		if (value === null) {
			if (this.#state !== "missing") {
				this.#state = "missing";
				this.#notify();
			}
			return;
		}
		const view = value as ConversationView;
		this.#view = view;
		const merged = this.#transcript.merge(view);
		this.live.set(view.docs);
		// Durable's document, which the view carries as plain JSON (`UsageState` of its `harness/usage.ts`).
		const ledger = view.docs["pi.usage"] as unknown as UsageLedger | undefined;
		const spent = ledger !== this.#ledger;
		this.#ledger = ledger;
		// A merge keeps where loading earlier entries stands (a load under way or failed stays so); the first view
		// with an earlier marker has more.
		const earlier = this.#earlier === "start" ? "more" : this.#earlier;
		if (this.#state === "ready") {
			if (!this.#take(merged.items, earlier) && spent) this.#notify();
			return;
		}
		// The live slices as of this value show with the rows: a part mounting at "ready" reads them, never a frame of
		// idle slices before them (arrivals would take a call already done as a new one).
		this.live.settle();
		this.#state = "ready";
		if (!this.#take(merged.items, earlier)) this.#notify();
	}

	/**
	 * The transcript's items now, after a page or a gap whose answer was `loaded`: a watch may have merged a newer value
	 * after the load's own items were taken (its continuation runs later), so the latest view is merged again, adding
	 * nothing, which answers the items as they are (one pass over them, as a merge costs).
	 */
	#current(loaded: readonly TranscriptItem[]): readonly TranscriptItem[] {
		return this.#view === undefined ? loaded : this.#transcript.merge(this.#view).items;
	}

	/**
	 * Takes the transcript's items after a merge or a load, `earlier` where loading earlier entries stands unless they
	 * reach the start: listeners hear of a change of the items or of `earlier`. Answers whether they did.
	 */
	#take(items: readonly TranscriptItem[], earlier: Earlier, bounded = false): boolean {
		const next = earlierOf(items, earlier);
		const sparse =
			items === this.#items && !bounded
				? this.#sparse
				: (bounded || this.#sparse) && items.some((item) => item.kind === "gap");
		if (items === this.#items && next === this.#earlier && sparse === this.#sparse) return false;
		this.#items = items;
		this.#earlier = next;
		this.#sparse = sparse;
		this.#notify();
		return true;
	}

	#notify(): void {
		for (const listener of this.#listeners) listener();
	}
}

/**
 * A lost Read cancels just the outstanding page. Catch it before the action turns errors into text, but after Durable
 * has rejected the load: an empty page would tell it the start was reached or the gap filled.
 */
function cancelDeniedPage(error: unknown): undefined {
	if (!isChordError(error, "forbidden")) throw error;
	return undefined;
}

/** A lower bound in the item list: gaps sit immediately after their lower bound in ID order. */
function holdsEntry(items: readonly TranscriptItem[], id: EntryId): boolean {
	let low = 0;
	let high = items.length;
	while (low < high) {
		const mid = Math.floor((low + high) / 2);
		const item = items[mid]!;
		const at = item.kind === "entry" ? item.entry.id : item.kind === "gap" ? item.after : 0;
		if (at < id) low = mid + 1;
		else high = mid;
	}
	const item = items[low];
	return item?.kind === "entry" && item.entry.id === id;
}

/** Where loading earlier entries stands for `items`: the start reached when nothing is earlier, else `held`. */
function earlierOf(items: readonly TranscriptItem[], held: Earlier): Earlier {
	return items[0]?.kind === "earlier" ? held : "start";
}

/**
 * The models of the feeds the page holds, one per feed, by its `view` (the reference's own member, one object for its
 * life, whatever snapshot of it a holder has; weak: a feed let go of takes its model along).
 */
export class ConversationModels {
	readonly #models = new WeakMap<FeedRef["view"], ConversationModel>();
	readonly #schedule: Schedule;

	constructor(schedule: Schedule) {
		this.#schedule = schedule;
	}

	/** `feed`'s model. */
	of(feed: FeedRef): ConversationModel {
		let model = this.#models.get(feed.view);
		if (model === undefined) {
			model = new ConversationModel(feed, this.#schedule);
			this.#models.set(feed.view, model);
		}
		return model;
	}
}

/** Durable's entry loader over the feed's `entries`: its pages newest last, Durable's in the query's order. */
function loaderOf(feed: FeedRef): EntryLoader {
	return async (query, limit, context) => {
		const order = query.order ?? "descending";
		const page = await feed.entries(
			{
				...(query.minEntryId === undefined ? {} : { minEntry: query.minEntryId }),
				...(query.maxEntryId === undefined ? {} : { maxEntry: query.maxEntryId }),
				order,
				limit: Math.min(limit, PAGE),
			},
			context,
		);
		const items = page.items as EntryRecord[];
		// A page's next is only asked whether it is there: the transcript's next load starts from what it holds.
		return { items: order === "descending" ? items.toReversed() : items, ...(page.more ? { next: {} } : {}) };
	};
}
