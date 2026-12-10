// The page's model of a held conversation (`conversation-model.ts`): it follows the feed's view while something
// subscribes (and stops after the last), merges every value into Durable's transcript (a value adding no entry keeps
// the items array: nothing is rebuilt per token), loads earlier pages through the feed's `entries` one at a time until
// the conversation's start, and hands the live documents to its live store; it keeps the conversation's spend ledger
// (`pi.usage`) and tells its subscribers once it changed, never for a value that kept it (a token); one model per feed,
// kept weakly.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { EntriesQuery } from "@earendil-works/p4/v1/sessions";
import { collected } from "../../../test/until.ts";
import { ConversationModel, ConversationModels, type FeedRef } from "../conversation-model.ts";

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
	let listener: ((call: { kind: "value"; value: unknown }) => void) | undefined;
	const state = { watches: 0, stops: 0, queries: [] as EntriesQuery[], value: null as unknown };
	const ref: FeedRef = {
		view: {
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
	return { ref, state, push: (value: unknown) => listener?.({ kind: "value", value }) };
}

/** A schedule the test runs (no frames in Node). */
const now = (flush: () => void) => {
	flush();
	return () => {};
};

describe("the conversation's model", () => {
	it("follows while subscribed; a value adding no entry keeps the items; earlier pages to the start", async () => {
		const { ref, state, push } = feed(160);
		state.value = view(111, 160);
		const model = new ConversationModel(ref, now);
		const heard: string[] = [];
		const stop = model.subscribe(() => heard.push(model.earlier()));
		await new Promise((resolve) => setImmediate(resolve));
		assert.equal(state.watches, 1);
		const items = model.items();
		assert.equal(items.length, 51, "the earlier marker and 50 entries");
		push({ ...view(111, 160), docs: { "pi.live": { generation: { attempt: 1, message: { content: [] } } } } });
		assert.equal(model.items(), items, "a token adds no entry: the same items");
		assert.ok(model.live.get("answer") !== undefined, "the live slice took it");
		model.loadEarlier();
		model.loadEarlier();
		assert.equal(model.earlier(), "loading");
		await new Promise((resolve) => setImmediate(resolve));
		assert.equal(state.queries.length, 1, "one load at a time");
		assert.deepEqual(state.queries[0], { maxEntry: 110, order: "descending", limit: 100 });
		model.loadEarlier();
		await new Promise((resolve) => setImmediate(resolve));
		assert.equal(model.earlier(), "start");
		assert.equal(model.items().length, 160);
		assert.deepEqual(heard.at(-1), "start");
		stop();
		assert.equal(state.stops, 1, "the last subscriber gone, the view is no longer followed");
	});

	it("keeps the ledger: a value with a new one is heard, a value that keeps it (a token) is not", async () => {
		const { ref, state, push } = feed(2);
		const ledger = { models: {}, tools: {} };
		state.value = view(1, 2, { "pi.usage": ledger });
		const model = new ConversationModel(ref, now);
		let heard = 0;
		const stop = model.subscribe(() => heard++);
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
	});

	it("is one per feed, let go of with its feed", async () => {
		const models = new ConversationModels(now);
		const { ref } = feed(1);
		assert.equal(models.of(ref), models.of(ref));
		const gone = (() => new WeakRef(models.of(feed(1).ref)))();
		assert.ok(await collected([gone]));
	});
});
