// The coding tools' cards' words (Max's Ticker spec, "Label"; target §18, "Tool cards"): each call's verb in the past
// tense and what it acted on ("Ran npm test", "Searched rg theme.css", "Read build.mjs", "Wrote build.mjs", "Edited
// build.mjs": a file by its name, a settled script's by the path its tool's summary kept), in the present while it runs
// ("Running npm test", a command's first line only); its step's description (a failure's first line, a command's reason
// when its exit code doesn't say it, else a command's last output line, a read's lines, a file's path; a file tool's
// known failure in its words: "No such file: server/secrets.json"); a failed command's word ("exit 1", "timed out",
// "aborted"; a script's command's from the error code mode keeps of it); a run's summary per tool ("Ran 2 commands");
// and what the steps' details show (`command-detail.tsx`, `file-details.tsx`): a command's errors, a write's content in
// its file's language (a read's output too), an edit's changes (Durable's diff once done, else the replacements asked
// for, read as Durable reads them) in its file's, a failure's error. The cards are joined in `coding-cards.tsx`.

import { lastName, type MessageData } from "@earendil-works/p4/v1";
import { codeLanguage } from "@earendil-works/p4/v1/web";
import type { CallStatus, CardCall, Label, StepCode, ToolCall, ToolCard } from "@earendil-works/p4/v1/web/transcript";
import type { DiffForm } from "./diff-lines.tsx";
import { messages } from "./messages.ts";

/** A coding tool's card's words, description, failure, input and its output's language. */
export type CodingWords = Pick<
	ToolCard,
	"describe" | "running" | "description" | "failure" | "summary" | "input" | "outputLanguage"
>;

/** Whether a call failed: an error, or cut by a restart. */
export function callFailed(status: CallStatus): boolean {
	return status === "error" || status === "interrupted";
}

/**
 * bash's words: "Ran" a command, or "Searched" for a search command (`rg`, `grep`, `find` …); a failure described by why
 * it failed when its exit code doesn't say it (a timeout), else by its output's first line, and named by its exit code
 * or how it ended ("exit 1", "timed out", "aborted"). Its step is its terminal block (`command-detail.tsx`).
 */
export const bashWords: CodingWords = {
	describe: (call) => ({ label: commandLabel(commandOf(call), "cardRan", "cardSearched") }),
	running: (call) => commandLabel(firstLine(commandOf(call)) ?? "", "cardRunning", "cardSearching"),
	// A failure's reason or first line says what went wrong; a success's last line is its result.
	description: (call) =>
		callFailed(call.status) ? (firstLine(commandErrors(call) ?? "") ?? failureLine(call)) : lastLine(call.output),
	failure: (call) => {
		const code =
			EXITED.exec(call.diagnostics.find((each) => each.code === "exit_code")?.message ?? "")?.[1] ??
			KEPT_EXIT.exec(keptError(call) ?? "")?.[1];
		if (code !== undefined) return messages.message("exitCode", Number(code));
		const errors = commandErrors(call) ?? keptError(call) ?? "";
		if (TIMED_OUT.test(errors)) return messages.message("timedOut");
		return ABORTED.test(errors) ? messages.message("cardAborted") : undefined;
	},
	summary: (count) => ({ message: messages.message("ranCommands", count), count }),
};

/** Durable's bash's error for a nonzero exit, whole: what code mode keeps of a script's command that exited so. */
const KEPT_EXIT = /^Command exited with code (\d+)$/;

/**
 * A script's call's error as code mode keeps it: a script's result lists a call's error and nothing else of it (no
 * diagnostics, no output), so a failed call without diagnostics carries it as its text; none for any other call.
 */
function keptError(call: ToolCall): string | undefined {
	return callFailed(call.status) && call.diagnostics.length === 0 && call.output !== "" ? call.output : undefined;
}

/** Durable's bash's words for a timeout and an abort, in the error it throws. */
const TIMED_OUT = /^Command timed out\b/m;
const ABORTED = /^Command aborted\b/m;

/**
 * Why a failed command failed, when its exit code doesn't say it: Durable's error diagnostics but `exit_code` ("Command
 * timed out after 30 seconds"), their words joined; none for any other call.
 */
export function commandErrors(call: ToolCall): string | undefined {
	if (!callFailed(call.status)) return undefined;
	const errors = call.diagnostics.filter((each) => each.severity === "error" && each.code !== "exit_code");
	return errors.length === 0 ? undefined : errors.map((each) => each.message).join("\n");
}

/**
 * read's words: "Read" the file's name; described by the lines it read, else by its path; no input; its output in the
 * file's language.
 */
export const readWords: CodingWords = {
	describe: (call) => ({ label: fileLabel(readPath(call), "read", "cardRead") }),
	running: (call) => fileLabel(readPath(call), "read", "cardReading"),
	description: (call) => fileFailure(call, readPath(call)) ?? readRangeOf(call) ?? readPath(call),
	summary: (count) => ({ message: messages.message("readFiles", count), count }),
	// Its path is its description, what it read its output.
	input: () => null,
	outputLanguage: (call) => fileLanguage(readPath(call)),
};

/** write's words: "Wrote" the file's name, described by its path. Its step shows its content (`file-details.tsx`). */
export const writeWords: CodingWords = {
	describe: (call) => ({ label: fileLabel(targetOf(call), "edit", "cardWrote") }),
	running: (call) => fileLabel(targetOf(call), "edit", "cardWriting"),
	description: (call) => fileFailure(call, targetOf(call)) ?? targetOf(call),
	summary: (count) => ({ message: messages.message("wroteFiles", count), count }),
};

/** edit's words: "Edited" the file's name, described by its path. Its step shows its changes (`file-details.tsx`). */
export const editWords: CodingWords = {
	describe: (call) => ({ label: fileLabel(targetOf(call), "edit", "cardEdited") }),
	running: (call) => fileLabel(targetOf(call), "edit", "cardEditing"),
	description: (call) => fileFailure(call, targetOf(call)) ?? targetOf(call),
	summary: (count) => ({ message: messages.message("editedFiles", count), count }),
};

/** A write's content in the file's language (none for a file without one); none without content. */
export function writtenContent(call: ToolCall): StepCode | undefined {
	const content = stringArg(call, "content");
	if (content === undefined) return undefined;
	const language = fileLanguage(targetOf(call));
	return language === undefined ? { code: content } : { code: content, language };
}

/** An edit's changes: code, a diff in the edit's file's language when it is one (`diff`, its lines' form). */
export type Changes = StepCode & { readonly diff?: DiffForm };

/**
 * An edit's changes: once done, what changed in the file (Durable's display diff: line numbers, context); while it runs
 * or once it failed, the replacements it asked for as a diff, read as Durable reads them; arguments it couldn't read
 * as such, as they are (JSON).
 */
export function editChanges(call: ToolCall): Changes | undefined {
	const language = fileLanguage(targetOf(call));
	const changed = changedOf(call);
	if (changed !== undefined)
		return { code: changed, diff: "numbered", ...(language === undefined ? {} : { language }) };
	const edits = editsOf(call);
	if (edits.length > 0)
		return { code: edits.map(diffOf).join("\n"), diff: "signed", ...(language === undefined ? {} : { language }) };
	if (call.args.kind === "cut") return { code: call.args.text };
	return Object.keys(call.args.value).length === 0
		? undefined
		: { code: JSON.stringify(call.args.value, null, 2), language: "json" };
}

/** What a done edit changed: Durable's display diff (`details.diff`; the tool's details, a trust boundary). */
function changedOf(call: ToolCall): string | undefined {
	const { details } = call;
	if (call.status !== "done" || typeof details !== "object" || details === null || Array.isArray(details))
		return undefined;
	const { diff } = details;
	return typeof diff === "string" && diff !== "" ? diff : undefined;
}

/** A failed call's error: its own output as written, else Durable's error words; none for any other call. */
export function errorText(call: ToolCall): string | undefined {
	if (!callFailed(call.status)) return undefined;
	if (call.output !== "") return call.output;
	const errors = call.diagnostics.filter((each) => each.severity === "error").map((each) => each.message);
	return errors.length === 0 ? undefined : errors.join("\n");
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
	if (!callFailed(call.status)) return undefined;
	return (
		firstLine(call.output) ?? firstLine(call.diagnostics.findLast((each) => each.severity === "error")?.message ?? "")
	);
}

/**
 * The errors a file tool fails with, said in the card's words with the call's path. As the environments word them,
 * This device and pi-env's daemon alike: a read's or write's error starts with the system's code (`ENOENT: no such
 * file or directory, open '…'`); an edit's ends with the environment's (`Could not edit file: a.ts. Error code:
 * not_found.`). Matched there only, never in the rest of the words (a path may hold `ENOENT`).
 */
const FILE_ERRORS: readonly { readonly match: RegExp; readonly key: "noSuchFile" | "noPermission" | "isFolder" }[] = [
	{ match: /^ENOENT:|\bError code: not_found\.$/, key: "noSuchFile" },
	{ match: /^E(ACCES|PERM):|\bError code: permission_denied\.$/, key: "noPermission" },
	{ match: /^EISDIR:|\bError code: is_directory\.$/, key: "isFolder" },
];

/** A failed file tool's line: a known error in the card's words with the file's `path`, else its first line. */
function fileFailure(call: ToolCall, path: string | undefined): MessageData | string | undefined {
	const line = failureLine(call);
	const error = call.diagnostics.findLast((each) => each.severity === "error")?.message.trim();
	if (line === undefined || error === undefined || path === undefined) return line;
	const known = FILE_ERRORS.find((each) => each.match.test(error));
	return known === undefined ? line : messages.message(known.key, path);
}

/** A file tool's label: `verb` with the file's name (its `path`'s last part). */
function fileLabel(
	path: string | undefined,
	kind: Label["kind"],
	verb: "cardRead" | "cardReading" | "cardWrote" | "cardWriting" | "cardEdited" | "cardEditing",
): Label {
	const name = path === undefined ? undefined : lastName(path) || undefined;
	return { kind, verb: messages.message(verb), ...(name === undefined ? {} : { object: name }) };
}

/** The lines a read asked for (`offset` 1-based, `limit` lines); none when it read the whole file. */
function readRangeOf(call: ToolCall): MessageData | undefined {
	const offset = numberArg(call, "offset");
	const limit = numberArg(call, "limit");
	if (limit === undefined) return offset === undefined ? undefined : messages.message("readFrom", offset);
	const from = offset ?? 1;
	return messages.message("readLines", from, from + limit - 1);
}

/** One replacement of an edit. */
type Replacement = { readonly oldText: string; readonly newText: string };

/**
 * An edit's replacements as Durable's edit reads its arguments (`prepareEditArguments`): `edits` a list, one
 * replacement, or either as JSON text; a single `oldText` and `newText` after them. A model's arguments: a trust
 * boundary, so each is checked.
 */
function editsOf(call: ToolCall): readonly Replacement[] {
	if (call.args.kind !== "object") return [];
	const { edits, oldText, newText } = call.args.value;
	const given = typeof edits === "string" ? parsed(edits) : edits;
	const listed: readonly unknown[] = Array.isArray(given) ? given : given === undefined ? [] : [given];
	return [...listed, { oldText, newText }].flatMap((edit) => {
		if (typeof edit !== "object" || edit === null || Array.isArray(edit)) return [];
		const { oldText: before, newText: after } = edit as { readonly oldText?: unknown; readonly newText?: unknown };
		return typeof before === "string" && typeof after === "string" ? [{ oldText: before, newText: after }] : [];
	});
}

/** JSON text's value, none when it isn't JSON. */
function parsed(text: string): unknown {
	try {
		return JSON.parse(text) as unknown;
	} catch {
		return undefined;
	}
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

/** The language of a file by its name (`codeLanguage`); none without a path. */
function fileLanguage(path: string | undefined): string | undefined {
	return path === undefined ? undefined : codeLanguage(path);
}

/** The file a read reads: its `path` argument, none when empty (Durable's `read` keeps no subject). */
function readPath(call: CardCall): string | undefined {
	const path = stringArg(call, "path");
	return path === "" ? undefined : path;
}

/**
 * The file a write or an edit acts on: a settled script's call's by its tool's subject (`subject`, Durable's `{ path }`:
 * the recorded intent, over `args`, the script's request), none when its list kept none (a script stored before
 * subjects existed); any other call's by its `path` argument. A model's or a stored value: a trust boundary, so only a
 * non-empty text.
 */
export function targetOf(call: CardCall): string | undefined {
	const path = call.subject === undefined ? stringArg(call, "path") : call.subject?.path;
	return typeof path === "string" && path !== "" ? path : undefined;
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
