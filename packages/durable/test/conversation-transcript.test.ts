// Tests for `ConversationTranscript`, the client-side layer that merges view windows into one transcript (#11327).
import type { Context } from "@earendil-works/chord/context";
import {
	type Conversation,
	ConversationTranscript,
	type ConversationView,
	type ConversationWindow,
	type Cursor,
	type EntryId,
	type EntryLoader,
	type EntryRecord,
	MemoryStorage,
	type TranscriptItem,
	type TranscriptView,
} from "@earendil-works/pi-durable";
import { describe, expect, it } from "vitest";
import { allEntries, chatSetup, openChat } from "./chat-support.ts";
import { context, onValue } from "./session-support.ts";
import { deferred } from "./task-support.ts";

const CONVERSATION = { id: 1 } as unknown as ConversationView["conversation"];

/** Entries with IDs that have holes: every third ID is missing. */
function transcript(count: number): EntryRecord[] {
	const entries: EntryRecord[] = [];
	for (let id = 1; entries.length < count; id++) {
		if (id % 3 !== 0) entries.push({ id, conversationId: CONVERSATION.id, kind: "note" } as unknown as EntryRecord);
	}
	return entries;
}

/** A loader over `entries` with `Conversation.entries()` semantics, counting its calls and keeping their queries. */
function loader(
	entries: readonly EntryRecord[],
): EntryLoader & { calls: number; queries: Parameters<EntryLoader>[0][] } {
	const load = async (query: Parameters<EntryLoader>[0], limit: number) => {
		load.calls++;
		load.queries.push(query);
		const matching = entries.filter(
			(entry) =>
				(query.minEntryId === undefined || entry.id >= query.minEntryId) &&
				(query.maxEntryId === undefined || entry.id <= query.maxEntryId),
		);
		const ordered = query.order === "ascending" ? matching : [...matching].reverse();
		const items = ordered.slice(0, limit);
		return { items, ...(ordered.length > limit ? { next: "more" as unknown as Cursor } : {}) };
	};
	load.calls = 0;
	load.queries = [] as Parameters<EntryLoader>[0][];
	return load;
}

/** The view of a window: `entries` with the entry before them in `all`. */
function windowOf(
	all: readonly EntryRecord[],
	first: number,
	last: number,
	docs: ConversationView["docs"] = {},
): ConversationView {
	const before = all[first - 1]?.id;
	return {
		conversation: CONVERSATION,
		entries: all.slice(first, last + 1),
		...(before === undefined ? {} : { before }),
		docs,
	};
}

/** Items as a compact list: entry IDs, `gap after..upTo`, and `earlier`. */
function shape(view: TranscriptView): (number | string)[] {
	return view.items.map((item) =>
		item.kind === "entry" ? item.entry.id : item.kind === "gap" ? `gap ${item.after}..${item.upTo}` : "earlier",
	);
}

const idsOf = (entries: readonly EntryRecord[]) => entries.map((entry) => entry.id);

/** Entries of these IDs. */
const notes = (...ids: number[]) =>
	ids.map((id) => ({ id, conversationId: CONVERSATION.id, kind: "note" }) as unknown as EntryRecord);

const DOCS = {};

/** The view of a window: entries of `ids` after `before` (none: the window starts the transcript). */
const windowAt = (before: number | undefined, ...ids: number[]): ConversationView => ({
	conversation: CONVERSATION,
	entries: notes(...ids),
	...(before === undefined ? {} : { before: before as EntryId }),
	docs: DOCS,
});

/** A loader over `entries` whose loads wait for `gate`. */
function gated(entries: readonly EntryRecord[], gate: Promise<void>): EntryLoader & { queries: unknown[] } {
	const inner = loader(entries);
	const load = async (query: Parameters<EntryLoader>[0], limit: number, callContext: Context) => {
		load.queries.push(query);
		await gate;
		return inner(query, limit, callContext);
	};
	load.queries = [] as unknown[];
	return load;
}
const gapOf = (view: TranscriptView) =>
	view.items.find((item): item is Extract<TranscriptItem, { kind: "gap" }> => item.kind === "gap")!;

describe("ConversationTranscript", () => {
	it("shows a first window under an `earlier` marker, or alone when it starts the transcript", () => {
		const all = transcript(20);
		const later = new ConversationTranscript(loader(all));
		expect(shape(later.merge(windowOf(all, 15, 19)))).toEqual(["earlier", ...idsOf(all.slice(15))]);
		expect(later.newest).toBe(all[19]!.id);
		const whole = new ConversationTranscript(loader(all));
		expect(shape(whole.merge(windowOf(all, 0, 19)))).toEqual(idsOf(all));
	});

	it("appends, keeps entries the window dropped, and returns the same items when nothing is added", () => {
		const all = transcript(30);
		const helper = new ConversationTranscript(loader(all));
		const docsA = { a: { n: 1 } };
		const first = helper.merge(windowOf(all, 10, 19, docsA));
		const grown = helper.merge(windowOf(all, 10, 21, docsA));
		expect(shape(grown)).toEqual(["earlier", ...idsOf(all.slice(10, 22))]);
		// The window dropped its oldest; the transcript keeps them.
		const spliced = helper.merge(windowOf(all, 18, 21, docsA));
		expect(spliced.items).toBe(grown.items);
		expect(spliced).toBe(grown);
		// A docs-only change: a new view, the same items.
		const docs = { a: { n: 2 } };
		const streamed = helper.merge({ ...windowOf(all, 18, 21), docs });
		expect(streamed).not.toBe(grown);
		expect(streamed.items).toBe(grown.items);
		expect(streamed.docs).toBe(docs);
		expect(first.items).not.toBe(grown.items);
	});

	it("opens a gap when a window does not continue the transcript, and fills it page by page", async () => {
		const all = transcript(200);
		const load = loader(all);
		const helper = new ConversationTranscript(load, { pageSize: 50 });
		helper.merge(windowOf(all, 150, 159));
		// A stall: the next window starts well past the newest entry held.
		const stalled = helper.merge(windowOf(all, 190, 199));
		const gap = gapOf(stalled);
		expect(gap).toEqual({ kind: "gap", after: all[159]!.id, upTo: all[190]!.id });
		expect(shape(stalled)).toEqual([
			"earlier",
			...idsOf(all.slice(150, 160)),
			`gap ${all[159]!.id}..${all[190]!.id}`,
			...idsOf(all.slice(190)),
		]);
		// 30 entries are missing; one page loads them all and closes the gap.
		const filled = await helper.fillGap(gap, context);
		expect(shape(filled)).toEqual(["earlier", ...idsOf(all.slice(150))]);
		expect(load.calls).toBe(1);
	});

	it("shrinks a gap from its start while more than a page is missing", async () => {
		const all = transcript(200);
		const helper = new ConversationTranscript(loader(all), { pageSize: 10 });
		helper.merge(windowOf(all, 100, 109));
		let view = helper.merge(windowOf(all, 190, 199));
		view = await helper.fillGap(gapOf(view), context);
		expect(gapOf(view)).toEqual({ kind: "gap", after: all[119]!.id, upTo: all[190]!.id });
		while (view.items.some((item) => item.kind === "gap")) view = await helper.fillGap(gapOf(view), context);
		expect(shape(view)).toEqual(["earlier", ...idsOf(all.slice(100))]);
	});

	it("loads earlier pages until the start, then drops the marker", async () => {
		const all = transcript(45);
		const load = loader(all);
		const helper = new ConversationTranscript(load, { pageSize: 20 });
		helper.merge(windowOf(all, 40, 44));
		let view = await helper.loadEarlier(context);
		expect(shape(view)).toEqual(["earlier", ...idsOf(all.slice(20))]);
		// A page without a next cursor reaches the start.
		view = await helper.loadEarlier(context);
		expect(shape(view)).toEqual(idsOf(all));
		const calls = load.calls;
		expect(await helper.loadEarlier(context)).toBe(view);
		expect(load.calls).toBe(calls);
	});

	it("shares one load between concurrent calls of loadEarlier, and of fillGap for one gap", async () => {
		const all = transcript(100);
		const inner = loader(all);
		const gate = deferred();
		const load: EntryLoader = async (query, limit, callContext) => {
			await gate.promise;
			return inner(query, limit, callContext);
		};
		const helper = new ConversationTranscript(load);
		helper.merge(windowOf(all, 40, 49));
		const stalled = helper.merge(windowOf(all, 90, 99));
		const earlier = [helper.loadEarlier(context), helper.loadEarlier(context)];
		const fills = [helper.fillGap(gapOf(stalled), context), helper.fillGap(gapOf(stalled), context)];
		expect(earlier[0]).toBe(earlier[1]);
		expect(fills[0]).toBe(fills[1]);
		gate.resolve();
		await Promise.all([...earlier, ...fills]);
		expect(inner.calls).toBe(2);
		expect(shape(await helper.loadEarlier(context))).toEqual(idsOf(all));
	});

	it("resumes after `newest`: an empty window right after it adds nothing; one past it opens a gap", () => {
		const all = transcript(30);
		const helper = new ConversationTranscript(loader(all));
		const view = helper.merge(windowOf(all, 10, 19));
		const resumed: ConversationView = { conversation: CONVERSATION, entries: [], before: helper.newest!, docs: {} };
		expect(helper.merge(resumed).items).toBe(view.items);
		// A window that is empty but starts past `newest`: the entries up to its `before` are missing.
		const past = helper.merge({ ...resumed, before: all[25]!.id });
		expect(shape(past).at(-1)).toBe(`gap ${all[19]!.id}..${all[25]!.id + 1}`);
		expect(helper.newest).toBe(all[25]!.id);
		// The next window continues it.
		expect(shape(helper.merge(windowOf(all, 26, 27))).slice(-3)).toEqual([
			`gap ${all[19]!.id}..${all[25]!.id + 1}`,
			all[26]!.id,
			all[27]!.id,
		]);
	});

	it("fills a gap from a window that covers it", () => {
		const all = transcript(100);
		const helper = new ConversationTranscript(loader(all));
		helper.merge(windowOf(all, 40, 49));
		helper.merge(windowOf(all, 90, 99));
		// A wider window, such as a new watch with a larger `max`, covers the second half of the gap.
		const view = helper.merge(windowOf(all, 70, 99));
		expect(shape(view)).toEqual([
			"earlier",
			...idsOf(all.slice(40, 50)),
			`gap ${all[49]!.id}..${all[70]!.id}`,
			...idsOf(all.slice(70)),
		]);
	});

	it("rejects loadEarlier before the first merge and returns the view for a gap that is gone", async () => {
		const all = transcript(10);
		const helper = new ConversationTranscript(loader(all));
		await expect(helper.loadEarlier(context)).rejects.toThrow("merge a view first");
		const view = helper.merge(windowOf(all, 0, 9));
		const stale = { kind: "gap", after: 1 as EntryId, upTo: 2 as EntryId } as const;
		expect(await helper.fillGap(stale, context)).toBe(view);
	});
});

describe("ConversationTranscript loads", () => {
	it("retries a load whose loader threw synchronously, for loadEarlier and fillGap", async () => {
		const all = transcript(100);
		const inner = loader(all);
		let offline = true;
		let calls = 0;
		const load: EntryLoader = (query, limit, callContext) => {
			calls++;
			// An adapter that checks its connection before it returns a promise.
			if (offline) throw new Error("temporarily offline");
			return inner(query, limit, callContext);
		};
		const helper = new ConversationTranscript(load);
		helper.merge(windowOf(all, 40, 49));
		const stalled = helper.merge(windowOf(all, 90, 99));
		await expect(helper.loadEarlier(context)).rejects.toThrow("temporarily offline");
		await expect(helper.fillGap(gapOf(stalled), context)).rejects.toThrow("temporarily offline");
		offline = false;
		expect(shape(await helper.loadEarlier(context))).toEqual([
			...idsOf(all.slice(0, 50)),
			`gap ${all[49]!.id}..${all[90]!.id}`,
			...idsOf(all.slice(90)),
		]);
		expect(shape(await helper.fillGap(gapOf(stalled), context))).toEqual(idsOf(all));
		expect(calls).toBe(4);
	});

	it("retries a load that rejected", async () => {
		const all = transcript(30);
		const inner = loader(all);
		let fail = true;
		const load: EntryLoader = async (query, limit, callContext) => {
			if (fail) throw new Error("timeout");
			return inner(query, limit, callContext);
		};
		const helper = new ConversationTranscript(load);
		helper.merge(windowOf(all, 20, 29));
		await expect(helper.loadEarlier(context)).rejects.toThrow("timeout");
		fail = false;
		expect(shape(await helper.loadEarlier(context))).toEqual(idsOf(all));
	});

	it("keeps one gap for an empty window whose `before` lies inside it", () => {
		const all = transcript(100);
		const helper = new ConversationTranscript(loader(all));
		helper.merge(windowOf(all, 40, 49));
		const before = helper.merge(windowOf(all, 90, 99));
		const view = helper.merge({ conversation: CONVERSATION, entries: [], before: all[65]!.id, docs: before.docs });
		expect(view.items).toBe(before.items);
		expect(view.items.filter((item) => item.kind === "gap")).toHaveLength(1);
	});

	it("shares one load between a stale gap descriptor and the gap it shrank into", async () => {
		const all = transcript(100);
		const inner = loader(all);
		const gate = deferred();
		const load: EntryLoader = async (query, limit, callContext) => {
			await gate.promise;
			return inner(query, limit, callContext);
		};
		const helper = new ConversationTranscript(load, { pageSize: 10 });
		helper.merge(windowOf(all, 10, 19));
		const stale = gapOf(helper.merge(windowOf(all, 90, 99)));
		gate.resolve();
		const current = gapOf(await helper.fillGap(stale, context));
		expect(current).not.toEqual(stale);
		const loads = inner.calls;
		const [a, b] = [helper.fillGap(stale, context), helper.fillGap(current, context)];
		expect(a).toBe(b);
		await a;
		expect(inner.calls).toBe(loads + 1);
	});

	it("treats an empty page with a next cursor as the end of the range", async () => {
		const all = transcript(60);
		// A remote loader that always returns a cursor.
		const inner = loader(all);
		const load: EntryLoader = async (query, limit, callContext) => ({
			...(await inner(query, limit, callContext)),
			next: "more" as unknown as Cursor,
		});
		const helper = new ConversationTranscript(load, { pageSize: 100 });
		helper.merge(windowOf(all, 10, 19));
		let view = helper.merge(windowOf(all, 40, 49));
		view = await helper.fillGap(gapOf(view), context);
		// The first page held every missing entry; the next one is empty and closes the gap.
		view = await helper.fillGap(gapOf(view), context);
		expect(gapOf(view)).toBeUndefined();
		await helper.loadEarlier(context);
		view = await helper.loadEarlier(context);
		expect(shape(view)).toEqual(idsOf(all.slice(0, 50)));
	});

	it("resumes with `resume`: undefined before a merge, `{}` for an empty transcript, `{ from }` after the newest", () => {
		const all = transcript(30);
		const helper = new ConversationTranscript(loader(all));
		expect(helper.resume).toBeUndefined();
		helper.merge({ conversation: CONVERSATION, entries: [], docs: {} });
		expect(helper.resume).toEqual({});
		helper.merge(windowOf(all, 0, 9));
		expect(helper.resume).toEqual({ from: all[9]!.id + 1 });
	});
});

describe("ConversationTranscript identity", () => {
	/** Entries 1 to 103 and 105 to 154: 104 belongs to another conversation. */
	const sparse = Array.from({ length: 154 }, (_, index) => index + 1)
		.filter((id) => id !== 104)
		.map((id) => ({ id, conversationId: CONVERSATION.id, kind: "note" }) as unknown as EntryRecord);
	const docs = {};
	/** The window of entries `first` to `last` by ID, `before` the one before it. */
	const window = (before: number, first: number, last: number, windowDocs: ConversationView["docs"] = docs) => ({
		conversation: CONVERSATION,
		entries: sparse.filter((entry) => entry.id >= first && entry.id <= last),
		before: before as EntryId,
		docs: windowDocs,
	});

	it("keeps a gap's item when a range across a hole in the IDs leaves its bounds", async () => {
		const helper = new ConversationTranscript(loader(sparse));
		helper.merge(window(1, 2, 51));
		// After a stall: the window's `before` (103) lies in the gap, whose last missing ID (104) is not this conversation's.
		const stalled = helper.merge(window(103, 105, 154));
		const gap = gapOf(stalled);
		expect(gap).toEqual({ kind: "gap", after: 51, upTo: 105 });
		// The same window again: nothing changes.
		expect(helper.merge(window(103, 105, 154))).toBe(stalled);
		// A docs-only value: a new view, the same items.
		const streamed = helper.merge(window(103, 105, 154, { "pi.live": {} }));
		expect(streamed).not.toBe(stalled);
		expect(streamed.items).toBe(stalled.items);
		// The page before the oldest entry (1) reaches the start: new items, the same gap item.
		const earlier = await helper.loadEarlier(context);
		expect(shape(earlier)).toEqual([1, ...idsOf(sparse.slice(1, 51)), "gap 51..105", ...idsOf(sparse.slice(103))]);
		expect(gapOf(earlier)).toBe(gap);
		// The latest window merged again, as a client does after a page: it adds nothing.
		expect(helper.merge(window(103, 105, 154, { "pi.live": {} })).items).toBe(earlier.items);
	});

	it("keeps the items when a range starts below the oldest known ID across a hole, and moves that start", async () => {
		const all = transcript(20);
		const helper = new ConversationTranscript(loader(all), { pageSize: 8 });
		helper.merge({ ...windowOf(all, 10, 19), docs });
		// A page whose oldest entry (4) follows a hole (3): the known range starts after 3.
		const loaded = await helper.loadEarlier(context);
		expect(shape(loaded)).toEqual(["earlier", ...idsOf(all.slice(2))]);
		// A window starting at 4 has `before` 2: it starts lower, across the hole, and adds nothing.
		expect(helper.merge({ ...windowOf(all, 2, 19), docs })).toBe(loaded);
		// The start moved to 2: a window of the first two entries continues it, without a gap.
		const start = helper.merge({ ...windowOf(all, 0, 1), docs });
		expect(shape(start)).toEqual(idsOf(all));
	});

	it("keeps the items of a transcript without entries when an empty window's `before` moves", () => {
		const helper = new ConversationTranscript(loader([]));
		const first = helper.merge({ conversation: CONVERSATION, entries: [], before: 5 as EntryId, docs });
		expect(shape(first)).toEqual(["earlier"]);
		expect(helper.merge({ conversation: CONVERSATION, entries: [], before: 7 as EntryId, docs })).toBe(first);
		expect(helper.newest).toBe(7);
	});
});

describe("ConversationTranscript gaps", () => {
	it("takes an empty window at or before `newest` as nothing: it may be an older value", async () => {
		const load = loader(notes(7, 8, 9));
		const helper = new ConversationTranscript(load, { pageSize: 1 });
		const view = helper.merge(windowAt(9));
		// An older empty value replayed: entries reached only 8 then.
		expect(helper.merge(windowAt(8))).toBe(view);
		expect(shape(view)).toEqual(["earlier"]);
		// The earlier pages come in order, before nothing: no gap stands for an entry above them.
		expect(shape(await helper.loadEarlier(context))).toEqual(["earlier", 9]);
		expect(shape(await helper.loadEarlier(context))).toEqual(["earlier", 8, 9]);
		expect(shape(await helper.loadEarlier(context))).toEqual([7, 8, 9]);
	});

	it("keeps the earlier marker after an empty window without `before`, as of a replica with no entries yet", async () => {
		const helper = new ConversationTranscript(loader(notes(1, 2, 3)));
		const view = helper.merge(windowAt(2, 3));
		expect(helper.merge(windowAt(undefined))).toBe(view);
		expect(shape(await helper.loadEarlier(context))).toEqual([1, 2, 3]);
	});

	it("keeps one gap per run of missing entries: a window past a gap that ends at `newest` widens it", () => {
		const helper = new ConversationTranscript(loader([]));
		helper.merge(windowAt(4, 5, 6));
		helper.merge(windowAt(10));
		expect(shape(helper.merge(windowAt(20)))).toEqual(["earlier", 5, 6, "gap 6..21"]);
		expect(shape(helper.merge(windowAt(30, 31)))).toEqual(["earlier", 5, 6, "gap 6..31", 31]);
		// A window that continues the gap's last entry: the entries after it are appended, the gap stays.
		const other = new ConversationTranscript(loader([]));
		other.merge(windowAt(4, 5, 6));
		other.merge(windowAt(10));
		other.merge(windowAt(20));
		expect(shape(other.merge(windowAt(20, 21, 22)))).toEqual(["earlier", 5, 6, "gap 6..21", 21, 22]);
	});

	it("opens a gap of its own after a held entry, and a stale descriptor never loads a neighbouring gap", async () => {
		const load = loader(notes(1, 2, 3, 4, 5, 6, 7, 8, 9));
		const helper = new ConversationTranscript(load);
		helper.merge(windowAt(undefined, 1));
		const stale = gapOf(helper.merge(windowAt(3)));
		// The run of missing entries grows past the window's `before` (5): one gap; past the held 6 a second one opens.
		expect(shape(helper.merge(windowAt(5, 6)))).toEqual([1, "gap 1..6", 6]);
		expect(shape(helper.merge(windowAt(8, 9)))).toEqual([1, "gap 1..6", 6, "gap 6..9", 9]);
		const filled = await helper.fillGap(stale, context);
		expect(shape(filled)).toEqual([1, 2, 3, 4, 5, 6, "gap 6..9", 9]);
		expect(await helper.fillGap(stale, context)).toBe(filled);
		expect(load.queries).toEqual([{ minEntryId: 2, maxEntryId: 5, order: "ascending" }]);
	});

	it("loads a stale descriptor of a gap since filled no more", async () => {
		const load = loader(notes(1, 2, 3));
		const helper = new ConversationTranscript(load);
		helper.merge(windowAt(undefined, 1));
		const first = gapOf(helper.merge(windowAt(2)));
		expect(shape(helper.merge(windowAt(3)))).toEqual([1, "gap 1..4"]);
		const filled = await helper.fillGap(first, context);
		expect(shape(filled)).toEqual([1, 2, 3]);
		expect(await helper.fillGap(first, context)).toBe(filled);
		expect(load.calls).toBe(1);
	});

	it("closes a gap over an ID hole when a window shows the last entry missing", () => {
		const helper = new ConversationTranscript(loader([]));
		helper.merge(windowAt(undefined, 1));
		// 3 is no entry: the window's `before` says 2 is the last one before 4.
		expect(shape(helper.merge(windowAt(2, 4)))).toEqual([1, "gap 1..4", 4]);
		const filled = helper.merge(windowAt(1, 2));
		expect(shape(filled)).toEqual([1, 2, 4]);
		expect(helper.merge(windowAt(2, 4)).items).toBe(filled.items);
	});

	it("leaves no gap of IDs a window showed hold none when a page completes after it", async () => {
		const gate = deferred();
		const all = notes(9, 10, 11, 19, 20);
		const helper = new ConversationTranscript(gated(all, gate.promise), { pageSize: 2 });
		helper.merge(windowAt(undefined, 9));
		const gap = gapOf(helper.merge(windowAt(19, 20)));
		const loading = helper.fillGap(gap, context);
		// A wider window: 11 is the entry before 19.
		expect(shape(helper.merge(windowAt(11, 19, 20)))).toEqual([9, "gap 9..19", 19, 20]);
		gate.resolve();
		// The page (10, 11) has a next cursor, as 19 was in its query; nothing is missing after it.
		const filled = await loading;
		expect(shape(filled)).toEqual([9, 10, 11, 19, 20]);
		expect(helper.merge(windowAt(11, 19, 20)).items).toBe(filled.items);
	});

	it("keeps an unproven gap below a descending page until a window shows the IDs between hold none", async () => {
		const helper = new ConversationTranscript(loader(notes(1, 2, 4, 5)), { pageSize: 1 });
		helper.merge(windowAt(4, 5));
		expect(shape(await helper.loadEarlier(context))).toEqual(["earlier", 4, 5]);
		// Entries 1 and 2, from a window older than the page: 3 may be an entry.
		expect(shape(helper.merge(windowAt(undefined, 1, 2)))).toEqual([1, 2, "gap 2..4", 4, 5]);
		expect(shape(helper.merge(windowAt(2, 4, 5)))).toEqual([1, 2, 4, 5]);
	});

	it("places an earlier page that completes after a later empty window moved `before`", async () => {
		const helper = new ConversationTranscript(loader(notes(1, 2, 4, 5)), { pageSize: 1 });
		helper.merge(windowAt(2));
		const loading = helper.loadEarlier(context);
		helper.merge(windowAt(5));
		expect(shape(await loading)).toEqual(["earlier", 2, "gap 2..6"]);
	});

	it("shares one load between a stale and the current descriptor while a window shrinks the gap from above", async () => {
		const gate = deferred();
		const load = gated(notes(1, 2, 3, 4), gate.promise);
		const helper = new ConversationTranscript(load);
		helper.merge(windowAt(undefined, 1));
		const first = gapOf(helper.merge(windowAt(3, 4)));
		const a = helper.fillGap(first, context);
		const shrunk = gapOf(helper.merge(windowAt(2, 3, 4)));
		expect(shrunk).toEqual({ kind: "gap", after: 1, upTo: 3 });
		const [b, c] = [helper.fillGap(first, context), helper.fillGap(shrunk, context)];
		expect(b).toBe(a);
		expect(c).toBe(a);
		gate.resolve();
		expect(shape(await a)).toEqual([1, 2, 3, 4]);
		expect(load.queries).toEqual([{ minEntryId: 2, maxEntryId: 3, order: "ascending" }]);
	});

	it("learns a gap misses fewer IDs without replacing its item, and fills it up to the last one it may miss", async () => {
		const load = loader(notes(13, 14, 16, 17));
		const helper = new ConversationTranscript(load, { pageSize: 1 });
		helper.merge(windowAt(16, 17));
		// The page before 17 holds 16 and has more: 15 may be an entry.
		expect(shape(await helper.loadEarlier(context))).toEqual(["earlier", 16, 17]);
		// An older window: entries from the start up to 13; 14 and 15 may be missing.
		const old = helper.merge(windowAt(undefined, 13));
		expect(shape(old)).toEqual([13, "gap 13..16", 16, 17]);
		// A window whose `before` is 14: 15 is no entry. Nothing shown changes.
		const refined = helper.merge(windowAt(14, 16, 17));
		expect(refined).toBe(old);
		expect(gapOf(refined)).toBe(gapOf(old));
		expect(shape(await helper.fillGap(gapOf(refined), context))).toEqual([13, 14, 16, 17]);
		expect(load.queries.at(-1)).toEqual({ minEntryId: 14, maxEntryId: 14, order: "ascending" });
	});

	it("loads nothing for a descriptor that reaches only IDs a window showed hold none", async () => {
		const load = loader(notes(1, 2, 3, 4, 5, 10));
		const helper = new ConversationTranscript(load);
		helper.merge(windowAt(undefined, 1));
		// 5 is the entry before 10: 2 to 5 may be missing, 6 to 9 are no entries.
		const view = helper.merge(windowAt(5, 10));
		expect(shape(view)).toEqual([1, "gap 1..10", 10]);
		const stale = { kind: "gap", after: 6 as EntryId, upTo: 10 as EntryId } as const;
		expect(await helper.fillGap(stale, context)).toBe(view);
		expect(load.calls).toBe(0);
	});

	it("shares the load under way with the gap widened past it; what the page leaves loads next", async () => {
		const gate = deferred();
		const load = gated(notes(1, 2, 3, 4, 5), gate.promise);
		const helper = new ConversationTranscript(load, { pageSize: 2 });
		helper.merge(windowAt(undefined, 1));
		const first = gapOf(helper.merge(windowAt(3)));
		const loading = helper.fillGap(first, context);
		const widened = gapOf(helper.merge(windowAt(5)));
		expect(widened).toEqual({ kind: "gap", after: 1, upTo: 6 });
		expect(helper.fillGap(widened, context)).toBe(loading);
		gate.resolve();
		expect(shape(await loading)).toEqual([1, 2, 3, "gap 3..6"]);
		expect(shape(await helper.fillGap(widened, context))).toEqual([1, 2, 3, 4, 5]);
		expect(load.queries).toEqual([
			{ minEntryId: 2, maxEntryId: 3, order: "ascending" },
			{ minEntryId: 4, maxEntryId: 5, order: "ascending" },
		]);
	});

	for (const outcome of ["resolves", "rejects"] as const) {
		it(`shares the load under way across a widening and a shrink back; when it ${outcome}`, async () => {
			const gate = deferred();
			const load = gated(notes(1, 2, 3, 4, 5), gate.promise);
			const helper = new ConversationTranscript(load);
			helper.merge(windowAt(undefined, 1));
			const first = gapOf(helper.merge(windowAt(3)));
			const loading = helper.fillGap(first, context);
			const widened = gapOf(helper.merge(windowAt(5)));
			expect(helper.fillGap(widened, context)).toBe(loading);
			// A window of 4 and 5 after 3: the gap misses 2 and 3 again.
			const shrunk = gapOf(helper.merge(windowAt(3, 4, 5)));
			expect(shrunk).toEqual({ kind: "gap", after: 1, upTo: 4 });
			expect([helper.fillGap(first, context), helper.fillGap(shrunk, context)]).toEqual([loading, loading]);
			if (outcome === "resolves") {
				gate.resolve();
				// The one page closes the gap.
				expect(shape(await loading)).toEqual([1, 2, 3, 4, 5]);
				expect(load.queries).toHaveLength(1);
				return;
			}
			gate.reject(new Error("offline"));
			await expect(loading).rejects.toThrow("offline");
			// Released: the next ask loads the gap as it is now.
			const again = helper.fillGap(shrunk, context);
			expect(again).not.toBe(loading);
			await expect(again).rejects.toThrow("offline");
			expect(load.queries).toEqual([
				{ minEntryId: 2, maxEntryId: 3, order: "ascending" },
				{ minEntryId: 2, maxEntryId: 3, order: "ascending" },
			]);
		});
	}

	for (const order of ["in order", "in reverse"] as const) {
		it(`loads a gap whose start moved on its own; both loads settle ${order}`, async () => {
			const gates: PromiseWithResolvers<void>[] = [];
			const queries: unknown[] = [];
			const inner = loader(notes(1, 2, 3, 4, 5));
			const helper = new ConversationTranscript(
				async (query, limit, callContext) => {
					const gate = Promise.withResolvers<void>();
					gates.push(gate);
					queries.push(query);
					await gate.promise;
					return inner(query, limit, callContext);
				},
				{ pageSize: 1 },
			);
			helper.merge(windowAt(undefined, 1));
			const first = gapOf(helper.merge(windowAt(3)));
			const loading = helper.fillGap(first, context);
			// A window of 2: the gap starts after 2 now. The page under way brings only 2, so 3 loads on its own.
			const moved = gapOf(helper.merge(windowAt(1, 2)));
			expect(moved).toEqual({ kind: "gap", after: 2, upTo: 4 });
			const own = helper.fillGap(moved, context);
			expect(own).not.toBe(loading);
			// Both loaders start a microtask after their call.
			for (let tick = 0; tick < 10 && gates.length < 2; tick++) await Promise.resolve();
			expect(queries).toEqual([
				{ minEntryId: 2, maxEntryId: 3, order: "ascending" },
				{ minEntryId: 3, maxEntryId: 3, order: "ascending" },
			]);
			const [a, b] = order === "in order" ? [0, 1] : [1, 0];
			gates[a]!.resolve();
			await (a === 0 ? loading : own);
			gates[b]!.resolve();
			await (b === 0 ? loading : own);
			expect(shape(helper.merge(windowAt(1, 2)))).toEqual([1, 2, 3]);
		});
	}

	it("loads gaps of separate starts independently, and again after a load rejected", async () => {
		let fail = true;
		const inner = loader(notes(1, 2, 3, 4, 5));
		const load: EntryLoader = async (query, limit, callContext) => {
			if (fail) throw new Error("offline");
			return inner(query, limit, callContext);
		};
		const helper = new ConversationTranscript(load);
		helper.merge(windowAt(undefined, 1));
		helper.merge(windowAt(2, 3));
		const view = helper.merge(windowAt(4, 5));
		const [low, high] = view.items.filter((item) => item.kind === "gap");
		const loads = [helper.fillGap(low!, context), helper.fillGap(high!, context)];
		expect(loads[0]).not.toBe(loads[1]);
		await expect(loads[0]).rejects.toThrow("offline");
		await expect(loads[1]).rejects.toThrow("offline");
		fail = false;
		await helper.fillGap(low!, context);
		expect(shape(await helper.fillGap(high!, context))).toEqual([1, 2, 3, 4, 5]);
		expect(inner.calls).toBe(2);
	});
});

/** The entries `view` holds and the IDs its gaps and its earlier marker stand for, of `ids`, each once, in order. */
function standsFor(view: TranscriptView, ids: readonly number[]): number[] {
	const firstItem = view.items.find((item) => item.kind !== "earlier");
	const start =
		firstItem?.kind === "entry" ? firstItem.entry.id : firstItem?.kind === "gap" ? firstItem.after + 1 : Infinity;
	const marked = view.items[0]?.kind === "earlier" ? ids.filter((id) => id < start) : [];
	return [
		...marked,
		...view.items.flatMap((item) =>
			item.kind === "entry"
				? [item.entry.id]
				: item.kind === "gap"
					? ids.filter((id) => id > item.after && id < item.upTo)
					: [],
		),
	];
}

/** Whether two items are equal by value. */
function sameItem(a: TranscriptItem, b: TranscriptItem): boolean {
	if (a.kind === "entry") return b.kind === "entry" && a.entry.id === b.entry.id;
	if (a.kind === "gap") return b.kind === "gap" && a.after === b.after && a.upTo === b.upTo;
	return b.kind === "earlier";
}

/** The loads the explorer runs beside its windows. */
const LOADS = ["none", "gap", "earlier", "gap done", "earlier done"] as const;

describe("ConversationTranscript over every sequence of three windows", () => {
	// Every window over a transcript of six entries with holes, merged three at a time, with a gap's or an earlier page
	// under way across the third, a gap's page completed between the second and the third, an earlier page completed
	// between the first two, or none; then the last window again with new docs. After each step: items in order, each
	// entry or gap once, gaps a held entry apart, unchanged items and arrays kept; then everything loaded: the whole
	// transcript.
	it("keeps order, coverage and identity, and loads to the whole transcript", async () => {
		const ids = [1, 2, 4, 5, 8, 11];
		const windows: ConversationView[] = [];
		for (let start = 0; start <= ids.length; start++) {
			for (let end = start; end <= ids.length; end++)
				windows.push(windowAt(ids[start - 1], ...ids.slice(start, end)));
		}
		const problems = new Map<string, string>();
		// How many sequences ran through, per load: none may be left out by its conditions.
		const ran = new Map<string, number>();
		const check = (trace: string[], previous: TranscriptView | undefined, view: TranscriptView, newest: number) => {
			const fail = (problem: string) => {
				if (!problems.has(problem)) problems.set(problem, `${trace.join(" ")} -> ${shape(view).join(" ")}`);
			};
			const known = ids.filter((id) => id <= newest);
			if (standsFor(view, known).join() !== known.join()) fail("order or coverage");
			view.items.forEach((item, index) => {
				if (item.kind === "gap" && view.items[index + 1]?.kind === "gap") fail("adjacent gaps");
				if (item.kind === "gap" && !(item.after < item.upTo)) fail("empty gap");
			});
			if (previous === undefined) return;
			const equal =
				previous.items.length === view.items.length &&
				previous.items.every((item, index) => sameItem(item, view.items[index]!));
			if (equal !== (previous.items === view.items)) fail("items identity");
			for (const item of view.items) {
				const before = previous.items.find((each) => sameItem(each, item));
				if (before !== undefined && before !== item) fail("item identity");
			}
			if ((previous.items === view.items && previous.docs === view.docs) !== (previous === view))
				fail("view identity");
		};
		const entries = notes(...ids);
		const text = (value: ConversationView) => `${value.before ?? "-"}:[${idsOf(value.entries)}]`;
		for (const a of windows) {
			for (const b of windows) {
				for (const c of windows) {
					for (const load of LOADS) {
						const helper = new ConversationTranscript(loader(entries), { pageSize: 1 });
						const trace: string[] = [];
						const step = (previous: TranscriptView | undefined, view: TranscriptView, what: string) => {
							trace.push(what);
							check(trace, previous, view, helper.newest ?? 0);
							return view;
						};
						// A gap's first page, or the earlier one, when the view has one to load.
						const start = (shown: TranscriptView) => {
							const gap = shown.items.find((item) => item.kind === "gap");
							if (load.startsWith("gap")) return gap?.kind === "gap" ? helper.fillGap(gap, context) : undefined;
							return shown.items[0]?.kind === "earlier" ? helper.loadEarlier(context) : undefined;
						};
						// A load completed before the next window: an earlier page after the first (a gap needs two windows), a
						// gap's page after the second.
						const complete = async (shown: TranscriptView) => {
							const loading = start(shown);
							return loading === undefined ? undefined : step(shown, await loading, load);
						};
						let view = step(undefined, helper.merge(a), text(a));
						if (load === "earlier done") {
							const loaded = await complete(view);
							if (loaded === undefined) continue;
							view = loaded;
						}
						view = step(view, helper.merge(b), text(b));
						if (load === "gap done") {
							const loaded = await complete(view);
							if (loaded === undefined) continue;
							view = loaded;
						}
						const loading = load === "gap" || load === "earlier" ? start(view) : undefined;
						if (loading === undefined && (load === "gap" || load === "earlier")) continue;
						view = step(view, helper.merge(c), text(c));
						if (loading !== undefined) view = step(view, await loading, load);
						view = step(view, helper.merge({ ...c, docs: {} }), "docs");
						ran.set(load, (ran.get(load) ?? 0) + 1);
						for (let round = 0; round < 20; round++) {
							const next = view.items.find((item) => item.kind === "gap");
							if (next?.kind === "gap") view = step(view, await helper.fillGap(next, context), "fill");
							else if (view.items[0]?.kind === "earlier")
								view = step(view, await helper.loadEarlier(context), "earlier");
							else break;
						}
						const newest = helper.newest ?? 0;
						if (shape(view).join() !== ids.filter((id) => id <= newest).join() && !problems.has("loaded")) {
							problems.set("loaded", `${trace.join(" ")} -> ${shape(view).join(" ")}`);
						}
					}
				}
			}
		}
		expect(Object.fromEntries(problems)).toEqual({});
		for (const load of LOADS) expect(ran.get(load) ?? 0, load).toBeGreaterThan(0);
	}, 120_000);
});

/**
 * A Harness whose root got five notes, and the values watches gave after each: `empty[n]` a window resumed past the
 * newest entry after `n` notes (`before` the newest), `one[n - 1]` a window of the newest note alone.
 */
async function fiveNotes() {
	const { harness, root } = await openChat(new MemoryStorage(), chatSetup());
	const note = (conversation: Conversation = root) =>
		conversation.commit((tx) => tx.appendEntry(conversation.id, { kind: "note" }), context);
	const snapshot = async (window: ConversationWindow) => {
		const watch = await root.watch(context, window);
		await watch.stop();
		return watch.value;
	};
	const past = { from: 1_000_000 as EntryId };
	const empty = [await snapshot(past)];
	const one: ConversationView[] = [];
	for (let index = 0; index < 5; index++) {
		await note();
		empty.push(await snapshot(past));
		one.push(await snapshot({ min: 1 }));
	}
	const entries: EntryLoader = (query, limit, callContext) => root.entries(query, limit, undefined, callContext);
	/** The root's entry IDs up to `newest`. */
	const upTo = async (newest: number) => idsOf(await allEntries(root)).filter((id) => id <= newest);
	return { harness, root, note, snapshot, empty, one, entries, upTo, ids: one.map((value) => value.entries[0]!.id) };
}

/** Loads every gap and earlier page of `helper`, from `view`. */
async function loadAll(helper: ConversationTranscript, view: TranscriptView): Promise<TranscriptView> {
	for (let round = 0; round < 50; round++) {
		const gap = view.items.find((item) => item.kind === "gap");
		if (gap?.kind === "gap") view = await helper.fillGap(gap, context);
		else if (view.items[0]?.kind === "earlier") view = await helper.loadEarlier(context);
		else return view;
	}
	throw new Error("still loading after 50 rounds");
}

describe("ConversationTranscript over a Harness", () => {
	it("takes an older empty value as nothing: earlier pages land before every later entry", async () => {
		const { harness, entries, empty, ids, upTo } = await fiveNotes();
		const [, b, c] = ids;
		const helper = new ConversationTranscript(entries, { pageSize: 1 });
		const view = helper.merge(empty[3]!);
		expect(helper.merge(empty[2]!).items).toBe(view.items);
		expect(shape(await helper.loadEarlier(context))).toEqual(["earlier", c]);
		expect(shape(await helper.loadEarlier(context))).toEqual(["earlier", b, c]);
		expect(shape(await loadAll(helper, view))).toEqual(await upTo(c!));
		await harness.close(context);
	});

	it("keeps the earlier marker after an empty value from before the first entry", async () => {
		const { harness, entries, empty, one, ids, upTo } = await fiveNotes();
		const helper = new ConversationTranscript(entries);
		const view = helper.merge(one[2]!);
		expect(helper.merge(empty[0]!).items).toBe(view.items);
		expect(shape(await helper.loadEarlier(context))).toEqual(await upTo(ids[2]!));
		await harness.close(context);
	});

	it("loads nothing for a stale descriptor of a gap since filled", async () => {
		const { harness, entries, empty, one, ids } = await fiveNotes();
		const [a, b, c] = ids;
		const helper = new ConversationTranscript(entries);
		helper.merge(one[0]!);
		const first = gapOf(helper.merge(empty[2]!));
		expect(shape(helper.merge(empty[3]!)).slice(-2)).toEqual([a, `gap ${a}..${c! + 1}`]);
		const filled = await helper.fillGap(first, context);
		expect(shape(filled).slice(-3)).toEqual([a, b, c]);
		expect(await helper.fillGap(first, context)).toBe(filled);
		await harness.close(context);
	});

	it("places an earlier page that completes after older empty values: no gap, no duplicate", async () => {
		const { harness, entries, empty, one, ids, upTo } = await fiveNotes();
		const [, , , d, e] = ids;
		const helper = new ConversationTranscript(entries, { pageSize: 1 });
		const view = helper.merge(one[4]!);
		expect(helper.merge(empty[3]!).items).toBe(view.items);
		const loading = helper.loadEarlier(context);
		expect(helper.merge(empty[2]!).items).toBe(view.items);
		expect(shape(await loading)).toEqual(["earlier", d, e]);
		expect(shape(await loadAll(helper, view))).toEqual(await upTo(e!));
		await harness.close(context);
	});

	it("loads a gap once while a wider window shrinks it from above", async () => {
		const { harness, root, one, snapshot } = await fiveNotes();
		const gate = deferred();
		const queries: unknown[] = [];
		const helper = new ConversationTranscript(async (query, limit, callContext) => {
			queries.push(query);
			await gate.promise;
			return root.entries(query, limit, undefined, callContext);
		});
		helper.merge(one[0]!);
		const first = gapOf(helper.merge(one[4]!));
		const loading = helper.fillGap(first, context);
		const current = gapOf(helper.merge(await snapshot({ min: 2 })));
		expect(current).not.toBe(first);
		expect([helper.fillGap(first, context), helper.fillGap(current, context)]).toEqual([loading, loading]);
		gate.resolve();
		await loading;
		expect(queries).toHaveLength(1);
		await harness.close(context);
	});

	it("learns a gap misses fewer IDs across another conversation's entry without replacing anything", async () => {
		const { harness, root } = await openChat(new MemoryStorage(), chatSetup());
		const other = await harness.createConversation({ ownership: { kind: "ownerless" } }, context);
		const note = (conversation: Conversation = root) =>
			conversation.commit((tx) => tx.appendEntry(conversation.id, { kind: "note" }), context);
		const snapshot = async (min: number) => {
			const watch = await root.watch(context, { min });
			await watch.stop();
			return watch.value;
		};
		await note();
		const a = await snapshot(1);
		await note();
		const b = await snapshot(1);
		await note(other);
		await note();
		await note();
		const d = await snapshot(1);
		const cd = await snapshot(2);
		const queries: Parameters<EntryLoader>[0][] = [];
		const helper = new ConversationTranscript(
			(query, limit, callContext) => {
				queries.push(query);
				return root.entries(query, limit, undefined, callContext);
			},
			{ pageSize: 1 },
		);
		helper.merge(d);
		await helper.loadEarlier(context);
		const first = helper.merge(a);
		// The newest two notes, after the second: the other conversation's entry is no entry of this one.
		const wider = helper.merge({ ...cd, conversation: a.conversation, docs: a.docs });
		expect(wider).toBe(first);
		expect(gapOf(wider)).toBe(gapOf(first));
		const loaded = await helper.fillGap(gapOf(first), context);
		expect(loaded.items.some((item) => item.kind === "gap")).toBe(false);
		expect(queries.at(-1)?.maxEntryId).toBe(b.entries[0]!.id);
		await harness.close(context);
	});

	it("closes a gap whose last entry a window shows, across another conversation's entry", async () => {
		const { harness, root, note, entries, one, snapshot } = await fiveNotes();
		const other = await harness.createConversation({ ownership: { kind: "ownerless" } }, context);
		await note(other);
		await note();
		const helper = new ConversationTranscript(entries);
		helper.merge(one[2]!);
		const high = await snapshot({ min: 1 });
		helper.merge(high);
		helper.merge(one[3]!);
		const filled = helper.merge(one[4]!);
		expect(filled.items.some((item) => item.kind === "gap")).toBe(false);
		expect(helper.merge(high).items).toBe(filled.items);
		expect(root.id).toBe(high.conversation.id);
		await harness.close(context);
	});

	it("leaves no gap of IDs a wider window showed hold none, when a page completes after it", async () => {
		const { harness, note, entries, one, snapshot } = await fiveNotes();
		const other = await harness.createConversation({ ownership: { kind: "ownerless" } }, context);
		await note(other);
		await note();
		await note();
		// Held: the third note and the newest; missing: the fourth and fifth, then the one before the newest.
		const helper = new ConversationTranscript(entries, { pageSize: 2 });
		helper.merge(one[2]!);
		const high = helper.merge(await snapshot({ min: 1 }));
		const loading = helper.fillGap(gapOf(high), context);
		const wider = await snapshot({ min: 2 });
		helper.merge(wider);
		// The page holds the fourth and fifth notes, with a next cursor: the note before the newest was in its query.
		const filled = await loading;
		expect(filled.items.some((item) => item.kind === "gap")).toBe(false);
		expect(helper.merge(wider).items).toBe(filled.items);
		await harness.close(context);
	});

	it("follows the walkthrough: live appends, a stall, fillGap, loadEarlier, and a resume with `from`", async () => {
		const { harness, root } = await openChat(new MemoryStorage(), chatSetup());
		const note = () => root.commit((tx) => tx.appendEntry(root.id, { kind: "note" }), context);
		for (let index = 0; index < 120; index++) await note();
		const helper = new ConversationTranscript((query, limit, callContext) =>
			root.entries(query, limit, undefined, callContext),
		);
		const window = { min: 10, max: 20 };
		const watch = await root.watch(context, window);
		let view = helper.merge(watch.value);
		watch.start(
			onValue(async ({ value }) => {
				view = helper.merge(value);
			}),
		);
		for (let index = 0; index < 15; index++) await note();
		await new Promise((resolve) => setTimeout(resolve, 0));
		expect(view.items.some((item) => item.kind === "gap")).toBe(false);
		expect(view.items.filter((item) => item.kind === "entry")).toHaveLength(25);
		// A drop: the client misses 40 entries, more than `max`, and resumes after the newest it has.
		await watch.stop();
		for (let index = 0; index < 40; index++) await note();
		const resumed = await root.watch(context, { ...window, ...helper.resume });
		view = helper.merge(resumed.value);
		expect(view.items.filter((item) => item.kind === "gap")).toHaveLength(1);
		while (view.items.some((item) => item.kind === "gap")) view = await helper.fillGap(gapOf(view), context);
		while (view.items[0]?.kind === "earlier") view = await helper.loadEarlier(context);
		const entries = view.items.flatMap((item) => (item.kind === "entry" ? [item.entry.id] : []));
		expect(entries).toEqual(idsOf(await allEntries(root)));
		// A short drop resumes without a gap.
		for (let index = 0; index < 3; index++) await note();
		const again = await root.watch(context, { ...window, ...helper.resume });
		expect(again.value.entries).toHaveLength(3);
		view = helper.merge(again.value);
		expect(view.items.some((item) => item.kind !== "entry")).toBe(false);
		await resumed.stop();
		await again.stop();
		await harness.close(context);
	});
});
