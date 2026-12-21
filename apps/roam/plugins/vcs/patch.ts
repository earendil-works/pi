// One file's unified diff read into rows (`parsePatch`): its notes (a rename, a mode change, a binary file), its hunks'
// heads, and its lines, each with its number on the old side, the new side or both. Every backend writes this form
// (git's `diff --git` head, `---`/`+++`, `@@` hunks, `\ No newline at end of file`), so the page reads it once for all.
// Each side's code is gathered too (`old`, `new`): the page colors a side as one text, so a comment or a string that
// opens on one line colors the lines after it on that side alone.

/** How a line changed: kept (on both sides), added (new side only) or removed (old side only). */
export type Change = "same" | "add" | "remove";

/** A row of a parsed patch: a hunk's head, or a line of code. */
export type DiffRow =
	| {
			readonly kind: "hunk";
			/** Where the hunk starts on each side (1-based), and the text after its `@@` (a function's name). */
			readonly oldStart: number;
			readonly newStart: number;
			readonly section: string;
	  }
	| {
			readonly kind: "line";
			readonly change: Change;
			/** Its number on the old side (kept and removed lines) and on the new side (kept and added lines). */
			readonly old: number | undefined;
			readonly new: number | undefined;
			readonly text: string;
			/** Its index in its sides' code (`ParsedPatch.old`, `.new`). */
			readonly oldIndex: number | undefined;
			readonly newIndex: number | undefined;
			/** The file ends after it without a newline on its side. */
			readonly noNewline: boolean;
	  };

/** A file's note from its patch's head. */
export type PatchNote =
	| { readonly kind: "binary" }
	| { readonly kind: "renamed"; readonly from: string }
	| { readonly kind: "copied"; readonly from: string }
	| { readonly kind: "mode"; readonly from: string; readonly to: string }
	| { readonly kind: "new"; readonly mode: string }
	| { readonly kind: "deleted"; readonly mode: string };

/** One file's patch, read: its notes, its rows, and each side's code (the lines of its rows on that side, in order). */
export type ParsedPatch = {
	readonly notes: readonly PatchNote[];
	readonly rows: readonly DiffRow[];
	readonly old: readonly string[];
	readonly new: readonly string[];
};

/** A hunk's head: `@@ -a[,b] +c[,d] @@ section`. */
const HUNK = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@ ?(.*)$/;

/** Reads `text`, one file's unified diff (the first file's, if it holds several). */
export function parsePatch(text: string): ParsedPatch {
	const notes: PatchNote[] = [];
	const rows: DiffRow[] = [];
	const old: string[] = [];
	const added: string[] = [];
	const lines = text.split("\n");
	// A diff ends with a newline: the empty text after it is no line.
	if (lines.at(-1) === "") lines.pop();
	let at = 0;
	// The head: up to the first hunk, or the next file's head.
	for (; at < lines.length; at++) {
		const line = lines[at]!;
		if (line.startsWith("@@")) break;
		if (line.startsWith("diff --git ") && rows.length > 0) break;
		const note = noteOf(line);
		const last = notes.at(-1);
		// `old mode` and `new mode` are one change: one note.
		if (note?.kind === "mode" && last?.kind === "mode") notes[notes.length - 1] = { ...last, to: note.to };
		else if (note !== undefined) notes.push(note);
	}
	let oldNumber = 0;
	let newNumber = 0;
	for (; at < lines.length; at++) {
		const line = lines[at]!;
		if (line.startsWith("diff --git ")) break;
		const hunk = HUNK.exec(line);
		if (hunk !== null) {
			oldNumber = Number(hunk[1]);
			newNumber = Number(hunk[2]);
			rows.push({ kind: "hunk", oldStart: oldNumber, newStart: newNumber, section: hunk[3] ?? "" });
			continue;
		}
		if (line.startsWith("\\")) {
			// `\ No newline at end of file`: about the line before it.
			const last = rows.at(-1);
			if (last?.kind === "line") rows[rows.length - 1] = { ...last, noNewline: true };
			continue;
		}
		const sign = line[0];
		const code = line.slice(1);
		if (sign === "+") {
			rows.push(lineRow("add", undefined, newNumber++, code, undefined, added.push(code) - 1));
		} else if (sign === "-") {
			rows.push(lineRow("remove", oldNumber++, undefined, code, old.push(code) - 1, undefined));
		} else if (sign === " " || line === "") {
			rows.push(lineRow("same", oldNumber++, newNumber++, code, old.push(code) - 1, added.push(code) - 1));
		}
	}
	return { notes, rows, old, new: added };
}

/** A line's row. */
function lineRow(
	change: Change,
	oldNumber: number | undefined,
	newNumber: number | undefined,
	text: string,
	oldIndex: number | undefined,
	newIndex: number | undefined,
): DiffRow {
	return { kind: "line", change, old: oldNumber, new: newNumber, text, oldIndex, newIndex, noNewline: false };
}

/** The note a head's line makes, if any. */
function noteOf(line: string): PatchNote | undefined {
	if (line.startsWith("Binary files ") || line === "GIT binary patch") return { kind: "binary" };
	if (line.startsWith("rename from ")) return { kind: "renamed", from: line.slice("rename from ".length) };
	if (line.startsWith("copy from ")) return { kind: "copied", from: line.slice("copy from ".length) };
	if (line.startsWith("new file mode ")) return { kind: "new", mode: line.slice("new file mode ".length) };
	if (line.startsWith("deleted file mode ")) return { kind: "deleted", mode: line.slice("deleted file mode ".length) };
	if (line.startsWith("old mode ")) return { kind: "mode", from: line.slice("old mode ".length), to: "" };
	if (line.startsWith("new mode ")) return { kind: "mode", from: "", to: line.slice("new mode ".length) };
	return undefined;
}
