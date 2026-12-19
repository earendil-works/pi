// The page's model of a held conversation (`conversation-model.ts`): it follows the feed's view while a part follows it
// (and stops after the last; a subscriber or a live slice's listener alone follows nothing), each call through the run
// it was given, merges every value into Durable's transcript (a value adding no entry keeps the items array: nothing is
// rebuilt per token), loads earlier pages through the feed's `entries` one at a time until the conversation's start,
// and hands the live documents to its live store; it keeps the conversation's spend ledger
// (`pi.usage`) and tells its subscribers once it changed, never for a value that kept it (a token); one model per feed,
// kept weakly. A loss of Read waits quietly for a new view and cancels outstanding pages without Retry. A failed watch,
// earlier page or gap waits for Retry. The first view's live slices show with its rows. A page or a gap's page completing
// after a value was merged leaves that value in: the items as of the latest view, never the page's older answer.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT, forbidden, withAbortSignal } from "@earendil-works/p4/v1";
import type { EntriesQuery } from "@earendil-works/p4/v1/sessions";
import { ids } from "@earendil-works/p4/v1/testing";
import { actionOverlap } from "../../../test/action-overlap.ts";
import { collected, eventually } from "../../../test/until.ts";
import { ConversationModel, ConversationModels, type FeedRef, type Run } from "../conversation-model.ts";
import type { Gap } from "../rows.ts";

/** An entry of id `id`. */
const entry = (id: number) => ({
	id,
	conversationId: 1,
	kind: "pi.user",
	model: [{ role: "user", content: `m${id}`, timestamp: id }],
});

/** A view of entries `from` to `to` (inclusive), with `docs`. */
const view = (from: number, to: number, docs: object = {}) => ({
	conversation: { id: 1 },
	entries: Array.from({ length: to - from + 1 }, (_, i) => entry(from + i)),
	...(from > 1 ? { before: from - 1 } : {}),
	docs,
});

/** A feed whose view the test pushes, its `entries` answering pages of a conversation of `total` entries. */
function feed(total: number) {
	let listener: ((call: { kind: "value"; value: unknown } | { kind: "failed"; error: unknown }) => void) | undefined;
	const state = { watches: 0, stops: 0, queries: [] as EntriesQuery[], value: null as unknown };
	const ref: FeedRef = {
		view: {
			get value() {
				return state.value;
			},
			watch: async () => {
				state.watches++;
				return {
					value: state.value,
					start: (next) => {
						listener = next as typeof listener;
					},
					stop: async () => {
						state.stops++;
					},
				};
			},
		},
		entries: async (query) => {
			state.queries.push(query);
			const max = query.maxEntry ?? total;
			const min = Math.max(1, max - query.limit + 1);
			const items = Array.from({ length: max - min + 1 }, (_, i) => entry(min + i));
			return { items, more: min > 1 };
		},
		image: async () => new Uint8Array(),
	};
	return {
		ref,
		state,
		push: (value: unknown) => listener?.({ kind: "value", value }),
		fail: (error: unknown) => listener?.({ kind: "failed", error }),
	};
}

/** A schedule the test runs (no frames in Node). */
const now = (flush: () => void) => {
	flush();
	return () => {};
};

it("reaches an old sparse entry in two bounded reads and leaves the tail and ordinary paging available", async () => {
	const idsInHistory = Array.from({ length: 5_000 }, (_, i) => 3 * i + 1);
	const known = feed(0);
	const tail = idsInHistory.slice(-50);
	known.state.value = sparseValue(idsInHistory.at(-51), ...tail);
	const calls: EntriesQuery[] = [];
	const gate = Promise.withResolvers<void>();
	const model = new ConversationModel(
		{
			...known.ref,
			entries: async (query) => {
				calls.push(query);
				// A stub which deliberately ignores abort, to exercise the guard at merge time.
				if (query.minEntry === 1501 || query.maxEntry === 1501) await gate.promise;
				const range = idsInHistory.filter(
					(id) => id >= (query.minEntry ?? 1) && id <= (query.maxEntry ?? Infinity),
				);
				const shown = query.order === "ascending" ? range.slice(0, query.limit) : range.slice(-query.limit);
				return { items: shown.map(entry), more: range.length > shown.length };
			},
		},
		now,
	);
	const stop = model.follow(actionOverlap);
	const held = () => model.items().flatMap((item) => (item.kind === "entry" ? [item.entry.id] : []));
	try {
		await eventually(
			() => model.state(),
			(state) => state === "ready",
		);
		const target = ids.entry(301);
		assert.ok(!held().includes(target));
		assert.equal(await model.reveal(target, BACKGROUND_CONTEXT), true);
		assert.deepEqual(calls, [
			{ maxEntry: target, order: "descending", limit: 34 },
			{ minEntry: target, order: "ascending", limit: 33 },
		]);
		assert.equal(await model.reveal(target, BACKGROUND_CONTEXT), true);
		assert.equal(calls.length, 2, "the current Read hold already has this entry");
		assert.ok(held().includes(target));
		assert.ok(model.items().some((item) => item.kind === "gap"));
		assert.equal(held().at(-1), tail.at(-1));
		assert.equal(model.earlier(), "more");
		model.loadEarlier(actionOverlap);
		await eventually(
			() => model.earlier(),
			(state) => state === "start",
		);
		assert.equal(held()[0], 1);
		assert.equal(await model.reveal(ids.entry(302), BACKGROUND_CONTEXT), false, "an ID in a hole is unavailable");
		const controller = new AbortController();
		const before = model.items();
		const stale = model.reveal(ids.entry(1501), withAbortSignal(controller.signal, BACKGROUND_CONTEXT));
		controller.abort();
		gate.resolve();
		await assert.rejects(stale, { name: "AbortError" });
		assert.equal(model.items(), before, "the cancelled request cannot publish a window");
		const newest = idsInHistory.at(-1)! + 3;
		known.push(sparseValue(tail.at(-1), newest));
		assert.equal(held().at(-1), newest);
	} finally {
		stop();
	}
});

/** A view of 50 entries from `start`, the one before them `before` (a hole between where another conversation's are). */
const sparse = (before: number, start: number) => ({
	conversation: { id: 1 },
	entries: Array.from({ length: 50 }, (_, i) => entry(start + i)),
	before,
	docs: {},
});

/**
 * A feed whose first view is entries 2 to 51 and whose later values the test pushes; a gap's page (`entries` ascending)
 * waits for `out`, counted in `out.asks` (Durable shares one load among its callers).
 */
function sparseFeed() {
	let listener: ((value: unknown) => void) | undefined;
	const gate = Promise.withResolvers<never>();
	const out = { asks: 0, reject: (error: Error) => gate.reject(error) };
	const value = sparse(1, 2);
	const ref: FeedRef = {
		view: {
			value,
			watch: async () => ({
				value,
				start: (next) => {
					listener = (value) => void next({ kind: "value", value });
				},
				stop: async () => undefined,
			}),
		},
		entries: async (query) => {
			if (query.order !== "ascending") return { items: [entry(1)], more: false };
			out.asks++;
			return gate.promise;
		},
		image: async () => new Uint8Array(),
	};
	return { ref, out, push: (value: unknown) => listener?.(value) };
}

/** A value of entries `ids` after `before` (none: they start the conversation). */
const sparseValue = (before: number | undefined, ...ids: number[]) => ({
	conversation: { id: 1 },
	entries: ids.map(entry),
	...(before === undefined ? {} : { before }),
	docs: {},
});

/**
 * A followed model whose first value is entry 1 and whose later values the test pushes; its `entries` answers every id
 * of a range (`calls`), or fails while offline (at first).
 */
async function pagedFeed() {
	let listener: ((value: unknown) => void) | undefined;
	const calls: EntriesQuery[] = [];
	let fail = true;
	const value = sparseValue(undefined, 1);
	const ref: FeedRef = {
		view: {
			value,
			watch: async () => ({
				value,
				start: (next) => {
					listener = (value) => void next({ kind: "value", value });
				},
				stop: async () => undefined,
			}),
		},
		entries: async (query) => {
			calls.push(query);
			if (fail) throw new Error("offline");
			const min = query.minEntry ?? 1;
			const max = query.maxEntry ?? min;
			const count = Math.min(query.limit, max - min + 1);
			return { items: Array.from({ length: count }, (_, i) => entry(min + i)), more: max - min + 1 > count };
		},
		image: async () => new Uint8Array(),
	};
	const model = new ConversationModel(ref, now);
	const stop = model.follow(actionOverlap);
	await settle();
	return {
		model,
		calls,
		stop,
		push: (value: unknown) => listener?.(value),
		online: () => {
			fail = false;
		},
		offline: () => {
			fail = true;
		},
	};
}

/** The model's gap. */
function gapOf(model: ConversationModel): Gap {
	const gap = model.items().find((item) => item.kind === "gap");
	assert.ok(gap?.kind === "gap", "a gap shown");
	return gap;
}

/** How many lines reported a gap's failure, of those `console.error` wrote. */
function gapReports(reports: {
	readonly mock: { readonly calls: readonly { readonly arguments: unknown[] }[] };
}): number {
	return reports.mock.calls.filter((call) => String(call.arguments[0]).includes("a gap's entries")).length;
}

describe("the conversation's model", () => {
	it("takes an admitted view once before the watch answers, including its live slices", async (t) => {
		const { ref, state } = feed(2);
		state.value = view(1, 2, { "pi.live": { run: { taskId: 1 } } });
		const model = new ConversationModel(ref, () => () => {});
		const takes = t.mock.method(model.live, "set");
		assert.equal(model.state(), "waiting", "rendering alone took nothing");
		const stop = model.follow(actionOverlap);
		const again = model.follow(actionOverlap);
		assert.equal(model.items().length, 2);
		assert.ok(model.live.get("busy"));
		await settle();
		assert.equal(state.watches, 1);
		assert.equal(takes.mock.callCount(), 1, "the same initial value was not merged again");
		again();
		stop();
	});

	it("reopens with current rows and live slices together, keeping an unchanged view", async () => {
		const { ref, state } = feed(2);
		state.value = view(1, 1, { "pi.live": { run: { taskId: 1 } } });
		// No frame flush: the first render of the rows must already have the new busy state.
		const model = new ConversationModel(ref, () => () => {});
		const stop = model.follow(actionOverlap);
		await settle();
		stop();
		const seen: [number, boolean][] = [];
		const unsubscribe = model.subscribe(() => seen.push([model.items().length, model.live.get("busy")]));
		assert.equal(model.state(), "ready", "unchanged history can mount immediately");
		const again = model.follow(actionOverlap);
		await settle();
		assert.equal(seen.length, 0, "an unchanged view needs no update");
		again();
		state.value = view(1, 2);
		assert.equal(model.state(), "waiting", "do not start reveals from stale history");
		const close = model.follow(actionOverlap);
		assert.equal(model.state(), "ready");
		assert.equal(model.items().length, 2);
		assert.equal(model.live.get("busy"), false);
		await settle();
		assert.deepEqual(seen, [[2, false]], "one consistent snapshot");
		unsubscribe();
		close();
	});

	it("takes a newer watch value even after a synchronous first view", async () => {
		const { ref, state } = feed(2);
		state.value = view(1, 2);
		const model = new ConversationModel({ ...ref, view: { value: view(1, 1), watch: ref.view.watch } }, now);
		const stop = model.follow(actionOverlap);
		assert.equal(model.items().length, 1);
		await settle();
		assert.equal(model.items().length, 2);
		stop();
	});

	it("leaves a null first view to the watch and accepts its later answer", async () => {
		const { ref, push } = feed(1);
		const model = new ConversationModel(ref, now);
		const stop = model.follow(actionOverlap);
		assert.equal(model.state(), "waiting");
		await settle();
		assert.equal(model.state(), "missing");
		push(view(1, 1));
		assert.equal(model.state(), "ready");
		stop();
	});

	it("waits for the watch when the first read lost its grant", async (t) => {
		const reports = t.mock.method(console, "error", () => {});
		const { ref, state } = feed(1);
		state.value = view(1, 1);
		const model = new ConversationModel(
			{
				...ref,
				view: {
					get value(): never {
						throw forbidden("lost Read");
					},
					watch: ref.view.watch,
				},
			},
			now,
		);
		const stop = model.follow(actionOverlap);
		assert.equal(model.state(), "waiting");
		assert.equal(model.items().length, 0);
		await settle();
		assert.equal(model.state(), "ready");
		assert.equal(reports.mock.callCount(), 0);
		stop();
	});

	it("follows while followed; a value adding no entry keeps the items; earlier pages to the start", async () => {
		const { ref, state, push } = feed(160);
		state.value = view(111, 160);
		const model = new ConversationModel(ref, now);
		const heard: string[] = [];
		const unsubscribe = model.subscribe(() => heard.push(model.earlier()));
		await new Promise((resolve) => setImmediate(resolve));
		assert.equal(state.watches, 0, "a subscriber alone follows nothing");
		const stop = model.follow(actionOverlap);
		const again = model.follow(actionOverlap);
		await new Promise((resolve) => setImmediate(resolve));
		assert.equal(state.watches, 1, "one watch for two followers");
		again();
		again();
		assert.equal(state.stops, 0, "a follower's stop counts once; one still follows");
		const items = model.items();
		assert.equal(items.length, 51, "the earlier marker and 50 entries");
		push({ ...view(111, 160), docs: { "pi.live": { generation: { attempt: 1, message: { content: [] } } } } });
		assert.equal(model.items(), items, "a token adds no entry: the same items");
		assert.ok(model.live.get("answer") !== undefined, "the live slice took it");
		model.loadEarlier(actionOverlap);
		model.loadEarlier(actionOverlap);
		assert.equal(model.earlier(), "loading");
		await new Promise((resolve) => setImmediate(resolve));
		assert.equal(state.queries.length, 1, "one load at a time");
		assert.deepEqual(state.queries[0], { maxEntry: 110, order: "descending", limit: 100 });
		model.loadEarlier(actionOverlap);
		await new Promise((resolve) => setImmediate(resolve));
		assert.equal(model.earlier(), "start");
		assert.equal(model.items().length, 160);
		assert.deepEqual(heard.at(-1), "start");
		stop();
		unsubscribe();
		assert.equal(state.stops, 1, "the last follower gone, the view is no longer followed");
	});

	it("keeps the ledger: a value with a new one is heard, a value that keeps it (a token) is not", async () => {
		const { ref, state, push } = feed(2);
		const ledger = { models: {}, tools: {} };
		state.value = view(1, 2, { "pi.usage": ledger });
		const model = new ConversationModel(ref, now);
		let heard = 0;
		const unsubscribe = model.subscribe(() => heard++);
		const stop = model.follow(actionOverlap);
		await new Promise((resolve) => setImmediate(resolve));
		assert.equal(model.ledger(), ledger);
		heard = 0;
		push(view(1, 2, { "pi.usage": ledger, "pi.live": { generation: { attempt: 1, message: { content: [] } } } }));
		assert.equal(heard, 0, "the same ledger, no entry: nothing heard");
		const spent = { models: { "faux/a": {} }, tools: {} };
		push(view(1, 2, { "pi.usage": spent }));
		assert.equal(heard, 1, "a new ledger is heard once");
		assert.equal(model.ledger(), spent);
		stop();
		unsubscribe();
	});

	it("is one per feed, let go of with its feed", async () => {
		const models = new ConversationModels(now);
		const { ref } = feed(1);
		assert.equal(models.of(ref), models.of(ref));
		const gone = (() => new WeakRef(models.of(feed(1).ref)))();
		assert.ok(await collected([gone]));
	});
});

/** One turn of the event loop: the feed's answers settle. */
const settle = () => new Promise((resolve) => setImmediate(resolve));

// Astra, milestone 4: a page's own answer, taken in its continuation after a watch had merged a newer value, rolled the
// transcript back until the next value.
describe("the conversation's model, when a page and a value race", () => {
	for (const load of ["earlier", "gap"] as const) {
		it(`keeps a value merged while ${load === "earlier" ? "an earlier page" : "a gap's page"} completes`, async () => {
			const { ref, state, push } = feed(300);
			// An earlier page before 11, or the gap between 20 and 201 (the feed answers a gap's page from its end).
			state.value = view(11, 20);
			const model = new ConversationModel(ref, now);
			const stop = model.follow(actionOverlap);
			await settle();
			if (load === "gap") push(view(201, 210));
			const newest = load === "earlier" ? 21 : 211;
			// The page's load settles; the watch tells of an append before the run's continuation takes the page.
			const run: typeof actionOverlap = (call) =>
				actionOverlap((ctx) => {
					const loading = Promise.resolve(call(ctx));
					void loading.then(() => queueMicrotask(() => push(view(newest, newest))));
					return loading;
				});
			if (load === "earlier") model.loadEarlier(run);
			else {
				const gap = model.items().find((item) => item.kind === "gap");
				assert.ok(gap?.kind === "gap");
				model.fillGap(gap, run);
			}
			await settle();
			const ids = model.items().flatMap((item) => (item.kind === "entry" ? [Number(item.entry.id)] : []));
			assert.equal(ids.at(-1), newest, "the value merged meanwhile stays");
			assert.ok(ids.includes(load === "earlier" ? 10 : 200), "the page is in");
			stop();
		});

		it(`takes ${load === "earlier" ? "an earlier page" : "a gap's page"} completing after a value`, async () => {
			const { ref, state, push } = feed(300);
			state.value = view(11, 20);
			const model = new ConversationModel(ref, now);
			const stop = model.follow(actionOverlap);
			await settle();
			if (load === "gap") push(view(201, 210));
			const newest = load === "earlier" ? 21 : 211;
			// The value comes first, while the page's load is still out.
			const run: typeof actionOverlap = (call) => {
				push(view(newest, newest));
				return actionOverlap(call);
			};
			if (load === "earlier") model.loadEarlier(run);
			else {
				const gap = model.items().find((item) => item.kind === "gap");
				assert.ok(gap?.kind === "gap");
				model.fillGap(gap, run);
			}
			await settle();
			const ids = model.items().flatMap((item) => (item.kind === "entry" ? [Number(item.entry.id)] : []));
			assert.equal(ids.at(-1), newest, "the value stays");
			assert.ok(ids.includes(load === "earlier" ? 10 : 200), "the page is in");
			stop();
		});
	}
});

describe("the conversation's model, when a load fails", () => {
	// Across a hole in the ids (104 belongs to another conversation) a merge that leaves a gap's bounds keeps its item
	// (Durable, spec 9.3), so a failed gap waits for Retry after a page or a value.
	for (const next of ["an earlier page", "a value"] as const) {
		it(`a failed gap across a hole in the ids still waits for Retry after ${next}`, async () => {
			let push: ((value: unknown) => void) | undefined;
			let asks = 0;
			const value = sparse(1, 2);
			const ref: FeedRef = {
				view: {
					value,
					watch: async () => ({
						value,
						start: (listener) => {
							push = (value) => void listener({ kind: "value", value });
						},
						stop: async () => undefined,
					}),
				},
				entries: async (query) => {
					if (query.order === "ascending") {
						asks++;
						throw new Error("gap down");
					}
					return { items: [entry(1)], more: false };
				},
				image: async () => new Uint8Array(),
			};
			const model = new ConversationModel(ref, now);
			const stop = model.follow(actionOverlap);
			await settle();
			push?.(sparse(103, 105));
			const gap = () => model.items().find((item) => item.kind === "gap");
			const first = gap();
			assert.ok(first?.kind === "gap");
			model.fillGap(first, actionOverlap);
			await settle();
			assert.equal(model.gapFailed(first), true);
			if (next === "an earlier page") model.loadEarlier(actionOverlap);
			else push?.({ ...sparse(103, 105), docs: { "pi.live": {} } });
			await settle();
			const again = gap();
			assert.equal(again, first, "the merge keeps the gap's item");
			assert.ok(again?.kind === "gap");
			assert.equal(model.gapFailed(again), true, "the gap's failure is kept");
			model.fillGap(again, actionOverlap);
			await settle();
			assert.equal(asks, 1, "no ask without Retry");
			model.retryGap(again, actionOverlap);
			await settle();
			assert.equal(asks, 2, "Retry asks again");
			stop();
		});
	}

	// A row drawn again asks again while the gap's load is out: the one load's failure is recorded, told and reported
	// once.
	it("a gap asked for again while its load is out loads once; its failure is recorded, told and reported once", async (t) => {
		const reports = t.mock.method(console, "error", () => {});
		const { ref, push, out } = sparseFeed();
		const model = new ConversationModel(ref, now);
		const stop = model.follow(actionOverlap);
		await settle();
		// The gap's loads the model makes, through the row's run.
		let runs = 0;
		const run: Run = (call) => {
			runs++;
			return actionOverlap(call);
		};
		push(sparse(103, 105));
		await settle();
		const gap = gapOf(model);
		for (let step = 0; step < 6; step++) {
			// Values that keep the gap (a token), and its row drawn again, which asks again.
			push({ ...sparse(103, 105), docs: { "pi.live": { step } } });
			await settle();
			assert.equal(gapOf(model), gap, "the values keep the gap's item");
			model.fillGap(gap, run);
		}
		let notices = 0;
		model.subscribe(() => notices++);
		out.reject(new Error("gap down"));
		await settle();
		assert.equal(runs, 1, "one load for the gap while it is out");
		assert.equal(out.asks, 1, "one entries call");
		assert.equal(notices, 1, "its failure told once");
		assert.equal(model.gapFailed(gapOf(model)), true, "and recorded");
		assert.equal(gapReports(reports), 1, "and reported once");
		stop();
	});

	it("a gap gone from the items while its load is out records and reports no failure", async (t) => {
		const reports = t.mock.method(console, "error", () => {});
		const { ref, push, out } = sparseFeed();
		const model = new ConversationModel(ref, now);
		const stop = model.follow(actionOverlap);
		await settle();
		push(sparse(103, 105));
		await settle();
		const gap = gapOf(model);
		model.fillGap(gap, actionOverlap);
		// The entries between come with a value: the gap goes.
		push({
			conversation: { id: 1 },
			entries: Array.from({ length: 153 }, (_, i) => entry(2 + i)),
			before: 1,
			docs: {},
		});
		await settle();
		assert.equal(
			model.items().some((item) => item.kind === "gap"),
			false,
			"the gap went",
		);
		out.reject(new Error("gap down"));
		await settle();
		assert.equal(model.gapFailed(gap), false, "no failure kept for a gap no longer shown");
		assert.equal(gapReports(reports), 0, "none reported");
		stop();
	});

	it("one run of missing entries is one gap: one load, one Retry", async (t) => {
		t.mock.method(console, "error", () => {});
		const { model, calls, push, stop } = await pagedFeed();
		// Two empty values, each past the newest entry: the entries up to 3 are missing.
		push(sparseValue(2));
		push(sparseValue(3));
		await settle();
		for (let round = 0; round < 2; round++) {
			for (const item of model.items()) if (item.kind === "gap") model.fillGap(item, actionOverlap);
			await settle();
		}
		const gaps = model.items().filter((item) => item.kind === "gap");
		assert.equal(gaps.length, 1, "one gap");
		assert.equal(gaps.filter((gap) => model.gapFailed(gap)).length, 1, "one Retry");
		assert.equal(calls.length, 1, "one request");
		stop();
	});

	it("a row's late ask for a gap a value replaced loads nothing: the gap it became waits for its Retry", async (t) => {
		const reports = t.mock.method(console, "error", () => {});
		const { model, calls, push, stop } = await pagedFeed();
		push(sparseValue(202, 203));
		await settle();
		const stale = gapOf(model);
		// A wider value: the gap ends at 152 now.
		push(sparseValue(152, ...Array.from({ length: 51 }, (_, i) => 153 + i)));
		await settle();
		const active = gapOf(model);
		model.fillGap(active, actionOverlap);
		await settle();
		assert.equal(model.gapFailed(active), true);
		model.fillGap(stale, actionOverlap);
		await settle();
		assert.equal(calls.length, 1, "the gap it became asks only after Retry");
		assert.equal(model.gapFailed(stale), false, "no failure for the gap no longer shown");
		assert.equal(gapReports(reports), 1);
		stop();
	});

	it("a row's late ask for a gap a page replaced, beside the current gap's ask: one request, one failure", async (t) => {
		const reports = t.mock.method(console, "error", () => {});
		const { model, calls, push, stop, online, offline } = await pagedFeed();
		push(sparseValue(202, 203));
		await settle();
		const stale = gapOf(model);
		online();
		model.fillGap(stale, actionOverlap);
		await settle();
		// The first page (2 to 101) came: the gap starts after 101 now.
		const active = gapOf(model);
		assert.notEqual(active, stale);
		offline();
		const before = calls.length;
		model.fillGap(stale, actionOverlap);
		model.fillGap(active, actionOverlap);
		await settle();
		assert.equal(calls.length - before, 1, "one request");
		assert.equal(gapReports(reports), 1, "one failure reported");
		assert.equal(model.gapFailed(stale), false);
		assert.equal(model.gapFailed(active), true);
		stop();
	});

	it("a failed watch is `failed`, not `waiting` (the transcript's skeleton for good); Retry follows again", async () => {
		const { ref, state } = feed(2);
		let refuse = true;
		const watch = ref.view.watch;
		const failing: FeedRef = {
			...ref,
			view: {
				value: null,
				watch: (context) => (refuse ? Promise.reject(new Error("watch refused")) : watch(context)),
			},
		};
		state.value = view(1, 2);
		const model = new ConversationModel(failing, now);
		const heard: string[] = [];
		const unsubscribe = model.subscribe(() => heard.push(model.state()));
		const stop = model.follow(actionOverlap);
		await settle();
		assert.equal(model.state(), "failed");
		assert.deepEqual(heard, ["failed"]);
		refuse = false;
		model.retry(actionOverlap);
		await settle();
		assert.equal(model.state(), "ready");
		assert.deepEqual(heard, ["failed", "waiting", "ready"]);
		stop();
		unsubscribe();
	});

	it("a failed earlier page is `failed` and asks no more until Retry (the list asks at every scroll frame)", async () => {
		const { ref, state } = feed(160);
		let refuse = true;
		let asks = 0;
		const counting: FeedRef = {
			...ref,
			entries: (query, context) => {
				asks++;
				return refuse ? Promise.reject(new Error("entries refused")) : ref.entries(query, context);
			},
		};
		state.value = view(111, 160);
		const model = new ConversationModel(counting, now);
		const unsubscribe = model.subscribe(() => {});
		const stop = model.follow(actionOverlap);
		await settle();
		for (let frame = 0; frame < 5; frame++) {
			model.loadEarlier(actionOverlap);
			await settle();
		}
		assert.equal(asks, 1, "one ask for five frames");
		assert.equal(model.earlier(), "failed");
		refuse = false;
		model.retryEarlier(actionOverlap);
		assert.equal(model.earlier(), "loading");
		await settle();
		assert.equal(asks, 2);
		assert.equal(model.earlier(), "more");
		stop();
		unsubscribe();
	});

	it("a failed gap is marked and loads no more until Retry", async () => {
		const { ref, state, push } = feed(300);
		let refuse = true;
		let asks = 0;
		const failing: FeedRef = {
			...ref,
			entries: (query, context) => {
				asks++;
				return refuse ? Promise.reject(new Error("entries refused")) : ref.entries(query, context);
			},
		};
		state.value = view(1, 10);
		const model = new ConversationModel(failing, now);
		const unsubscribe = model.subscribe(() => {});
		const stop = model.follow(actionOverlap);
		await settle();
		// A window past the newest entry held: the entries between are a gap.
		push(view(201, 210));
		const gap = model.items().find((item) => item.kind === "gap");
		assert.ok(gap?.kind === "gap");
		model.fillGap(gap, actionOverlap);
		await settle();
		assert.equal(model.gapFailed(gap), true);
		model.fillGap(gap, actionOverlap);
		model.fillGap(gap, actionOverlap);
		await settle();
		assert.equal(asks, 1, "a drawn gap asks no more after its failure");
		refuse = false;
		model.retryGap(gap, actionOverlap);
		assert.equal(model.gapFailed(gap), false);
		await settle();
		assert.equal(asks, 2);
		assert.ok(!model.items().includes(gap), "the gap loaded its first page: it shrank");
		stop();
		unsubscribe();
	});

	it("a failed earlier page stays failed when a value comes meanwhile (a token): no ask without Retry", async () => {
		const { ref, state, push } = feed(160);
		let asks = 0;
		const failing: FeedRef = {
			...ref,
			entries: () => {
				asks++;
				return Promise.reject(new Error("entries refused"));
			},
		};
		state.value = view(111, 160);
		const model = new ConversationModel(failing, now);
		const stop = model.follow(actionOverlap);
		await settle();
		model.loadEarlier(actionOverlap);
		await settle();
		assert.equal(model.earlier(), "failed");
		push({ ...view(111, 160), docs: { "pi.live": { run: { taskId: 1, inputs: [], turns: 1 } } } });
		push(view(111, 161));
		assert.equal(model.earlier(), "failed", "a token and a new entry keep the failure");
		model.loadEarlier(actionOverlap);
		await settle();
		assert.equal(asks, 1);
		stop();
	});

	for (const load of ["an earlier page", "a gap"] as const) {
		it(`losing Read while loading ${load} leaves no error or Retry on regrant`, async (t) => {
			const reports = t.mock.method(console, "error", () => {});
			const { ref, state, push, fail } = feed(5);
			state.value = view(3, 3);
			const asked = Promise.withResolvers<void>();
			const gate = Promise.withResolvers<never>();
			const model = new ConversationModel(
				{
					...ref,
					entries: async (query) => {
						state.queries.push(query);
						if (state.queries.length === 1) {
							asked.resolve();
							return gate.promise;
						}
						return { items: query.order === "ascending" ? [entry(4)] : [entry(1), entry(2)], more: false };
					},
				},
				now,
			);
			const stop = model.follow(actionOverlap);
			await settle();
			state.value = view(5, 5);
			push(state.value);
			const gap = gapOf(model);
			const page = () => {
				if (load === "an earlier page") model.loadEarlier(actionOverlap);
				else model.fillGap(gap, actionOverlap);
			};
			page();
			await asked.promise;
			const denied = forbidden("no access to this session");
			fail(denied);
			stop();
			gate.reject(denied);
			await settle();
			assert.equal(model.state(), "waiting");
			page();
			await settle();
			assert.equal(state.queries.length, 1, "no new load while denied");
			const close = model.follow(actionOverlap);
			await settle();
			assert.equal(model.state(), "ready");
			assert.equal(model.earlier(), "more");
			assert.equal(model.gapFailed(gap), false);
			assert.equal(reports.mock.callCount(), 0);
			page();
			await settle();
			assert.equal(state.queries.length, 2);
			assert.deepEqual(state.queries[1], state.queries[0], "the same page can load again");
			if (load === "an earlier page") assert.equal(model.earlier(), "start");
			else assert.ok(!model.items().includes(gap));
			close();
		});
	}

	it("waits for the watch on return when Read was lost while away", async (t) => {
		const { ref, state } = feed(1);
		state.value = view(1, 1);
		const model = new ConversationModel(ref, now);
		const stop = model.follow(actionOverlap);
		await settle();
		stop();
		t.mock.getter(ref.view, "value", () => {
			throw forbidden("lost Read");
		});
		assert.equal(model.state(), "waiting", "no old rows before the first follower commits");
		const close = model.follow(actionOverlap);
		assert.equal(model.state(), "waiting", "a denied snapshot is not the previous view");
		await settle();
		assert.equal(model.state(), "ready", "the watch confirmed access");
		close();
	});

	it("never reuses the admitted view after losing Read, even when regranted the same object", async () => {
		const { ref, state, fail } = feed(2);
		state.value = view(1, 2);
		const model = new ConversationModel(ref, now);
		const stop = model.follow(actionOverlap);
		await settle();
		fail(forbidden("no access to this session"));
		stop();
		const close = model.follow(actionOverlap);
		assert.equal(model.state(), "waiting", "the prior snapshot cannot restore Read");
		await settle();
		assert.equal(model.state(), "ready", "the new watch confirmed the view");
		close();
	});

	it("losing Read on an open watch waits for a new view without reporting a failure or offering Retry", async (t) => {
		const reports = t.mock.method(console, "error", () => {});
		const { ref, state, push, fail } = feed(2);
		state.value = view(1, 1);
		const model = new ConversationModel(ref, now);
		const stop = model.follow(actionOverlap);
		await settle();
		assert.equal(model.state(), "ready");
		fail(forbidden("no access to this session"));
		assert.equal(model.state(), "waiting");
		assert.equal(reports.mock.callCount(), 0);
		push(view(1, 2));
		assert.equal(model.state(), "ready");
		assert.equal(model.items().length, 2);
		stop();
	});

	it("a value failing on an open watch is `failed` (the rows held are not current); the next value is ready again", async (t) => {
		const reports = t.mock.method(console, "error", () => {});
		const { ref, state, push, fail } = feed(2);
		state.value = view(1, 2);
		const model = new ConversationModel(ref, now);
		const heard: string[] = [];
		const unsubscribe = model.subscribe(() => heard.push(model.state()));
		const stop = model.follow(actionOverlap);
		await settle();
		assert.equal(model.state(), "ready");
		fail(new Error("failed derive"));
		assert.equal(model.state(), "failed");
		assert.equal(reports.mock.callCount(), 1);
		push(view(1, 2));
		assert.equal(model.state(), "ready");
		assert.deepEqual(heard, ["ready", "failed", "ready"]);
		stop();
		unsubscribe();
	});

	it("Retry after a failed value retires the open watch: one watch at a time", async () => {
		const { ref, state, fail } = feed(2);
		state.value = view(1, 2);
		const model = new ConversationModel(ref, now);
		const stop = model.follow(actionOverlap);
		await settle();
		fail(new Error("failed derive"));
		model.retry(actionOverlap);
		await settle();
		assert.equal(state.watches, 2);
		assert.equal(state.stops, 1, "the first watch stopped");
		assert.equal(model.state(), "ready");
		stop();
		assert.equal(state.stops, 2);
	});

	it("followed again after a failed watch, it waits again: Retry is not needed and no second watch runs", async () => {
		const signals: AbortSignal[] = [];
		const gate = Promise.withResolvers<void>();
		let attempts = 0;
		const { ref, state } = feed(2);
		state.value = view(1, 2);
		const model = new ConversationModel(
			{
				...ref,
				view: {
					value: null,
					watch: async (context) => {
						if (++attempts === 1) throw new Error("watch refused");
						signals.push(context.abortSignal!);
						await gate.promise;
						return ref.view.watch(context);
					},
				},
			},
			now,
		);
		const stop = model.follow(actionOverlap);
		await settle();
		assert.equal(model.state(), "failed");
		stop();
		const close = model.follow(actionOverlap);
		assert.equal(model.state(), "waiting", "a fresh follow waits");
		model.retry(actionOverlap);
		gate.resolve();
		await settle();
		close();
		assert.equal(signals.length, 1, "one watch");
		assert.ok(
			signals.every((signal) => signal.aborted),
			"and it ended with the last follower",
		);
	});
});

describe("the conversation's model and its live slices", () => {
	// A part listening to a live slice alone (the composer's `busy`) holds the feed, and its hold follows the view.
	it("a follower's live slice listener hears the view; a listener alone follows nothing", async () => {
		const { ref, state } = feed(2);
		state.value = view(1, 2, { "pi.live": { run: { taskId: 1, inputs: [], turns: 1 } } });
		const model = new ConversationModel(ref, now);
		const unsubscribe = model.live.subscribe("busy", () => {});
		await settle();
		assert.equal(state.watches, 0);
		const stop = model.follow(actionOverlap);
		await settle();
		assert.equal(state.watches, 1);
		assert.equal(model.live.get("busy"), true);
		stop();
		unsubscribe();
		assert.equal(state.stops, 1);
	});

	it("the first view's live slices show with its rows, before any frame", async () => {
		const { ref, state } = feed(2);
		const slot = { callId: "s", name: "codemode", status: "running" };
		state.value = view(1, 2, { "pi.live": { tools: [slot] } });
		// Frames that never come: what shows at "ready" must not wait for one.
		const model = new ConversationModel(ref, () => () => {});
		const seen: unknown[] = [];
		const unsubscribe = model.subscribe(() =>
			seen.push(model.state() === "ready" ? model.live.get("slot:s") : undefined),
		);
		const stop = model.follow(actionOverlap);
		await settle();
		assert.deepEqual(seen, [slot]);
		stop();
		unsubscribe();
	});
});
