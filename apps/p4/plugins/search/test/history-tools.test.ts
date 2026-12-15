// The real search worker, SQLite and Code Mode: model-context boundaries, scope and incomplete indexing.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { binaryCodec, BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { conversationKey, INPUT_ENTRY, type InputAuthor, inputDraft } from "@earendil-works/p4/v1/harness";
import {
	ids,
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	testHarness,
	testServer,
} from "@earendil-works/p4/v1/testing";
import { fauxAssistantMessage, fauxToolCall } from "@earendil-works/p4/v1/worker";
import { eventually } from "../../../test/until.ts";
import { SearchIndex } from "../own.server.ts";
import { SearchFeed, SearchHistory } from "../own.ts";

const SEARCH = fileURLToPath(new URL("../", import.meta.url));
let server: TestServer | undefined;
let harness: TestHarness | undefined;

afterEach(async () => {
	try {
		await harness?.close(context);
	} finally {
		await server?.close(context);
		harness = undefined;
		server = undefined;
	}
});

/** Runs a Code Mode script and parses its returned JSON as seen by the faux model. */
async function script(h: TestHarness, code: string): Promise<unknown> {
	h.respond([
		fauxAssistantMessage([fauxToolCall("codemode", { code })], { stopReason: "toolUse" }),
		fauxAssistantMessage("Done."),
	]);
	assert.equal((await h.ask("Check the transcript.", context)).status, "done");
	const result = h.results().findLast(({ tool }) => tool === "codemode");
	assert.ok(result);
	assert.equal(result.isError, false, result.text);
	return JSON.parse(result.text.slice(result.text.indexOf("{")));
}

describe("Code Mode history", () => {
	it("finds the original before compaction, reads an item, and finds the tail before a Durable handoff", async () => {
		server = await testServer({ plugins: [TEST_MODEL_PROVIDER] }, context);
		const h = await testHarness(server, { plugins: [SEARCH] }, context);
		harness = h;
		const { durable } = await h.harness(context);
		const root = await durable.root(context);
		const agent = await root.agent(context);
		const names = ["history__search", "history__read"];
		assert.ok(names.every((name) => agent.callable.some((tool) => tool.name === name)));
		assert.ok(agent.tools.every(({ name }) => !names.includes(name) && !name.startsWith("history_")));
		assert.ok(agent.callable.every(({ name }) => !name.includes("handoff")));
		await assert.rejects(server.host.get(SearchHistory, {}, context), /worker only/);

		const early = "The zebrafish migration plan is the original.";
		h.respond([fauxAssistantMessage("Noted."), fauxAssistantMessage("Noted again.")]);
		assert.equal((await h.ask(early, context)).status, "done");
		assert.equal((await h.ask("Another topic.", context)).status, "done");
		const index = await server.host.get(SearchIndex, {}, context);
		const scope = { session: h.session, conversation: conversationKey(root.id) };
		const [hit] = await eventually(
			async () => (await index.history({ ...scope, query: "zebrafish", limit: 10 }, context)).hits,
			(hits) => hits.length === 1,
		);
		assert.ok(hit);
		const entry = hit.entry;
		assert.deepEqual(
			await script(
				h,
				"const r = await tools.history__read({ mode: 'tail' }); return { entries: r.entries, notes: r.notes };",
			),
			{
				entries: [],
				notes: ["No compaction or handoff yet: the whole conversation is in your context."],
			},
		);

		await root.configure({ compaction: { keepRecentTokens: 1 } }, context);
		h.respond([fauxAssistantMessage("A summary repeats zebrafish but is not searchable.")]);
		const compacted = await durable.waitForTask(await root.compact(undefined, context), context);
		assert.equal(compacted.state.outcome.status, "completed");
		const marker = await eventually(
			async () =>
				(await root.entries({}, 20, undefined, context)).items.find(({ kind }) => kind === "pi.compaction"),
			(entry) => entry !== undefined,
		);
		assert.ok(marker?.head && marker.head > entry);
		h.respond([fauxAssistantMessage("Current answer.")]);
		assert.equal((await h.ask("A zebrafish message still in context.", context)).status, "done");
		const current = (await root.entries({}, 5, undefined, context)).items.find(({ kind }) => kind === INPUT_ENTRY);
		assert.ok(current && current.id > marker.head);
		await eventually(
			() => index.bookmark(scope, context),
			(at) => at !== null && at.through >= current.id,
		);
		const before = current.id + 1;
		assert.deepEqual(
			await script(
				h,
				`
			const found = await tools.history__search({ query: 'zebra*' });
			const all = await tools.history__search({ query: 'zebrafish', before: ${before} });
			const read = await tools.history__read({ mode: 'items', entries: found.hits.map(h => h.entry), around: 0 });
			return { boundary: found.before, incomplete: found.incomplete, notes: found.notes, found: found.hits.map(h => h.entry),
				all: all.hits.map(h => h.entry).sort((a,b) => a-b), read: read.entries.map(e => [e.entry, e.role, e.text, !!e.author]) };
		`,
			),
			{
				boundary: marker.head,
				incomplete: false,
				notes: [],
				found: [entry],
				all: [entry, current.id],
				read: [[entry, "user", early, true]],
			},
		);

		await root.reset("Continue after the handoff.", context);
		const reset = (await root.entries({}, 1, undefined, context)).items[0];
		assert.ok(reset && reset.kind === "pi.reset");
		assert.deepEqual(
			await script(
				h,
				`
			const tail = await tools.history__read({ mode: 'tail', count: 20 });
			return { boundary: tail.boundary, hasEarlier: tail.entries.some(e => e.entry === ${current.id}),
				onlyBefore: tail.entries.every(e => e.entry < tail.boundary) };
		`,
			),
			{ boundary: reset.id, hasEarlier: true, onlyBefore: true },
		);
	});

	it("labels recorded senders consistently in search hits and exact quotes", async () => {
		server = await testServer({ plugins: [TEST_MODEL_PROVIDER] }, context);
		const h = await testHarness(server, { plugins: [SEARCH] }, context);
		harness = h;
		const root = await (await h.harness(context)).durable.root(context);
		const conversation = conversationKey(root.id);
		const helper = ids.conversation("2");
		const senders = [
			[{ kind: "conversation", main: true, conversation, name: "Planner" }, "main Planner"],
			[{ kind: "plugin", plugin: ids.plugin("fixture.probe"), name: "Build monitor" }, "plugin Build monitor"],
			[{ kind: "conversation", conversation: helper, name: "Reviewer" }, "subagent Reviewer"],
			[{ kind: "subagent", conversation: helper, name: "Reviewer", outcome: "answered" }, "subagent Reviewer"],
			[{ kind: "agent", session: ids.session("other"), name: "Other session" }, "session Other session"],
			[{ kind: "person", person: ids.person("anna"), name: "Anna" }, "Anna"],
		] satisfies readonly (readonly [InputAuthor, string])[];
		const entries = await root.commit(async (tx) => {
			const placed = [];
			for (const [i, [author, label]] of senders.entries()) {
				const text = `Synthetic attributionprobe input ${i + 1}.`;
				const draft = inputDraft(author, text, []);
				const { id } = await tx.appendEntry(root.id, {
					...draft.entry,
					model: [{ role: "user", content: draft.content, timestamp: i }],
				});
				placed.push({ entry: id, role: "user", author: label, text });
			}
			return placed;
		}, context);
		const through = entries.at(-1)!.entry;
		const index = await server.host.get(SearchIndex, {}, context);
		await eventually(
			() => index.bookmark({ session: h.session, conversation }, context),
			(at) => at !== null && at.through >= through,
		);
		assert.deepEqual(
			await script(
				h,
				`
			const found = await tools.history__search({ query: 'attributionprobe', before: ${through + 1} });
			const read = await tools.history__read({ mode: 'items', entries: found.hits.map(h => h.entry), around: 0 });
			return { hits: found.hits.sort((a,b) => a.entry-b.entry), entries: read.entries };
		`,
			),
			{
				hits: entries.map(({ text: snippet, ...entry }) => ({ ...entry, snippet })),
				entries,
			},
		);
	});

	it("reports an incomplete index and can still read original entries while indexing is unavailable", async (test) => {
		const t = await testServer({ plugins: [TEST_MODEL_PROVIDER] }, context);
		server = t;
		const accept = t.host.accept.bind(t.host);
		// Withhold only the ingestion hold: the tool's separate search RPC still runs against an empty index.
		test.mock.method(t.host, "accept", (...[link, options, ctx]: Parameters<typeof accept>) =>
			accept(
				{
					send: (bytes) => link.send(bytes),
					onClose: (callback) => link.onClose(callback),
					close: () => link.close(),
					onMessage: (callback) =>
						link.onMessage((bytes) => {
							const message = binaryCodec.decode(bytes);
							if (message.kind === "hold" && message.type === SearchFeed.name) return;
							callback(bytes);
						}),
				},
				options,
				ctx,
			),
		);
		const h = await testHarness(t, { plugins: [SEARCH] }, context);
		harness = h;
		const root = await (await h.harness(context)).durable.root(context);
		const original = await root.commit(
			(tx) =>
				tx.appendEntry(root.id, {
					kind: "pi.user",
					model: [{ role: "user", content: "The unindexed transcript.", timestamp: 0 }],
				}),
			context,
		);
		await root.reset("Continue after the handoff.", context);
		assert.deepEqual(
			await script(
				h,
				`
			const docs = await api('history');
			const found = await tools.history__search({ query: 'unindexed', before: ${original.id + 1} });
			const item = await tools.history__read({ mode: 'items', entries: [${original.id}] });
			const tail = await tools.history__read({ mode: 'tail', count: 1 });
			return {
				hits: found.hits, incomplete: found.incomplete,
				discoveryShowsGuidance: docs.includes('items for a known entry ID') || docs.includes('try one bounded read'),
				resultExplainsDirectRead: found.notes.some(note => note.includes('items for a known entry ID')),
				resultExplainsFallback: found.notes.some(note => note.includes('try one bounded read')),
				resultStatesTailLimit: found.notes.some(note => note.includes('omit count for 10 entries, or set count to at most 20')),
				item: item.entries.map(e => [e.entry, e.text]),
				tail: tail.entries.map(e => [e.entry, e.text]),
			};
		`,
			),
			{
				hits: [],
				incomplete: true,
				discoveryShowsGuidance: false,
				resultExplainsDirectRead: true,
				resultExplainsFallback: true,
				resultStatesTailLimit: true,
				item: [[original.id, "The unindexed transcript."]],
				tail: [[original.id, "The unindexed transcript."]],
			},
		);
	});

	it("continues a truncated range from the first omitted entry, retaining its upper bound", async () => {
		server = await testServer({ plugins: [TEST_MODEL_PROVIDER] }, context);
		const h = await testHarness(server, { plugins: [SEARCH] }, context);
		harness = h;
		const root = await (await h.harness(context)).durable.root(context);
		const [first, second] = await root.commit(async (tx) => {
			const append = (text: string) =>
				tx.appendEntry(root.id, {
					kind: "pi.user",
					model: [{ role: "user", content: text, timestamp: 0 }],
				});
			const first = await append("a".repeat(30_000));
			const second = await append("b".repeat(30_000));
			await append("Entry after the range.");
			return [first.id, second.id];
		}, context);
		assert.deepEqual(
			await script(
				h,
				`
			const page = await tools.history__read({ mode: 'range', from: ${first}, to: ${second} });
			const next = await tools.history__read({ mode: 'range', cursor: page.next });
			return { first: page.entries.map(e => [e.entry, e.text.length]), truncated: page.truncated,
				second: next.entries.map(e => [e.entry, e.text.length]), more: !!next.next };
		`,
			),
			{
				first: [[first, 30_000]],
				truncated: true,
				second: [[second, 30_000]],
				more: false,
			},
		);
	});
});
