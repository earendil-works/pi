// Durable entries as a session stores them, for the debug plugin's tests: an input, model responses with tool calls,
// tool results (one a script's, with the calls it made), a prompt change and a compaction.

import type { AssistantMessage, EntryRecord, JsonObject, Message } from "@earendil-works/pi-roam/v1/worker";

/** A model response's usage: `input` fresh, `cacheRead` from the cache, `output` out, at a cost of `cost`. */
export function usage(input: number, cacheRead: number, output: number, cost: number): AssistantMessage["usage"] {
	return {
		input,
		output,
		cacheRead,
		cacheWrite: 0,
		totalTokens: input + cacheRead + output,
		cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: cost },
	};
}

/** Entry `id` of kind `kind` holding `model`. */
export function entry(
	id: number,
	kind: string,
	model: readonly Message[],
	extra: Partial<EntryRecord> = {},
): EntryRecord {
	// Cast: Durable's ids are branded numbers; a test makes its own.
	return { id, conversationId: 1, kind, model, ...extra } as unknown as EntryRecord;
}

/** A model response at `at` taking `durationMs`, saying `text` and calling `calls`. */
export function response(
	at: number,
	durationMs: number,
	text: string,
	calls: readonly { id: string; name: string; arguments: JsonObject }[],
	used = usage(100, 900, 50, 0.01),
): AssistantMessage {
	return {
		role: "assistant",
		content: [
			{ type: "thinking", thinking: "hmm" },
			{ type: "text", text },
			...calls.map((call) => ({ type: "toolCall" as const, ...call })),
		],
		api: "anthropic-messages",
		provider: "anthropic",
		model: "claude",
		usage: used,
		stopReason: calls.length > 0 ? "toolUse" : "stop",
		timestamp: at,
		durationMs,
	};
}

/** A conversation: an input at 1000, a call of `codemode` whose script made two calls, a prompt change, the answer. */
export const CONVERSATION: readonly EntryRecord[] = [
	entry(1, "pi.system", [
		{ role: "system", content: "", sections: { identity: "<identity>\nPi\n</identity>" }, timestamp: 900 },
	]),
	entry(2, "pi.harness.input", [{ role: "user", content: "Look   at\nthis", timestamp: 1000 }]),
	entry(3, "pi.assistant", [
		response(1100, 400, "", [{ id: "c1", name: "codemode", arguments: { code: "return 1" } }]),
	]),
	entry(4, "pi.tool-result", [
		{
			role: "toolResult",
			toolCallId: "c1",
			toolName: "codemode",
			content: [{ type: "text", text: "1" }],
			isError: false,
			timestamp: 1800,
			durationMs: 300,
			// Code mode's details: the calls its script made (Durable's `CodemodeToolDetails`).
			details: {
				calls: [
					{ id: 1, name: "read", args: '{"path":"a.ts"}', status: "ok", durationMs: 100 },
					{ id: 2, name: "bash", args: '{"command":"false"}', status: "error", durationMs: 50, error: "exit 1" },
				],
			},
		},
	]),
	entry(5, "pi.system", [
		{ role: "system", content: "", sections: { machine: "<machine>\nm\n</machine>", gone: null }, timestamp: 1850 },
	]),
	entry(6, "pi.assistant", [response(1900, 600, "Done.", [], usage(10, 1200, 20, 0.02))]),
	entry(7, "pi.compaction", [{ role: "user", content: "summary", timestamp: 2600 }], {
		head: 6,
	} as Partial<EntryRecord>),
	entry(8, "pi.harness.input", [
		{ role: "user", content: '<sender kind="person" person="p1" name="Ann &amp; Bo"/>Again', timestamp: 3000 },
	]),
	entry(9, "pi.assistant", [response(3100, 100, "Yes.", [], usage(5, 300, 5, 0.001))]),
];
