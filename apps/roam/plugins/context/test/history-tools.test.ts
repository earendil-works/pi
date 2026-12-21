// The context tools' history tools and handoff with the real search worker, SQLite and Code Mode, given by Pi's seeded
// context tools: model-context boundaries, scope and incomplete indexing.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { binaryCodec, BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { conversationKey, INPUT_ENTRY, type InputAuthor, inputDraft } from "@earendil-works/pi-roam/v1/harness";
import { SearchHistory } from "@earendil-works/pi-roam/v1/search";
import {
	ids,
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	testHarness,
	testServer,
} from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxToolCall, type Message } from "@earendil-works/pi-roam/v1/worker";
import { eventually } from "../../../test/until.ts";
import { READ_TOOL, SEARCH_TOOL } from "../own.ts";

/** The context plugin, and the search plugin whose worker feeds the index. */
const PLUGINS = [
	fileURLToPath(new URL("../", import.meta.url)),
	fileURLToPath(new URL("../../search/", import.meta.url)),
];

/** How far the index scanned conversation `conversation` of `h`'s session, as the worker's own search reads it. */
async function indexedThrough(h: TestHarness, conversation: ReturnType<typeof conversationKey>): Promise<number> {
	const history = await h.host.get(SearchHistory, {}, context);
	return (await history.search({ query: "indexed", conversation, limit: 1 }, context)).indexedThrough;
}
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
	return scriptResult(h);
}

/** The latest script result, as the next request received it. */
function scriptResult(h: TestHarness): unknown {
	const result = h.results().findLast(({ tool }) => tool === "codemode");
	assert.ok(result);
	assert.equal(result.isError, false, result.text);
	return JSON.parse(result.text.slice(result.text.indexOf("{")));
}

describe("Code Mode history", () => {
	it("finds originals before compaction and after the model hands off to a fresh context", async () => {
		server = await testServer({ plugins: [TEST_MODEL_PROVIDER] }, context);
		const h = await testHarness(server, { plugins: PLUGINS }, context);
		harness = h;
		const { durable } = await h.harness(context);
		const root = await durable.root(context);
		const agent = await root.agent(context);
		const names = [SEARCH_TOOL, READ_TOOL];
		assert.ok(names.every((name) => agent.callable.some((tool) => tool.name === name)));
		assert.ok(agent.tools.every(({ name }) => !names.includes(name)));
		assert.ok(agent.tools.some(({ name }) => name === "handoff"));
		assert.ok(
			agent.callable.every(({ name }) => name !== "handoff"),
			"handoff is never callable by tools",
		);
		await assert.rejects(server.host.get(SearchHistory, {}, context), /worker only/);

		const early = "The zebrafish migration plan is the original.";
		h.respond([fauxAssistantMessage("Noted."), fauxAssistantMessage("Noted again.")]);
		assert.equal((await h.ask(early, context)).status, "done");
		assert.equal((await h.ask("Another topic.", context)).status, "done");
		const history = await h.host.get(SearchHistory, {}, context);
		const conversation = conversationKey(root.id);
		const [hit] = await eventually(
			async () => (await history.search({ conversation, query: "zebrafish", limit: 10 }, context)).hits,
			(hits) => hits.length === 1,
		);
		assert.ok(hit);
		const entry = hit.entry;
		assert.deepEqual(
			await script(
				h,
				"const r = await tools.pi__context__tools__read({ mode: 'tail' }); return { entries: r.entries, notes: r.notes };",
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
		assert.match(h.sections().get("history") ?? "", /earlier details.*still stored.*Search and read.*don't guess/);
		await eventually(
			() => indexedThrough(h, conversation),
			(through) => through >= current.id,
		);
		const before = current.id + 1;
		assert.deepEqual(
			await script(
				h,
				`
			const found = await tools.pi__context__tools__search({ query: 'zebra*' });
			const all = await tools.pi__context__tools__search({ query: 'zebrafish', before: ${before} });
			const read = await tools.pi__context__tools__read({ mode: 'items', entries: found.hits.map(h => h.entry), around: 0 });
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

		const other = await durable.createConversation({ ownership: { kind: "ownerless" } }, context);
		const foreign = await other.commit(
			(tx) =>
				tx.appendEntry(other.id, {
					kind: "pi.user",
					model: [{ role: "user", content: "Not part of this conversation.", timestamp: 0 }],
				}),
			context,
		);
		const otherBefore = await other.context(context);
		const handoff = "Continue after the handoff.\nGoal: verify the original plan.";
		const recover = `
			const found = await tools.pi__context__tools__search({ query: 'zebrafish' });
			const original = await tools.pi__context__tools__read({ mode: 'items', entries: [${entry}, ${foreign.id}] });
			const tail = await tools.pi__context__tools__read({ mode: 'tail', count: 20 });
			return { boundary: found.before, found: found.hits.some(e => e.entry === ${entry}),
				originals: original.entries.map(e => e.text), tailBoundary: tail.boundary,
				hasEarlier: tail.entries.some(e => e.entry === ${current.id}),
				onlyBefore: tail.entries.every(e => e.entry < tail.boundary) };
		`;
		let carried: Message[] = [];
		h.respond([
			fauxAssistantMessage([fauxToolCall("handoff", { text: handoff })], { stopReason: "toolUse" }),
			({ messages }) => {
				carried = messages.filter((message) => message.role !== "system");
				return fauxAssistantMessage([fauxToolCall("codemode", { code: recover })], { stopReason: "toolUse" });
			},
			fauxAssistantMessage("Continued in a fresh context."),
		]);
		assert.equal((await h.ask("Hand this off now.", context)).status, "done", "the same run continues to an answer");
		assert.deepEqual(
			carried.map(({ role }) => role),
			["user"],
			"only the handoff text starts the next request",
		);
		assert.equal(carried[0]?.content, handoff);
		assert.match(h.sections().get("history") ?? "", /earlier details.*still stored.*Search and read.*don't guess/);
		const after = (await root.entries({}, 20, undefined, context)).items;
		const resets = after.filter(({ kind }) => kind === "pi.reset");
		assert.equal(resets.length, 1, "one Durable reset for the handoff");
		const reset = resets[0]!;
		assert.equal(reset.head, reset.id);
		assert.equal(reset.model?.[0]?.content, handoff);
		const acknowledgment = after
			.flatMap((each) => each.model ?? [])
			.find((message) => message.role === "toolResult" && message.toolName === "handoff");
		assert.deepEqual(acknowledgment?.content, [
			{ type: "text", text: "Handing off: a new context starts with your text." },
		]);
		assert.deepEqual(scriptResult(h), {
			boundary: reset.id,
			found: true,
			originals: [early],
			tailBoundary: reset.id,
			hasEarlier: true,
			onlyBefore: true,
		});
		assert.deepEqual(await other.context(context), otherBefore, "a handoff never changes another conversation");
	});

	it("keeps handoff out of Code Mode and refuses invalid notes without resetting", async () => {
		server = await testServer({ plugins: [TEST_MODEL_PROVIDER] }, context);
		const h = await testHarness(server, { plugins: PLUGINS }, context);
		harness = h;
		const root = await (await h.harness(context)).durable.root(context);
		const denied = await script(
			h,
			`
			const names = (await searchTools('handoff')).map(tool => tool.name);
			let refused = false;
			try { await tools.handoff({ text: 'Not a valid caller.' }); } catch { refused = true; }
			return { discoverable: names.includes('handoff'), refused };
		`,
		);
		assert.deepEqual(denied, { discoverable: false, refused: true });
		h.respond([
			fauxAssistantMessage(
				[
					fauxToolCall("handoff", {}, { id: "missing" }),
					fauxToolCall("handoff", { text: null }, { id: "null" }),
					fauxToolCall("handoff", { text: false }, { id: "boolean" }),
					fauxToolCall("handoff", { text: 42 }, { id: "number" }),
					fauxToolCall("handoff", { text: "" }, { id: "empty" }),
					fauxToolCall("handoff", { text: " \n\t" }, { id: "blank" }),
					fauxToolCall("handoff", { text: "x".repeat(100_001) }, { id: "too-long" }),
				],
				{ stopReason: "toolUse" },
			),
			fauxAssistantMessage("No handoff."),
		]);
		assert.equal((await h.ask("Check the handoff bounds.", context)).status, "done");
		const entries = (await root.entries({}, 20, undefined, context)).items;
		const results = entries
			.flatMap((each) => each.model ?? [])
			.filter((message) => message.role === "toolResult")
			.filter(({ toolName }) => toolName === "handoff");
		assert.deepEqual(
			Object.fromEntries(results.map(({ toolCallId, isError }) => [toolCallId, isError])),
			{ missing: true, null: true, boolean: true, number: true, empty: true, blank: true, "too-long": true },
			"malformed handoff arguments are rejected without coercion",
		);
		assert.ok(entries.every(({ kind }) => kind !== "pi.reset"));
		const oversized = results.find(({ toolCallId }) => toolCallId === "too-long")!;
		const error = oversized.content.flatMap((part) => (part.type === "text" ? [part.text] : [])).join("");
		assert.match(error, /non-blank string.*100,000 characters/);
		assert.ok(error.length < 256, "an oversized handoff does not echo the rejected note back to the model");
	});

	it("only gives history guidance when Code Mode can search and read the earlier entries", async () => {
		server = await testServer({ plugins: [TEST_MODEL_PROVIDER] }, context);
		const h = await testHarness(server, { plugins: PLUGINS }, context);
		harness = h;
		const root = await (await h.harness(context)).durable.root(context);
		const ask = async () => {
			h.respond([fauxAssistantMessage("Done.")]);
			assert.equal((await h.ask("What can I use?", context)).status, "done");
			return h.sections().has("history");
		};
		assert.equal(await ask(), true);
		const agent = await root.agent(context);
		const handoff = agent.tools.find(({ name }) => name === "handoff")!;
		const read = agent.callable.find(({ name }) => name === READ_TOOL)!;
		await root.configure({ modelTools: [handoff] }, context);
		assert.equal(await ask(), false, "no Code Mode");
		await root.configure({ modelTools: null, tools: { remove: [read] } }, context);
		assert.equal(await ask(), false, "Code Mode cannot read history");
	});

	it("labels recorded senders consistently in search hits and exact quotes", async () => {
		server = await testServer({ plugins: [TEST_MODEL_PROVIDER] }, context);
		const h = await testHarness(server, { plugins: PLUGINS }, context);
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
		await eventually(
			() => indexedThrough(h, conversation),
			(indexed) => indexed >= through,
		);
		assert.deepEqual(
			await script(
				h,
				`
			const found = await tools.pi__context__tools__search({ query: 'attributionprobe', before: ${through + 1} });
			const read = await tools.pi__context__tools__read({ mode: 'items', entries: found.hits.map(h => h.entry), around: 0 });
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
							// The worker's holds of the search plugin's objects but its history search: its feed.
							if (
								message.kind === "hold" &&
								message.type.startsWith("pi.search.") &&
								message.type !== SearchHistory.name
							)
								return;
							callback(bytes);
						}),
				},
				options,
				ctx,
			),
		);
		const h = await testHarness(t, { plugins: PLUGINS }, context);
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
			const docs = await api('pi__context__tools');
			const found = await tools.pi__context__tools__search({ query: 'unindexed', before: ${original.id + 1} });
			const item = await tools.pi__context__tools__read({ mode: 'items', entries: [${original.id}] });
			const tail = await tools.pi__context__tools__read({ mode: 'tail', count: 1 });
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
		const h = await testHarness(server, { plugins: PLUGINS }, context);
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
			const page = await tools.pi__context__tools__read({ mode: 'range', from: ${first}, to: ${second} });
			const next = await tools.pi__context__tools__read({ mode: 'range', cursor: page.next });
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
