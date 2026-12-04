// What the page holds of one conversation, shared by every part that shows it (the transcript and the composer hold
// the same feed through `useHeld`): Durable's `ConversationTranscript`, into which every view value is merged (entries
// never change once committed, so it only grows, and a merge that adds nothing keeps the previous items), its earlier
// pages and gaps loaded through the feed's `entries`, and the live slices (`LiveStore`). Components subscribe to the
// items (a commit, a page) or to one live slice; nothing they hear of re-renders the others. One model per held feed,
// kept by the facet's `ConversationModels` while the feed lives; it follows the view while something subscribes.

import { BACKGROUND_CONTEXT, type Context, reportError, withAbortSignal } from "@earendil-works/p4/v1";
import {
	ConversationTranscript,
	type ConversationView,
	type EntryLoader,
	type EntryRecord,
	type TranscriptItem,
} from "@earendil-works/p4/v1/web";
import type { EntriesPage, EntriesQuery, ImageRef } from "./contract.ts";
import { LiveStore, type Schedule } from "./live-store.ts";
import type { Gap } from "./rows.ts";
import { WriteOrder } from "./write-order.ts";

/** The parts of a feed's reference the model uses (granted Read). */
export type FeedRef = {
	readonly view: { watch(context: Context): Promise<FeedWatch> };
	entries(query: EntriesQuery, context: Context): Promise<EntriesPage>;
	image(ref: ImageRef, context: Context): Promise<Uint8Array>;
};

/** A watch of the feed's view, as the model starts and stops it. */
type FeedWatch = {
	readonly value: unknown;
	start(listener: (call: { kind: "value"; value: unknown } | { kind: "failed"; error: unknown }) => void): void;
	stop(): Promise<unknown>;
};

/** What the model has: nothing yet, a conversation that isn't there, or the conversation. */
export type ModelState = "waiting" | "missing" | "ready";

/** Where loading earlier entries stands: more to load, loading, or the conversation's start reached. */
export type Earlier = "more" | "loading" | "start";

/** One page of earlier entries or of a gap: as many as `entries` answers at most. */
const PAGE = 100;

/** One held conversation (see the file's head). */
export class ConversationModel {
	readonly live: LiveStore;
	readonly feed: FeedRef;
	/** The order its model picks and sends leave the page in, shared by every composer of it. */
	readonly writes = new WriteOrder();
	readonly #transcript: ConversationTranscript;
	#items: readonly TranscriptItem[] = [];
	#earlier: Earlier = "start";
	#state: ModelState = "waiting";
	readonly #listeners = new Set<() => void>();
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

	/** Whether the first view arrived, and whether it said the conversation isn't there (a key of no conversation). */
	state(): ModelState {
		return this.#state;
	}

	/** Where loading earlier entries stands. */
	earlier(): Earlier {
		return this.#earlier;
	}

	/**
	 * Calls `listener` when the items, `state` or `earlier` change; the first subscriber starts following the view. One
	 * function for the model's life (`useSyncExternalStore` subscribes again whenever its `subscribe` changes: a new one
	 * per render would let go of the view and follow it again after every render).
	 */
	readonly subscribe = (listener: () => void): (() => void) => {
		this.#listeners.add(listener);
		if (this.#listeners.size === 1) this.#follow();
		return () => {
			this.#listeners.delete(listener);
			if (this.#listeners.size === 0) this.#unfollow();
		};
	};

	/** Loads the page before the oldest entry held (one load at a time). */
	loadEarlier(): void {
		if (this.#earlier !== "more") return;
		this.#earlier = "loading";
		this.#notify();
		this.#transcript.loadEarlier(BACKGROUND_CONTEXT).then(
			(view) => this.#take(view.items),
			(error: unknown) => {
				this.#earlier = "more";
				this.#notify();
				reportError("transcript: earlier entries", error, BACKGROUND_CONTEXT);
			},
		);
	}

	/** Loads the next page of `gap`. */
	fillGap(gap: Gap): void {
		this.#transcript.fillGap(gap, BACKGROUND_CONTEXT).then(
			(view) => this.#take(view.items),
			(error: unknown) => reportError("transcript: a gap's entries", error, BACKGROUND_CONTEXT),
		);
	}

	#follow(): void {
		const abort = new AbortController();
		const watch: { abort: AbortController; handle: FeedWatch | undefined } = { abort, handle: undefined };
		this.#watch = watch;
		this.feed.view.watch(withAbortSignal(abort.signal, BACKGROUND_CONTEXT)).then(
			(handle) => {
				if (abort.signal.aborted) {
					void handle.stop();
					return;
				}
				watch.handle = handle;
				this.#merge(handle.value);
				handle.start((call) => {
					if (call.kind === "value") this.#merge(call.value);
				});
			},
			(error: unknown) => {
				if (!abort.signal.aborted) reportError("transcript: the conversation's view", error, BACKGROUND_CONTEXT);
			},
		);
	}

	#unfollow(): void {
		const watch = this.#watch;
		this.#watch = undefined;
		watch?.abort.abort();
		void watch?.handle?.stop();
		this.live.close();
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
		const merged = this.#transcript.merge(view);
		this.live.set(view.docs);
		if (this.#state === "ready") {
			this.#take(merged.items);
			return;
		}
		this.#state = "ready";
		this.#items = merged.items;
		this.#earlier = earlierOf(merged.items, "more");
		this.#notify();
	}

	/** Takes the transcript's items after a merge or a load: listeners hear of a change of the items or of `earlier`. */
	#take(items: readonly TranscriptItem[]): void {
		// A merge while earlier entries load keeps "loading"; the load's own items end it.
		const earlier = earlierOf(items, items === this.#items && this.#earlier === "loading" ? "loading" : "more");
		if (items === this.#items && earlier === this.#earlier) return;
		this.#items = items;
		this.#earlier = earlier;
		this.#notify();
	}

	#notify(): void {
		for (const listener of this.#listeners) listener();
	}
}

/** Where loading earlier entries stands for `items`: the start reached when nothing is earlier, else `held`. */
function earlierOf(items: readonly TranscriptItem[], held: "more" | "loading"): Earlier {
	return items[0]?.kind === "earlier" ? held : "start";
}

/** The models of the feeds the page holds, one per feed (weak: a feed let go of takes its model along). */
export class ConversationModels {
	readonly #models = new WeakMap<FeedRef, ConversationModel>();
	readonly #schedule: Schedule;

	constructor(schedule: Schedule) {
		this.#schedule = schedule;
	}

	/** `feed`'s model. */
	of(feed: FeedRef): ConversationModel {
		let model = this.#models.get(feed);
		if (model === undefined) {
			model = new ConversationModel(feed, this.#schedule);
			this.#models.set(feed, model);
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
				...(query.minEntryId === undefined ? {} : { minEntryId: query.minEntryId }),
				...(query.maxEntryId === undefined ? {} : { maxEntryId: query.maxEntryId }),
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
