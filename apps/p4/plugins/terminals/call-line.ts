// What a terminal tool's card reads from a call: its short line ("send 1: C-c", "open dev: npm run dev", "read 1 until
// /tick 6/") from its arguments, and the terminal it used from its `details` (the tools' `{ terminal, window }`). Both
// are a model's or a stored result's data: read field by field.

import { checkValue, type JsonObject, type JsonValue } from "@earendil-works/p4/v1";
import type { CardArgs } from "@earendil-works/p4/v1/web/transcript";
import { TerminalId } from "./contract.ts";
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

/** The terminal a call used, by its id and window number. */
export type UsedTerminal = { readonly terminal: TerminalId; readonly window: number };

/** The terminal a call's `details` name, if they name one. */
export function usedTerminal(details: JsonValue | undefined): UsedTerminal | undefined {
	if (typeof details !== "object" || details === null || Array.isArray(details)) return undefined;
	const { terminal, window } = details;
	if (typeof window !== "number" || checkValue(TerminalId, terminal) !== undefined) return undefined;
	// Checked against the brand's schema just above.
	return { terminal: terminal as TerminalId, window };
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
