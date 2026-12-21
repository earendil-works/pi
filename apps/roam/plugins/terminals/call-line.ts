// What a terminal tool's card reads from a call: its short line ("send 1: C-c") and the terminal it used.
// Both are a model's or a stored result's data: checked before they are read.

import { checkValue, type JsonObject, type JsonValue } from "@earendil-works/pi-roam/v1";
import type { CardArgs } from "@earendil-works/pi-roam/v1/web/transcript";
import { TerminalSubject } from "./contract.ts";
import { CAPTURE_TOOL, CLOSE_TOOL, LIST_TOOL, OPEN_TOOL, READ_TOOL, SEND_TOOL } from "./tool-names.ts";

/** A call's line from its arguments. */
export type LineOf = (args: JsonObject) => string;

/** Each tool's line, by its name. */
export const CALL_LINES = {
	[OPEN_TOOL]: (args) => `open${prefixed(" ", args.name)}${prefixed(": ", args.command)}${untilOf(args)}`,
	[SEND_TOOL]: (args) => `send ${windowOf(args)}: ${keysOf(args)}${untilOf(args)}`,
	[READ_TOOL]: (args) => `read ${windowOf(args)}${untilOf(args)}`,
	[CAPTURE_TOOL]: (args) => `capture ${windowOf(args)}`,
	[LIST_TOOL]: () => "list",
	[CLOSE_TOOL]: (args) => `close ${windowOf(args)}`,
} as const satisfies Record<string, LineOf>;

/** A call's line: from its arguments when whole, or when a cut left them whole JSON; else as with none. */
export function callLine(line: LineOf, args: CardArgs): string {
	return line(args.kind === "object" ? args.value : (parsedCut(args.text) ?? {}));
}

/**
 * The terminal a call's details or subject name (a stored result's or a model's data: checked against
 * `TerminalSubject`), if they name one.
 */
export function usedTerminal(value: JsonValue | undefined): TerminalSubject | undefined {
	return checkValue(TerminalSubject, value) === undefined ? (value as TerminalSubject) : undefined;
}

/** A cut argument text as an object, when the cut left it whole JSON. */
function parsedCut(text: string): JsonObject | undefined {
	try {
		const value: unknown = JSON.parse(text);
		// Parsed JSON: an object is a `JsonObject`.
		return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as JsonObject) : undefined;
	} catch {
		return undefined;
	}
}

/** `value` after `prefix` when it is text, else nothing. */
function prefixed(prefix: string, value: JsonValue | undefined): string {
	return typeof value === "string" ? `${prefix}${value}` : "";
}

/** The window a call names, as written (a number or a name); `?` when the arguments don't say. */
function windowOf(args: JsonObject): string {
	return typeof args.window === "number" || typeof args.window === "string" ? String(args.window) : "?";
}

/** Send's keys, space separated; a text with a space or a quote, or an empty one, quoted so its bounds show. */
function keysOf(args: JsonObject): string {
	if (!Array.isArray(args.keys)) return "";
	return args.keys
		.filter((key): key is string => typeof key === "string")
		.map((key) => (key === "" || /[\s"]/.test(key) ? JSON.stringify(key) : key))
		.join(" ");
}

/** A match wait, as ` until /pattern/`. */
function untilOf(args: JsonObject): string {
	return typeof args.match === "string" ? ` until /${args.match}/` : "";
}
