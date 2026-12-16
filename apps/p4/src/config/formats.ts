// Config files' formats: one parse rule per format. `jsonc` takes `//` line comments and trailing commas as pi's own
// formats do (`stripJsonComments` of coding-agent's `utils/json.ts`), `json` is plain JSON. In both a BOM is dropped and
// an empty file (no bytes, or whitespace only) is `{}`. No parser text leaves here: V8's message quotes the input, so a
// failure is only its line and column.

import { isJsonValue, type JsonValue } from "@earendil-works/chord/json";

/** A config file's format: JSON with comments and trailing commas, or plain JSON. */
export type ConfigFormat = "json" | "jsonc";

/** What a parse gave: the value, or why not (value-free: where, when known). */
export type Parsed =
	| { readonly ok: true; readonly value: JsonValue; readonly empty: boolean }
	| {
			readonly ok: false;
			readonly kind: "syntax" | "range";
			readonly line?: number;
			readonly column?: number;
	  };

/** Parses the bytes of a config file of `format`; a value that is no strict JSON (`1e500`) is refused as `range`. */
export function parseConfigText(format: ConfigFormat, bytes: Uint8Array): Parsed {
	const decoded = new TextDecoder("utf-8", { fatal: false, ignoreBOM: false }).decode(bytes);
	if (decoded.trim() === "") return { ok: true, value: {}, empty: true };
	const text = format === "jsonc" ? blankedComments(decoded) : decoded;
	let value: unknown;
	try {
		value = JSON.parse(text);
	} catch (error) {
		return { ok: false, kind: "syntax", ...positionIn(text, (error as Error).message) };
	}
	if (!isJsonValue(value)) return { ok: false, kind: "range", ...firstNumberOutOfRange(text) };
	return { ok: true, value, empty: false };
}

/** The text a problem says for a failed parse. */
export function parseProblemText(failed: Extract<Parsed, { ok: false }>): string {
	const at = failed.line === undefined ? "" : ` at line ${failed.line}, column ${failed.column}`;
	return failed.kind === "syntax" ? `not valid JSON${at}` : `a number out of range${at}`;
}

/** A string literal, or a `//` comment to the line's end. */
const COMMENTS = /"(?:\\.|[^"\\])*"|\/\/[^\n]*/g;

/** A string literal, or a comma before a closing bracket (spaces and newlines between). */
const TRAILING_COMMAS = /"(?:\\.|[^"\\])*"|,(?=\s*[}\]])/g;

/**
 * `text` with its `//` comments and trailing commas replaced by spaces, string literals untouched (pi's rule, no
 * block comments). Two passes as pi's: comments first, so a comma before a comment (`9000, // default`) is trailing in
 * the second. Positions stay the file's, so a syntax error's line and column are where the person looks.
 */
function blankedComments(text: string): string {
	const blank = (part: string) => (part.startsWith('"') ? part : " ".repeat(part.length));
	return text.replace(COMMENTS, blank).replace(TRAILING_COMMAS, blank);
}

/**
 * The line and column of a syntax error in `text`: V8's "position N" when its message names one, else where a scan of
 * the JSON grammar stops (V8 names no position for an unexpected token, only its text).
 */
function positionIn(text: string, message: string): { line?: number; column?: number } {
	const match = /position (\d+)/.exec(message);
	const offset = match === null ? failingOffset(text) : Number(match[1]);
	return lineAndColumn(text, Math.min(offset, text.length));
}

/** Where `text` stops being JSON: a scan of the grammar (values, strings with escapes, numbers, literals), by offset. */
function failingOffset(text: string): number {
	let at = 0;
	const space = () => {
		while (at < text.length && " \t\n\r".includes(text[at]!)) at++;
	};
	const value = (): boolean => {
		space();
		const char = text[at];
		if (char === "{") return container("}", member);
		if (char === "[") return container("]", value);
		if (char === '"') return string();
		for (const literal of ["true", "false", "null"]) {
			if (text.startsWith(literal, at)) {
				at += literal.length;
				return true;
			}
		}
		const number = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/.exec(text.slice(at));
		if (number === null) return false;
		at += number[0].length;
		return true;
	};
	const member = (): boolean => {
		if (!string()) return false;
		space();
		if (text[at] !== ":") return false;
		at++;
		return value();
	};
	const container = (close: string, item: () => boolean): boolean => {
		at++;
		space();
		if (text[at] === close) {
			at++;
			return true;
		}
		for (;;) {
			space();
			if (!item()) return false;
			space();
			if (text[at] === ",") at++;
			else if (text[at] === close) {
				at++;
				return true;
			} else return false;
		}
	};
	const string = (): boolean => {
		space();
		if (text[at] !== '"') return false;
		at++;
		while (at < text.length) {
			const char = text[at]!;
			if (char === '"') {
				at++;
				return true;
			}
			// A control character must be escaped in a JSON string.
			if (char.charCodeAt(0) < 0x20) return false;
			if (char !== "\\") at++;
			else if (/^\\(?:["\\/bfnrt]|u[0-9a-fA-F]{4})/.test(text.slice(at, at + 6))) at += text[at + 1] === "u" ? 6 : 2;
			else return false;
		}
		return false;
	};
	if (value()) space();
	return at;
}

/** The 1-based line and column of offset `offset` in `text`. */
function lineAndColumn(text: string, offset: number): { line: number; column: number } {
	let line = 1;
	let start = 0;
	for (let i = text.indexOf("\n"); i !== -1 && i < offset; i = text.indexOf("\n", i + 1)) {
		line++;
		start = i + 1;
	}
	return { line, column: offset - start + 1 };
}

/** A JSON number literal outside a string. */
const NUMBERS = /"(?:\\.|[^"\\])*"|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g;

/** Where the first number that parses to no finite value is in `text`. */
function firstNumberOutOfRange(text: string): { line?: number; column?: number } {
	for (const match of text.matchAll(NUMBERS)) {
		if (!match[0].startsWith('"') && !Number.isFinite(Number(match[0]))) return lineAndColumn(text, match.index);
	}
	return {};
}
