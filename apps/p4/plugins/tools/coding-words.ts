// The coding tools' cards' words (Max's Ticker spec, "Label"; target §18, "Tool cards"): each call's verb in the past
// tense and what it acted on ("Ran npm test", "Searched rg theme.css", "Read build.mjs", "Wrote build.mjs", "Edited
// build.mjs": a file by its name), in the present while it runs ("Running npm test", a command's first line only); its
// step's description (a failure's first line, else a command's last output line, a read's lines or image, a file's
// path); a failed command's exit code; a run's summary per tool ("Ran 2 commands"); and its step's
// input in the steps view: a command in bash, a written file's content in its language, an edit as a diff, nothing for
// a read. The file tools' result is `coding-cards.tsx`'s, joined in the web facet.

import type { MessageData } from "@earendil-works/p4/v1";
import type { CardCall, Label, ToolCall, ToolCard } from "@earendil-works/p4/v1/web/transcript";
import { messages } from "./messages.ts";

/** A coding tool's card's words, description, failure and input. */
export type CodingWords = Pick<ToolCard, "describe" | "running" | "description" | "failure" | "summary" | "input">;

/** bash's words: "Ran" a command, or "Searched" for a search command (`rg`, `grep`, `find` …); its input in bash. */
export const bashWords: CodingWords = {
	describe: (call) => ({ label: commandLabel(commandOf(call), "cardRan", "cardSearched") }),
	running: (call) => commandLabel(firstLine(commandOf(call)) ?? "", "cardRunning", "cardSearching"),
	// A failure's first line says what went wrong; a success's last line is its result.
	description: (call) => failureLine(call) ?? lastLine(ownOutput(call)),
	failure: (call) => {
		// Durable's diagnostic where the call has it, else its words at the end of the result's text.
		const exited = call.diagnostics.find((each) => each.code === "exit_code")?.message ?? call.output;
		const code = EXITED.exec(exited)?.[1];
		return code === undefined ? undefined : messages.message("exitCode", Number(code));
	},
	summary: (count) => ({ message: messages.message("ranCommands", count), count }),
	input: (call) => ({ code: commandOf(call), language: "bash" }),
};

/** read's words: "Read" the file's name; described as an image, by the lines it read, else by its path; no input. */
export const readWords: CodingWords = {
	describe: (call) => ({ label: fileLabel(call, "read", "cardRead") }),
	running: (call) => fileLabel(call, "read", "cardReading"),
	description: (call) =>
		failureLine(call) ?? (call.images.length > 0 ? messages.message("readImage") : (linesOf(call) ?? pathOf(call))),
	summary: (count) => ({ message: messages.message("readFiles", count), count }),
	// Its path is its description, what it read its output.
	input: () => null,
};

/** write's words: "Wrote" the file's name, described by its path; its input the content in the file's language. */
export const writeWords: CodingWords = {
	describe: (call) => ({ label: fileLabel(call, "edit", "cardWrote") }),
	running: (call) => fileLabel(call, "edit", "cardWriting"),
	description: (call) => failureLine(call) ?? pathOf(call),
	summary: (count) => ({ message: messages.message("wroteFiles", count), count }),
	input: (call) => {
		const content = stringArg(call, "content");
		if (content === undefined) return null;
		const language = LANGUAGES[extensionOf(pathOf(call) ?? "")];
		return language === undefined ? { code: content } : { code: content, language };
	},
};

/** edit's words: "Edited" the file's name, described by its path; its input the replacements as a diff. */
export const editWords: CodingWords = {
	describe: (call) => ({ label: fileLabel(call, "edit", "cardEdited") }),
	running: (call) => fileLabel(call, "edit", "cardEditing"),
	description: (call) => failureLine(call) ?? pathOf(call),
	summary: (count) => ({ message: messages.message("editedFiles", count), count }),
	input: (call) => {
		const edits = editsOf(call);
		return edits.length === 0 ? null : { code: edits.map(diffOf).join("\n"), language: "diff" };
	},
};

/** Commands that search: they read as "Searched". */
const SEARCH = /^\s*(rg|grep|egrep|fgrep|find|fd|ag|ack)(\s|$)/;

/** `command`'s label: `verb` with it, or `search` for a search command. */
function commandLabel(
	command: string,
	verb: "cardRan" | "cardRunning",
	search: "cardSearched" | "cardSearching",
): Label {
	return SEARCH.test(command)
		? { kind: "search", verb: messages.message(search), object: command }
		: { kind: "command", verb: messages.message(verb), object: command };
}

/** Durable's bash's words for a nonzero exit, in the diagnostics its result's text ends with. */
const EXITED = /Command exited with code (\d+)/;

/** The diagnostics Durable appends to a result's text (`<harness>…</harness>`): not the tool's own output. */
const HARNESS = /\n?<harness>\n[\s\S]*?\n<\/harness>\s*$/;

/** A call's own output: its text without the diagnostics Durable appends. */
function ownOutput(call: ToolCall): string {
	return call.output.replace(HARNESS, "");
}

/** A failed call's first line of its own output (else of Durable's diagnostics): what went wrong. */
function failureLine(call: ToolCall): string | undefined {
	if (call.status !== "error" && call.status !== "interrupted") return undefined;
	return firstLine(ownOutput(call)) ?? call.diagnostics.findLast((each) => each.severity === "error")?.message;
}

/** A file tool's label: `verb` with the file's name (its path's last part). */
function fileLabel(
	call: CardCall,
	kind: Label["kind"],
	verb: "cardRead" | "cardReading" | "cardWrote" | "cardWriting" | "cardEdited" | "cardEditing",
): Label {
	const name = pathOf(call)
		?.split("/")
		.findLast((part) => part !== "");
	return { kind, verb: messages.message(verb), ...(name === undefined ? {} : { object: name }) };
}

/** The lines a read asked for (`offset` 1-based, `limit` lines); none when it read the whole file. */
function linesOf(call: ToolCall): MessageData | undefined {
	const offset = numberArg(call, "offset");
	const limit = numberArg(call, "limit");
	if (limit === undefined) return offset === undefined ? undefined : messages.message("readFrom", offset);
	const from = offset ?? 1;
	return messages.message("readLines", from, from + limit - 1);
}

/** Languages by a file's extension: a few common ones. */
const LANGUAGES: Readonly<Record<string, string>> = {
	ts: "typescript",
	tsx: "typescript",
	mts: "typescript",
	js: "javascript",
	jsx: "javascript",
	mjs: "javascript",
	json: "json",
	md: "markdown",
	css: "css",
	html: "html",
	py: "python",
	sh: "bash",
	rs: "rust",
	go: "go",
};

/** A path's extension, lowercased ("" without one). */
function extensionOf(path: string): string {
	const name = path.split("/").at(-1) ?? "";
	const dot = name.lastIndexOf(".");
	return dot <= 0 ? "" : name.slice(dot + 1).toLowerCase();
}

/** One replacement of an edit. */
type Replacement = { readonly oldText: string; readonly newText: string };

/**
 * An edit's replacements: its `edits`, or the single `oldText` and `newText` Durable still takes. A model's arguments:
 * a trust boundary, so each is checked.
 */
function editsOf(call: ToolCall): readonly Replacement[] {
	if (call.args.kind !== "object") return [];
	const { edits, oldText, newText } = call.args.value;
	const listed = Array.isArray(edits) ? edits : [{ oldText, newText }];
	return listed.flatMap((edit) =>
		typeof edit === "object" &&
		edit !== null &&
		!Array.isArray(edit) &&
		typeof edit.oldText === "string" &&
		typeof edit.newText === "string"
			? [{ oldText: edit.oldText, newText: edit.newText }]
			: [],
	);
}

/** A replacement as a diff's hunk: its old lines removed, its new lines added. */
function diffOf(edit: Replacement): string {
	const lines = (text: string, sign: string) => text.split("\n").map((line) => `${sign}${line}`);
	return ["@@", ...lines(edit.oldText, "-"), ...lines(edit.newText, "+")].join("\n");
}

/** A text's first non-empty line, trimmed (none for a text without one). */
function firstLine(text: string): string | undefined {
	return text
		.split("\n")
		.find((line) => line.trim() !== "")
		?.trim();
}

/** A text's last non-empty line, trimmed: a command's result. */
function lastLine(text: string): string | undefined {
	return text
		.split("\n")
		.findLast((line) => line.trim() !== "")
		?.trim();
}

/** A command's text: its `command` argument. */
function commandOf(call: CardCall): string {
	return stringArg(call, "command") ?? "";
}

/** A file tool's path: its `path` argument, none when empty. */
function pathOf(call: CardCall): string | undefined {
	const path = stringArg(call, "path");
	return path === "" ? undefined : path;
}

/** A text argument of the call (a model's argument: a trust boundary), if it is text. */
function stringArg(call: CardCall, name: string): string | undefined {
	if (call.args.kind !== "object") return undefined;
	const value = call.args.value[name];
	return typeof value === "string" ? value : undefined;
}

/** A number argument of the call (a model's argument: a trust boundary), if it is a number. */
function numberArg(call: CardCall, name: string): number | undefined {
	if (call.args.kind !== "object") return undefined;
	const value = call.args.value[name];
	return typeof value === "number" ? value : undefined;
}
