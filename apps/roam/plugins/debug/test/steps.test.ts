// A conversation's entries as the trace's steps (`steps.ts`): per message its role, times, model, tokens, calls,
// sizes and a one-line preview, never its whole text.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { stepOf } from "../steps.ts";
import { CONVERSATION, entry, response } from "./entries.ts";

describe("steps", () => {
	it("summarizes a model response: its request, tokens, cost, sizes and calls", () => {
		const step = stepOf(CONVERSATION[2]!);
		assert.equal(step.entry, 3);
		assert.equal(step.kind, "pi.assistant");
		const [message] = step.messages;
		assert.equal(message?.role, "assistant");
		if (message?.role !== "assistant") return;
		assert.equal(message.at, 1100);
		assert.equal(message.durationMs, 400);
		assert.deepEqual(message.usage, {
			input: 100,
			output: 50,
			cacheRead: 900,
			cacheWrite: 0,
			reasoning: null,
			cost: 0.01,
		});
		assert.equal(message.thinkingChars, 3);
		assert.deepEqual(message.calls, [
			{ id: "c1", name: "codemode", bytes: JSON.stringify({ code: "return 1" }).length },
		]);
	});

	it("keeps a script's calls with their arguments, durations and outcomes", () => {
		const [message] = stepOf(CONVERSATION[3]!).messages;
		assert.equal(message?.role, "toolResult");
		if (message?.role !== "toolResult") return;
		assert.equal(message.tool, "codemode");
		assert.deepEqual(
			message.nested.map((call) => [call.name, call.args, call.status, call.durationMs, call.error]),
			[
				["read", '{"path":"a.ts"}', "ok", 100, null],
				["bash", '{"command":"false"}', "error", 50, "exit 1"],
			],
		);
	});

	it("keeps the nested calls a tool recorded in pi-ai's record, arguments left out when omitted", () => {
		const result = entry(10, "pi.tool-result", [
			{
				role: "toolResult",
				toolCallId: "c9",
				toolName: "batch",
				content: [],
				isError: false,
				timestamp: 1,
				nestedCalls: {
					calls: [
						{ id: "n1", name: "read", arguments: { path: "a.ts" }, status: "ok", durationMs: 7 },
						{ id: "n2", name: "write", argumentsBytes: 90_000, status: "unfinished" },
					],
					complete: false,
				},
			},
		]);
		const [message] = stepOf(result).messages;
		if (message?.role !== "toolResult") return assert.fail("a tool result");
		assert.deepEqual(
			message.nested.map((call) => [call.name, call.args, call.status, call.durationMs]),
			[
				["read", '{"path":"a.ts"}', "ok", 7],
				["write", null, "unfinished", null],
			],
		);
		assert.equal(message.nestedComplete, false);
	});

	it("says what a prompt change set and removed", () => {
		const [message] = stepOf(CONVERSATION[4]!).messages;
		assert.equal(message?.role, "system");
		if (message?.role !== "system") return;
		assert.deepEqual([message.sections, message.removed], [["machine"], ["gone"]]);
	});

	it("previews text on one line, cut to its start", () => {
		const [input] = stepOf(CONVERSATION[1]!).messages;
		assert.equal(input?.role === "user" ? input.preview : undefined, "Look at this");
		const long = stepOf(entry(10, "pi.assistant", [response(1, 1, "word ".repeat(100), [])])).messages[0];
		assert.equal(long?.role === "assistant" ? long.preview.length : 0, 160);
		assert.equal(long?.role === "assistant" ? long.textChars : 0, 500);
	});
});
