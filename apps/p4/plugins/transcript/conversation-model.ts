// What the page holds of one conversation, shared by every part that shows it (the transcript and the composer hold
// the same feed through `useHeld`, each with its snapshot of Read): Durable's `ConversationTranscript`, into which
// every view value is merged (entries never change once committed, so it only grows, and a merge that adds nothing
// keeps the previous items), its earlier pages and gaps loaded through the feed's `entries`, the conversation's spend
// ledger (Durable's `pi.usage`, changed only by the commits that record a response), and the live slices
// (`LiveStore`). Components subscribe to the items (a commit, a page) and the ledger, or to one live slice; nothing
// they hear of re-renders the others. One model per held feed, kept by the facet's `ConversationModels` while the feed
// lives; it follows the view while a part holding the feed follows it (`follow`: every part that shows the
// conversation, through `useConversationHold`, so a part listening to its items or a live slice alone is covered).
// Every call it makes (the watch, a page, a gap) goes through the `overlap` of the component that asked for it
// (`useAction`; they may be out together, none waits): the model has no context of its own.

import { type Context, reportError, withAbortSignal } from "@earendil-works/p4/v1";
import type { EntriesPage, EntriesQuery, ImageRef } from "@earendil-works/p4/v1/sessions";
import {
	type Action,
	ConversationTranscript,
	type ConversationView,
	type EntryLoader,
	type EntryRecord,
	type TranscriptItem,
} from "@earendil-works/p4/v1/web";
import type { UsageLedger } from "./conversation-figures.ts";
import { LiveStore, type Schedule } from "./live-store.ts";
import type { Gap } from "./rows.ts";

/** The parts of a feed the model uses (Read's): its view, one object for the reference's life, and two methods. */
export type FeedRef = {
	readonly view: { watch(context: Context): Promise<FeedWatch> };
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
 * What the model has: nothing yet, a conversation that isn't there, the view's watch failed or its latest value did
 * (until a value comes again, or it is followed again: Retry, the next first follower), or the conversation.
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
	#state: ModelState = "waiting";
	/**
	 * The gaps loading or whose last load failed, by their bounds (`gapKey`), not by item: a merge may hand out the same
	 * gap as a new item (across a hole in the entries' ids), and its row asks again for each. One load per gap at a time;
	 * a failed gap waits for `retryGap`, a press (a drawn gap would load again at once). Only gaps the items hold are
	 * kept: one that shrank or went is dropped at the next change of the items (`#keepGapsIn`), so there are never more
	 * than the gaps shown.
	 */
	readonly #gaps = new Map<string, GapLoad>();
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

	/** Whether the first view arrived, and whether it said the conversation isn't there (a key of no conversation). */
	state(): ModelState {
		return this.#state;
	}

	/** Where loading earlier entries stands. */
	earlier(): Earlier {
		return this.#earlier;
	}

	/** Whether `gap`'s last load failed. */
	gapFailed(gap: Gap): boolean {
		return this.#gaps.get(gapKey(gap))?.kind === "failed";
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
	 * Loads the page before the oldest entry held through `run` (one load at a time; none after a failure until
	 * `retryEarlier`).
	 */
	loadEarlier(run: Run): void {
		if (this.#earlier !== "more") return;
		this.#earlier = "loading";
		this.#notify();
		void run((ctx) => this.#transcript.loadEarlier(ctx)).then((loaded) => {
			if (loaded.kind === "done") return this.#take(this.#current(loaded.value.items), "more");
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

	/**
	 * Loads the next page of `gap` through `run`: none while a load of it is out (whatever item asks), none after a
	 * failure until `retryGap`.
	 */
	fillGap(gap: Gap, run: Run): void {
		const key = gapKey(gap);
		if (this.#gaps.has(key)) return;
		const load: GapLoad = { kind: "loading" };
		this.#gaps.set(key, load);
		void run((ctx) => this.#transcript.fillGap(gap, ctx)).then((filled) => {
			// Whether this is still the gap's load: one gone from the items meanwhile (filled by a value, shrunk) took
			// its load along.
			const current = this.#gaps.get(key) === load;
			if (filled.kind === "done") {
				if (current) this.#gaps.delete(key);
				this.#take(this.#current(filled.value.items), this.#earlier);
				return;
			}
			// A gap no longer shown records no failure: no row waits for its Retry.
			if (!current) return;
			this.#gaps.set(key, { kind: "failed" });
			this.#notify();
			reportError("transcript: a gap's entries", filled.error);
		});
	}

	/** Loads `gap` again through `run` after its load failed (the reader's Retry). */
	retryGap(gap: Gap, run: Run): void {
		if (!this.gapFailed(gap)) return;
		this.#gaps.delete(gapKey(gap));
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
		}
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
			this.#merge(handle.value);
			// A failed value shows as failed (the rows held are no longer current); the watch keeps listening, and its
			// next value is current again.
			handle.start(async (call) => {
				if (abort.signal.aborted) return;
				if (call.kind === "value") this.#merge(call.value);
				else this.#fail(call.error);
			});
		});
	}

	#fail(error: unknown): void {
		this.#state = "failed";
		this.#notify();
		reportError("transcript: the conversation's view", error);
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
		this.#keepGapsIn(merged.items);
		this.#items = merged.items;
		this.#earlier = earlierOf(merged.items, earlier);
		this.#notify();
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
	#take(items: readonly TranscriptItem[], earlier: Earlier): boolean {
		const next = earlierOf(items, earlier);
		if (items === this.#items && next === this.#earlier) return false;
		if (items !== this.#items) this.#keepGapsIn(items);
		this.#items = items;
		this.#earlier = next;
		this.#notify();
		return true;
	}

	/**
	 * Drops the loads and failures of gaps `items` no longer hold (filled, shrunk or gone), in one pass over the items:
	 * they stay as few as the gaps.
	 */
	#keepGapsIn(items: readonly TranscriptItem[]): void {
		if (this.#gaps.size === 0) return;
		const held = new Set<string>();
		for (const item of items) if (item.kind === "gap") held.add(gapKey(item));
		for (const key of this.#gaps.keys()) if (!held.has(key)) this.#gaps.delete(key);
	}

	#notify(): void {
		for (const listener of this.#listeners) listener();
	}
}

/** A gap's load: out, or failed (until Retry). One object per load, so a late answer knows it is still the current one. */
type GapLoad = { readonly kind: "loading" } | { readonly kind: "failed" };

/** A gap's key: its bounds, the same whatever item hands them out. */
function gapKey(gap: Gap): string {
	return `${gap.after}/${gap.upTo}`;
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
