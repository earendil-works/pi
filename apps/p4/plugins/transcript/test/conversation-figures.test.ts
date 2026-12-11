// The figures' derivation from a conversation's committed state (`conversation-figures.ts`, pure): nothing said is
// all empty; the context is the newest measured request plus estimates of what came after it (pi-ai's 3.5 characters a
// token), an answer Durable leaves out of the context measures nothing, a head marker (a compaction) ends the walk with
// its own messages and the entries it keeps estimated, an earlier page or a gap ends what is held, a mention's
// expansion the feed emptied counts as what it held; the newest request is found across a compaction and its usage
// gives the cache hit rate; the ledger's buckets sum to what the conversation spent. The page's copies of
// Durable's and pi-ai's measures give the originals' numbers for the same transcripts.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ids } from "@earendil-works/p4/v1/testing";
import type { EntryRecord, TranscriptItem } from "@earendil-works/p4/v1/web";
import type { ContextView } from "@earendil-works/pi-durable";
// Durable's measure itself: not exported by Durable, so read from its source (the copy's original, pinned below).
import { estimateContext } from "../../../../../packages/durable/src/harness/compaction.ts";
import { cacheHitRate, conversationFigures, promptOf, type Usage, type UsageLedger } from "../conversation-figures.ts";

let id = 0;

/** An entry of `kind` with `model` messages (`head`: a head marker's first kept entry). */
const entry = (kind: string, model: readonly object[], head?: number): TranscriptItem => ({
	kind: "entry",
	entry: {
		id: ids.entry(++id),
		conversationId: 1,
		kind,
		model,
		...(head === undefined ? {} : { head: ids.entry(head) }),
	} as EntryRecord,
});

/** A usage of a prompt split as given, `output` tokens and `total` dollars. */
const usage = (cacheRead: number, cacheWrite: number, input: number, output = 0, total = 0): Usage => ({
	input,
	output,
	cacheRead,
	cacheWrite,
	totalTokens: input + output + cacheRead + cacheWrite,
	cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total },
});

const NONE = usage(0, 0, 0);
/** `chars` characters of text: `chars / 3.5` tokens, rounded up. */
const text = (chars: number) => "x".repeat(chars);
const user = (chars: number) => entry("pi.user", [{ role: "user", content: text(chars), timestamp: id }]);
const answer = (spent: Usage, chars = 7, stopReason = "stop") =>
	entry("pi.assistant", [
		{ role: "assistant", content: [{ type: "text", text: text(chars) }], usage: spent, stopReason, timestamp: id },
	]);
const result = (chars: number) =>
	entry("pi.tool-result", [
		{ role: "toolResult", toolCallId: "c", toolName: "read", content: [{ type: "text", text: text(chars) }] },
	]);

describe("the context's size", () => {
	it("is 0 with nothing said, and no request or spend is known", () => {
		assert.deepEqual(conversationFigures([], undefined), { context: 0, last: undefined, spent: undefined });
	});

	it("before the first answer, estimates what was said: 3.5 characters a token, rounded up", () => {
		id = 0;
		assert.equal(conversationFigures([user(7), user(8)], undefined).context, 2 + 3);
	});

	it("is the newest measured request plus estimates of the entries after it", () => {
		id = 0;
		const items = [user(70), answer(usage(900, 50, 10, 40)), result(35), result(7)];
		assert.equal(conversationFigures(items, undefined).context, 1000 + 10 + 2);
	});

	it("skips an answer Durable leaves out of the context (aborted, failed): neither measured nor estimated", () => {
		id = 0;
		const items = [answer(usage(500, 0, 0)), user(7), answer(usage(900, 0, 0), 70, "aborted")];
		assert.equal(conversationFigures(items, undefined).context, 500 + 2);
	});

	it("after a head marker, measures nothing before it: its messages and the entries it keeps, estimated", () => {
		id = 0;
		const kept = user(7); // entry 1, the first the marker keeps
		const items = [
			kept,
			answer(usage(5000, 0, 0), 35), // entry 2, measured before the compaction: no longer counts
			entry("pi.compaction", [{ role: "user", content: text(70), timestamp: 3 }], 1), // entry 3
			user(14), // entry 4
		];
		assert.equal(conversationFigures(items, undefined).context, 4 + 20 + 2 + 10);
	});

	it("ends at an earlier page or a gap: what the page doesn't hold isn't counted", () => {
		id = 0;
		const items: TranscriptItem[] = [{ kind: "earlier" }, user(7), user(7)];
		assert.equal(conversationFigures(items, undefined).context, 4);
	});

	it("counts a mention's expansion the feed emptied as what it held: a text's characters, an image", () => {
		id = 0;
		const emptied = (held: unknown) => ({ type: "text", text: "", emptied: held });
		const input = entry("pi.harness.input", [
			{
				role: "user",
				content: [
					{ type: "text", text: text(7) },
					emptied({ type: "text", chars: 35_000 }),
					emptied({ type: "image" }),
					// Off the wire: a size of no known shape counts as the empty text it is.
					emptied({ type: "text", chars: "many" }),
					emptied("35000"),
				],
				timestamp: 2,
			},
		]);
		const items = [answer(usage(1000, 0, 0)), input];
		assert.equal(conversationFigures(items, undefined).context, 1000 + Math.ceil((7 + 35_000 + 4800) / 3.5));
	});

	it("counts a thinking block, a tool call's name and arguments, and an image as 4,800 characters", () => {
		id = 0;
		const items = [
			entry("pi.assistant", [
				{
					role: "assistant",
					content: [
						{ type: "thinking", thinking: text(7) },
						{ type: "toolCall", id: "c", name: "read", arguments: { p: "x" } },
					],
					usage: NONE,
					stopReason: "toolUse",
					timestamp: 1,
				},
			]),
			entry("pi.tool-result", [
				{
					role: "toolResult",
					toolCallId: "c",
					toolName: "read",
					content: [{ type: "image", data: "", mimeType: "" }],
				},
			]),
		];
		// 7 + 4 + 9 ({"p":"x"}) = 20 characters: 6 tokens; the image 4,800: 1,372.
		assert.equal(conversationFigures(items, undefined).context, 6 + 1372);
	});
});

describe("the newest request", () => {
	it("is the newest answer that reported a prompt; its cache hit rate the prompt's share read from the cache", () => {
		id = 0;
		const newest = usage(990, 5, 5, 20, 0.01);
		const items = [answer(usage(100, 0, 0)), answer(newest), answer(NONE, 7, "aborted")];
		const { last } = conversationFigures(items, undefined);
		assert.equal(last, newest);
		assert.equal(promptOf(newest), 1000);
		assert.equal(cacheHitRate(newest), 0.99);
		assert.equal(cacheHitRate(NONE), undefined);
	});

	it("is found across a compaction, whose head ends only the context's measure", () => {
		id = 0;
		const measured = usage(990, 5, 5, 20, 0.01);
		const items = [
			answer(measured, 7), // entry 1, kept by the marker
			entry("pi.compaction", [{ role: "user", content: text(70), timestamp: 2 }], 1),
		];
		const { context, last } = conversationFigures(items, undefined);
		assert.equal(last, measured, "the last request's usage stays");
		assert.equal(context, 2 + 20, "the context estimated from the marker on, not the measure before it");
	});
});

describe("what the conversation spent", () => {
	it("sums every bucket of the ledger, models' and tools'", () => {
		const ledger: UsageLedger = {
			models: { "faux/a": usage(100, 10, 1, 5, 0.5), "faux/b": usage(50, 0, 2, 1, 0.25) },
			tools: { generate: usage(0, 0, 3, 0, 1) },
		};
		const { spent } = conversationFigures([], ledger);
		assert.equal(spent?.cacheRead, 150);
		assert.equal(spent?.input, 6);
		assert.equal(spent?.cost.total, 1.75);
		assert.equal(cacheHitRate(spent!), 150 / 166);
	});
});

describe("the copies of Durable's and pi-ai's measures", () => {
	/** Transcripts of every kind the copies count, each built from entry 1 on. */
	const transcripts: Record<string, () => TranscriptItem[]> = {
		"inputs only": () => [user(7), user(8)],
		"a measured answer and results after it": () => [user(70), answer(usage(900, 50, 10, 40)), result(35), result(7)],
		"a measure without totalTokens": () => [answer({ ...usage(300, 20, 5, 9), totalTokens: 0 }), user(10)],
		"an aborted answer, left out": () => [answer(usage(500, 0, 0)), user(7), answer(usage(900, 0, 0), 70, "aborted")],
		"a head marker and the entries it keeps": () => [
			user(7),
			answer(usage(5000, 0, 0), 35),
			entry("pi.compaction", [{ role: "user", content: text(70), timestamp: 3 }], 1),
			user(14),
		],
		"thinking, a tool call, an image": () => [
			entry("pi.assistant", [
				{
					role: "assistant",
					content: [
						{ type: "thinking", thinking: text(7) },
						{ type: "text", text: text(3) },
						{ type: "toolCall", id: "c", name: "read", arguments: { path: "src/index.ts" } },
					],
					usage: NONE,
					stopReason: "toolUse",
					timestamp: 1,
				},
			]),
			entry("pi.tool-result", [
				{
					role: "toolResult",
					toolCallId: "c",
					toolName: "read",
					content: [
						{ type: "text", text: text(11) },
						{ type: "image", data: "", mimeType: "image/png" },
					],
				},
			]),
		],
		"a system message: texts, sections, tools": () => [
			entry("pi.system", [
				{
					role: "system",
					content: [
						{ type: "text", text: text(5) },
						{ type: "text", text: text(6) },
					],
					sections: { a: text(9), gone: null, empty: "" },
					toolsAdded: [{ name: "read", description: "Reads a file.", parameters: { type: "object" } }],
					toolsRemoved: [],
					timestamp: 1,
				},
			]),
			user(4),
		],
	};

	for (const [name, transcript] of Object.entries(transcripts)) {
		it(`matches Durable's estimateContext: ${name}`, () => {
			id = 0;
			const items = transcript();
			assert.equal(conversationFigures(items, undefined).context, estimateContext(contextView(items), []));
		});
	}
});

/** Answers Durable leaves out of the model's context (its `EXCLUDED_STOP_REASONS`). */
const EXCLUDED: ReadonlySet<string> = new Set(["aborted", "error", "deferred"]);

/**
 * Durable's context view of `items` as `readContext` selects it for a transcript without edits, its tool results in
 * order: the newest head marker, then the entries from its head on but markers, each with its messages but the
 * excluded answers.
 */
function contextView(items: readonly TranscriptItem[]): ContextView {
	const entries = items.flatMap((item) => (item.kind === "entry" ? [item.entry] : []));
	const head = entries.findLast((entry) => entry.head !== undefined);
	const active =
		head?.head === undefined
			? entries
			: [head, ...entries.filter((entry) => entry.head === undefined && entry.id >= head.head!)];
	const contributions = active.map((entry) =>
		(entry.model ?? []).filter((message) => message.role !== "assistant" || !EXCLUDED.has(message.stopReason)),
	);
	return { head, entries: active, contributions, messages: contributions.flat() };
}
