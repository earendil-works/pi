// The coding tools' cards' words (Max's Ticker spec, "Label"; target §18, "Tool cards"): each call's verb in the past
// tense and what it acted on ("Ran npm test", "Searched rg theme.css", "Read build.mjs", "Wrote build.mjs", "Edited
// build.mjs": a file by its name), in the present while it runs ("Running npm test", a command's first line only); its
// step's description (a failure's first line, else a command's last output line, a read's lines or image, a file's
// path, a file tool's known failure in its words: "No such file: server/secrets.json"); a failed command's exit code; a
// run's summary per tool ("Ran 2 commands"); and its step's input in the steps view: none for a command (its terminal
// block shows it), a written file's content in its language, an edit's replacements as a diff while it runs or once it
// failed, nothing for a read; and its output: a done edit's changes (Durable's diff), a write's and an edit's only when
// they failed. The file tools' result is `coding-cards.tsx`'s, joined in the web facet.

import type { MessageData } from "@earendil-works/p4/v1";
import type { CardCall, Label, StepCode, ToolCall, ToolCard } from "@earendil-works/p4/v1/web/transcript";
import { messages } from "./messages.ts";

/** A coding tool's card's words, description, failure, input and output. */
export type CodingWords = Pick<
	ToolCard,
	"describe" | "running" | "description" | "failure" | "summary" | "input" | "output"
>;

/** bash's words: "Ran" a command, or "Searched" for a search command (`rg`, `grep`, `find` …); no input of its own. */
export const bashWords: CodingWords = {
	describe: (call) => ({ label: commandLabel(commandOf(call), "cardRan", "cardSearched") }),
	running: (call) => commandLabel(firstLine(commandOf(call)) ?? "", "cardRunning", "cardSearching"),
	// A failure's first line says what went wrong; a success's last line is its result.
	description: (call) => failureLine(call) ?? lastLine(call.output),
	failure: (call) => {
		const code = EXITED.exec(call.diagnostics.find((each) => each.code === "exit_code")?.message ?? "")?.[1];
		return code === undefined ? undefined : messages.message("exitCode", Number(code));
	},
	summary: (count) => ({ message: messages.message("ranCommands", count), count }),
	// Its command shows once, at the top of its terminal block (`command-detail.tsx`).
	input: () => null,
};

/** read's words: "Read" the file's name; described as an image, by the lines it read, else by its path; no input. */
export const readWords: CodingWords = {
	describe: (call) => ({ label: fileLabel(call, "read", "cardRead") }),
	running: (call) => fileLabel(call, "read", "cardReading"),
	description: (call) =>
		fileFailure(call) ?? (call.images.length > 0 ? messages.message("readImage") : (linesOf(call) ?? pathOf(call))),
	summary: (count) => ({ message: messages.message("readFiles", count), count }),
	// Its path is its description, what it read its output.
	input: () => null,
};

/**
 * write's words: "Wrote" the file's name, described by its path; its input the content in the file's language, its
 * output only an error (the tool's sentence of success says nothing the content doesn't).
 */
export const writeWords: CodingWords = {
	describe: (call) => ({ label: fileLabel(call, "edit", "cardWrote") }),
	running: (call) => fileLabel(call, "edit", "cardWriting"),
	description: (call) => fileFailure(call) ?? pathOf(call),
	summary: (count) => ({ message: messages.message("wroteFiles", count), count }),
	output: errorOutput,
	input: (call) => {
		const content = stringArg(call, "content");
		if (content === undefined) return null;
		const language = LANGUAGES[extensionOf(pathOf(call) ?? "")];
		return language === undefined ? { code: content } : { code: content, language };
	},
};

/**
 * edit's words: "Edited" the file's name, described by its path. Done, its output is what changed in the file
 * (Durable's diff: line numbers, context) and it has no input; while it runs or once it failed, its input is the
 * replacements it asked for as a diff, and its output only an error.
 */
export const editWords: CodingWords = {
	describe: (call) => ({ label: fileLabel(call, "edit", "cardEdited") }),
	running: (call) => fileLabel(call, "edit", "cardEditing"),
	description: (call) => fileFailure(call) ?? pathOf(call),
	summary: (count) => ({ message: messages.message("editedFiles", count), count }),
	input: (call) => {
		if (changedOf(call) !== undefined) return null;
		const edits = editsOf(call);
		return edits.length === 0 ? null : { code: edits.map(diffOf).join("\n"), language: "diff" };
	},
	output: (call) => {
		const changed = changedOf(call);
		return changed === undefined ? errorOutput(call) : { code: changed, language: "diff" };
	},
};

/** What a done edit changed: Durable's display diff (`details.diff`; the tool's details, a trust boundary). */
function changedOf(call: ToolCall): string | undefined {
	if (call.status !== "done" || typeof call.details !== "object" || call.details === null) return undefined;
	const { diff } = call.details as { readonly diff?: unknown };
	return typeof diff === "string" && diff !== "" ? diff : undefined;
}

/** A failed call's error as its step's output: its own output, else Durable's error words; none for any other call. */
function errorOutput(call: ToolCall): StepCode | null {
	if (call.status !== "error" && call.status !== "interrupted") return null;
	const own = call.output.trimEnd();
	const code =
		own !== ""
			? own
			: call.diagnostics
					.filter((each) => each.severity === "error")
					.map((each) => each.message)
					.join("\n");
	return code === "" ? null : { code };
}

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

/** Durable's bash's words for a nonzero exit, its `exit_code` diagnostic's. */
const EXITED = /Command exited with code (\d+)/;

/** A failed call's first line of its own output (else of Durable's error diagnostic): what went wrong. */
function failureLine(call: ToolCall): string | undefined {
	if (call.status !== "error" && call.status !== "interrupted") return undefined;
	return (
		firstLine(call.output) ?? firstLine(call.diagnostics.findLast((each) => each.severity === "error")?.message ?? "")
	);
}

/**
 * Errors a file tool fails with, as the environment words them: Node's codes on This device (`ENOENT: no such file or
 * directory, open '…'`), the system's words through pi-env's daemon. Each said in the card's own words, with the path
 * the call named.
 */
const FILE_ERRORS: readonly { readonly match: RegExp; readonly key: "noSuchFile" | "noPermission" | "isFolder" }[] = [
	{ match: /\bENOENT\b|no such file or directory/i, key: "noSuchFile" },
	{ match: /\bE(ACCES|PERM)\b|permission denied|operation not permitted/i, key: "noPermission" },
	{ match: /\bEISDIR\b|is a directory/i, key: "isFolder" },
];

/** A failed file tool's line: a known error in the card's words with the call's path, else its first line. */
function fileFailure(call: ToolCall): MessageData | string | undefined {
	const line = failureLine(call);
	const path = pathOf(call);
	if (line === undefined || path === undefined) return line;
	const known = FILE_ERRORS.find((each) => each.match.test(line));
	return known === undefined ? line : messages.message(known.key, path);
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
export function commandOf(call: CardCall): string {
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
