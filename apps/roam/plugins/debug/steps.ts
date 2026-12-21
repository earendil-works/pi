// A conversation's entries summarized as steps for the debug view's trace: per model message its role, times, model,
// tokens, tool calls and sizes, never its whole text (a page of 200 entries stays small; a step's whole entry is a
// call of its own, `SessionDebug.entry`).

import {
	type AssistantMessage,
	CODEMODE_TOOL_NAME,
	type EntryRecord,
	type Message,
	type NestedToolCalls,
	type SystemMessage,
	type ToolResultMessage,
	type UserMessage,
} from "@earendil-works/pi-roam/v1/worker";
import type { NestedCall, Step, StepMessage, Usage } from "./own.ts";

/** How many characters of a message's text a step keeps as its preview. */
const PREVIEW_CHARS = 160;

/** `entry` as a step (see the file's head). */
export function stepOf(entry: EntryRecord): Step {
	return {
		entry: entry.id,
		kind: entry.kind,
		task: entry.byTaskId ?? null,
		head: entry.head ?? null,
		dataBytes: entry.data === undefined ? 0 : utf8Bytes(JSON.stringify(entry.data)),
		messages: (entry.model ?? []).map(messageOf),
	};
}

/** One model message as a step's (see `StepMessage`). */
function messageOf(message: Message): StepMessage {
	switch (message.role) {
		case "user":
			return userOf(message);
		case "assistant":
			return assistantOf(message);
		case "toolResult":
			return resultOf(message);
		case "system":
			return systemOf(message);
	}
}

/** A user message's step: its size and the start of its text. */
function userOf(message: UserMessage): StepMessage {
	const parts =
		typeof message.content === "string" ? [{ type: "text" as const, text: message.content }] : message.content;
	const text = parts.map((part) => (part.type === "text" ? part.text : "")).join("");
	return {
		role: "user",
		at: message.timestamp,
		chars: text.length,
		images: parts.filter((part) => part.type === "image").length,
		preview: preview(text),
	};
}

/** A model response's step: the request's model and time, its tokens, its tool calls. */
function assistantOf(message: AssistantMessage): StepMessage {
	let text = "";
	let thinkingChars = 0;
	const calls: { id: string; name: string; bytes: number }[] = [];
	for (const part of message.content) {
		if (part.type === "text") text += part.text;
		else if (part.type === "thinking") thinkingChars += part.thinking.length;
		else calls.push({ id: part.id, name: part.name, bytes: utf8Bytes(JSON.stringify(part.arguments)) });
	}
	return {
		role: "assistant",
		at: message.timestamp,
		durationMs: message.durationMs ?? null,
		provider: message.provider,
		model: message.model,
		responseModel: message.responseModel ?? null,
		api: message.api,
		thinkingLevel: message.thinkingLevel ?? null,
		stopReason: message.stopReason,
		errorMessage: message.errorMessage ?? null,
		usage: usageOf(message.usage),
		textChars: text.length,
		thinkingChars,
		calls,
		preview: preview(text),
	};
}

/** A tool result's step: its call, time, outcome, size and the calls it made (a script's). */
function resultOf(message: ToolResultMessage): StepMessage {
	const text = message.content.map((part) => (part.type === "text" ? part.text : "")).join("");
	const nested = message.nestedCalls === undefined ? scriptCalls(message) : recordedCalls(message.nestedCalls);
	return {
		role: "toolResult",
		at: message.timestamp,
		durationMs: message.durationMs ?? null,
		call: message.toolCallId,
		tool: message.toolName,
		isError: message.isError,
		chars: text.length,
		images: message.content.filter((part) => part.type === "image").length,
		nested,
		nestedComplete: message.nestedCalls?.complete ?? true,
		preview: preview(text),
	};
}

/** The calls a tool recorded in pi-ai's `nestedCalls`. */
function recordedCalls(recorded: NestedToolCalls): NestedCall[] {
	return recorded.calls.map((call) => ({
		name: call.name,
		args: call.arguments === undefined ? null : cut(JSON.stringify(call.arguments), ARGS_CHARS),
		status: call.status,
		durationMs: call.durationMs ?? null,
		error: call.error ?? null,
	}));
}

/** How many characters of a nested call's arguments a step keeps (code mode's own cut). */
const ARGS_CHARS = 200;

/**
 * A code mode script's calls, as its result's `details.calls` lists them (Durable's `CodemodeToolDetails`, stored data
 * of another plugin's tool: read by its shape); none for another tool.
 */
function scriptCalls(message: ToolResultMessage): NestedCall[] {
	if (message.toolName !== CODEMODE_TOOL_NAME) return [];
	const listed = (message.details as { calls?: readonly ScriptCall[] } | undefined)?.calls ?? [];
	return listed.map((call) => ({
		name: call.name,
		args: call.args,
		status: call.status === "ok" || call.status === "error" ? call.status : "unfinished",
		durationMs: call.durationMs ?? null,
		error: call.error ?? null,
	}));
}

/** One call of a script, as code mode's result details list it (Durable's `CodemodeNestedCall`). */
type ScriptCall = {
	readonly name: string;
	readonly args: string;
	readonly status: "running" | "ok" | "error" | "cancelled";
	readonly durationMs?: number;
	readonly error?: string;
};

/** A system message's step: what it changed of the prompt and the tools. */
function systemOf(message: SystemMessage): StepMessage {
	const sections = Object.entries(message.sections ?? {});
	const content =
		typeof message.content === "string" ? message.content : message.content.map((part) => part.text).join("");
	return {
		role: "system",
		at: message.timestamp,
		sections: sections.filter(([, text]) => text !== null).map(([key]) => key),
		removed: sections.filter(([, text]) => text === null).map(([key]) => key),
		toolsAdded: (message.toolsAdded ?? []).map((tool) => tool.name),
		toolsRemoved: (message.toolsRemoved ?? []).map((tool) => tool.name),
		contentChars: content.length,
	};
}

/** The fields of pi-ai's usage the view shows, its cost summed. */
function usageOf(usage: AssistantMessage["usage"]): Usage {
	return {
		input: usage.input,
		output: usage.output,
		cacheRead: usage.cacheRead,
		cacheWrite: usage.cacheWrite,
		reasoning: usage.reasoning ?? null,
		cost: usage.cost.total,
	};
}

/** The start of `text` on one line, at most `PREVIEW_CHARS` characters. */
function preview(text: string): string {
	return cut(text.replace(/\s+/g, " ").trim(), PREVIEW_CHARS);
}

/** `text`, at most `max` characters, an ellipsis ending a cut one. */
function cut(text: string, max: number): string {
	return text.length <= max ? text : `${text.slice(0, max - 1)}…`;
}

/** UTF-8 bytes of `text`. */
function utf8Bytes(text: string): number {
	return new TextEncoder().encode(text).byteLength;
}
