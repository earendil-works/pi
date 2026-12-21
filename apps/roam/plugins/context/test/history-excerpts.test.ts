// Excerpts keep authors and model-context markers but omit hidden material and bound the rendered text.

import assert from "node:assert/strict";
import { it } from "node:test";
import { inputDraft } from "@earendil-works/pi-roam/v1/harness";
import { WorkspaceMention } from "@earendil-works/pi-roam/v1/mentions";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import {
	type EntryDraft,
	type EntryRecord,
	fauxAssistantMessage,
	fauxText,
	fauxThinking,
	fauxToolCall,
	ROOT_CONVERSATION_ID,
} from "@earendil-works/pi-roam/v1/worker";
import { excerptPage, linePrefix, READ_BUDGET } from "../history-excerpts.ts";

function entry(id: number, draft: Omit<EntryDraft, "head">): EntryRecord {
	return { conversationId: ROOT_CONVERSATION_ID, id: ids.entry(id), ...draft };
}

it("quotes the recorded sender and said text, not the sender block or mention expansions", () => {
	const input = inputDraft({ kind: "person", person: ids.person("ann"), name: "Ann" }, "See @brief", [
		{
			mention: {
				type: WorkspaceMention.name,
				subject: { workspace: ids.workspace("work") },
				label: "brief",
				at: 4,
				end: 10,
				outcome: "expanded",
			},
			content: [{ type: "text", text: "private expansion" }],
		},
	]);
	const { entries } = excerptPage([
		entry(1, { ...input.entry, model: [{ role: "user", content: [...input.content], timestamp: 0 }] }),
		entry(2, {
			kind: "pi.user",
			model: [{ role: "user", content: [{ type: "image", mimeType: "image/png", data: "bytes" }], timestamp: 0 }],
		}),
	]);
	assert.deepEqual(entries, [
		{ entry: 1, role: "user", author: "Ann", text: "See @brief" },
		{ entry: 2, role: "user", text: "[image]" },
	]);
});

it("shows tool names, status, thinking placeholders and context markers without returning internal contents", () => {
	const call = fauxToolCall("read", { path: "concealed-argument" }, { id: "call" });
	const { entries } = excerptPage([
		entry(1, {
			kind: "pi.assistant",
			model: [fauxAssistantMessage([fauxThinking("concealed-thought"), fauxText("Looking."), call])],
		}),
		entry(2, {
			kind: "pi.tool-result",
			model: [
				{
					role: "toolResult",
					toolCallId: call.id,
					toolName: "read",
					content: [fauxText("concealed-result")],
					isError: false,
					timestamp: 0,
				},
			],
		}),
		entry(3, { kind: "pi.compaction", model: [{ role: "user", content: "concealed-summary", timestamp: 0 }] }),
		entry(4, { kind: "pi.reset", model: [{ role: "user", content: "Continue.", timestamp: 0 }] }),
		entry(5, { kind: "pi.reset" }),
	]);
	assert.deepEqual(entries, [
		{ entry: 1, role: "assistant", text: "[thinking]\nLooking.\n[tool: read, done]" },
		{ entry: 3, role: "marker", text: "[context compacted here]" },
		{ entry: 4, role: "marker", text: "[new context, handoff]\nContinue." },
		{ entry: 5, role: "marker", text: "[new context]" },
	]);
});

it("cuts a later entry or clips an oversized first entry, accounting for the quote's prefix", () => {
	const user = (id: number, size: number) =>
		entry(id, { kind: "pi.user", model: [{ role: "user", content: "x".repeat(size), timestamp: 0 }] });
	const cut = excerptPage([user(1, 30_000), user(2, 30_000), user(3, 5)]);
	assert.deepEqual(
		cut.entries.map(({ entry }) => entry),
		[1],
	);
	assert.equal(cut.truncated, true);
	assert.equal(cut.omitted, 2);
	const clipped = excerptPage([user(1, READ_BUDGET + 200)]);
	assert.equal(clipped.truncated, true);
	const [head] = clipped.entries;
	assert.ok(head);
	assert.equal(linePrefix(head).length + head.text.length + 1, READ_BUDGET);
});
