// The text rules of a doc, over its Markdown as read: its title and summary from its head, its headings (ATX lines
// outside fenced code) with their keys `h<n>`, what a section key or heading answers, lossless parts of any text, and
// the outline's pages. Pure: the server reads the file, these cut it.

import { invalid } from "@earendil-works/p4/v1";
import { DOCS_READ } from "./tool-names.ts";

/** A doc's heading: its key (`h<n>`, its 1-based index in the doc), level (1 to 6), text, and where its line starts. */
export type Heading = { readonly key: string; readonly level: number; readonly title: string; readonly at: number };

/** A span of a doc's text: what reading a key answers. */
export type Span = { readonly key: string; readonly start: number; readonly end: number };

/** A doc's text and headings, split once per read. */
export type DocTree = { readonly text: string; readonly headings: readonly Heading[] };

/** One outline row: a heading's key, level, title (at most `HEADING_CHARS`), its own text's size, its span's size. */
export type OutlineRow = {
	readonly key: string;
	readonly level: number;
	readonly title: string;
	readonly own: number;
	readonly span: number;
};

/** One page of an outline, as `Docs.outline` answers it. */
export type OutlinePage = {
	readonly kind: "outline";
	readonly doc: string;
	readonly title: string;
	readonly page: number;
	readonly pages: number;
	readonly headings: OutlineRow[];
};

/** A listing's summary of a doc: one line, as code mode shows a search hit's description (`HIT_DESCRIPTION_CHARS`). */
export const SUMMARY_CHARS = 600;

/** A piece of a long text: Durable cuts a script's answer past 40,000 characters, its JSON envelope and escapes in. */
export const PART_CHARS = 30_000;

/** An outline page's JSON, by the same limit as a part. */
export const OUTLINE_PAGE_CHARS = 30_000;

/** A heading's title in the outline; a longer one ends with "…" (its key reads it). */
export const HEADING_CHARS = 200;

/**
 * A doc's title (the `# ` heading on its first non-blank line, else `fallback`) and summary (the paragraph after it,
 * on one line).
 */
export function headOf(head: string, fallback: string): { readonly title: string; readonly summary: string } {
	const lines = head.split(LINE_BREAK);
	let at = 0;
	while (at < lines.length && lines[at]!.trim() === "") at++;
	const line = lines[at] ?? "";
	const first = columns(line) > 3 ? undefined : atxHeading(line.trimStart());
	const title = first?.level === 1 && first.title !== "" ? first.title : undefined;
	if (title !== undefined) at++;
	while (at < lines.length && lines[at]!.trim() === "") at++;
	const paragraph: string[] = [];
	for (; at < lines.length && lines[at]!.trim() !== "" && !BLOCK_START.test(lines[at]!); at++)
		paragraph.push(lines[at]!.trim());
	return { title: title ?? fallback, summary: cut(paragraph.join(" "), SUMMARY_CHARS, true) };
}

/** A line break as CommonMark reads one: CRLF, LF or a lone CR. */
const LINE_BREAK = /\r\n|\n|\r/;

/** A line that starts a block other than a paragraph: a heading, a list, a table, a quote, code, HTML. */
const BLOCK_START = /^\s*(#|[-*+]\s|\d+[.)]\s|\||>|```|~~~|<)|^ {4}/;

/**
 * `text` split into its headings, in order: ATX `#` lines outside fenced code, as CommonMark reads them. A list item's
 * content starts at its content column (the marker, then one to four columns of space; more, or none, count as one),
 * and lines indented at least that far belong to it; its first line's rest is read as such a line (a fence or a
 * heading may stand on the marker's line). A fence opens on a line of three or more backticks or tildes at most three
 * columns past its container (the top level, or the content column of the list item holding it); a backtick fence's
 * info string holds no backtick. It closes on a line of the same character, at least as long, with nothing after it,
 * at most three columns past its container; a list item's fence also ends where the item does (a line indented less
 * than its content column, read again outside it). A line four or more columns past its container is indented code:
 * neither a fence nor a heading. Lines end at CRLF, LF or a lone CR; offsets are the text's own.
 */
export function treeOf(text: string): DocTree {
	const headings: Heading[] = [];
	let fence: Fence | undefined;
	// The content columns of the list items holding the current line, innermost last.
	const items: number[] = [];
	// The open paragraph's depth in `items`, while the last line read was one of its lines.
	let paragraph: number | undefined;
	for (const { line, at } of linesOf(text)) {
		if (line.trim() === "") {
			paragraph = undefined;
			continue;
		}
		let indent = columns(line);
		if (fence !== undefined) {
			// A fence in a list item ends with the item; the line is then read outside it.
			if (indent >= fence.container) {
				if (closes(line, indent, fence)) fence = undefined;
				continue;
			}
			fence = undefined;
		}
		let rest = line.trimStart();
		// A paragraph's line indented less than its item's content (a lazy continuation) keeps the item open, so a marker
		// after it starts the item's sibling, not a list interrupting a paragraph.
		if (paragraph !== undefined && items.length > 0 && indent < items.at(-1)! && !startsBlock(rest, indent)) continue;
		while (items.length > 0 && indent < items.at(-1)!) items.pop();
		let container = items.at(-1) ?? 0;
		// A paragraph still open at this depth (its item didn't end here) is interrupted only by a list that may do so.
		let interrupts = paragraph !== undefined && paragraph <= items.length;
		// A list item's marker line: its rest is the item's first line, at its content column.
		for (
			let item = listItem(rest, indent, container, interrupts);
			item !== undefined;
			item = listItem(rest, indent, container, interrupts)
		) {
			items.push(item.content);
			rest = item.rest;
			indent = item.content;
			container = item.content;
			interrupts = false;
		}
		if (indent - container > 3 || rest === "") continue;
		const opened = OPENING.exec(rest);
		if (opened !== null && !(opened[1]![0] === "`" && opened[2]!.includes("`"))) {
			fence = { char: opened[1]![0]!, length: opened[1]!.length, container };
			paragraph = undefined;
			continue;
		}
		const heading = atxHeading(rest);
		if (heading !== undefined) headings.push({ key: `h${headings.length + 1}`, ...heading, at });
		paragraph = heading !== undefined || THEMATIC_BREAK.test(rest) ? undefined : items.length;
	}
	return { text, headings };
}

/**
 * Whether `rest` (a line's text after its indentation, `indent` columns in) starts a block rather than continue a
 * paragraph lazily: a list item's marker, a fence, a heading or a thematic break, at most three columns in.
 */
function startsBlock(rest: string, indent: number): boolean {
	if (indent > 3) return false;
	return (
		/^(?:[-*+]|\d{1,9}[.)])(?:[ \t]|$)/.test(rest) ||
		OPENING.test(rest) ||
		atxHeading(rest) !== undefined ||
		THEMATIC_BREAK.test(rest)
	);
}

/** An open fence: its character, its length, and its container's content column. */
type Fence = { readonly char: string; readonly length: number; readonly container: number };

/** Each line of `text` without its break, and where it starts. */
function* linesOf(text: string): Generator<{ readonly line: string; readonly at: number }> {
	const breaks = /\r\n|\n|\r/g;
	let at = 0;
	for (let found = breaks.exec(text); found !== null; found = breaks.exec(text)) {
		yield { line: text.slice(at, found.index), at };
		at = found.index + found[0].length;
	}
	if (at < text.length) yield { line: text.slice(at), at };
}

/** The columns of `line`'s leading whitespace from column `from`, a tab to the next multiple of four (CommonMark). */
function columns(line: string, from = 0): number {
	let column = from;
	for (const char of line) {
		if (char === " ") column++;
		else if (char === "\t") column += 4 - (column % 4);
		else break;
	}
	return column - from;
}

/**
 * The list item `rest` (a line's text after its indentation, `indent` columns in) starts, at most three columns past
 * its container: its content column and the rest of its line; none for any other line (a thematic break is none).
 * Interrupting a paragraph (`interrupts`), only an item with content does, and an ordered one only when it starts at 1
 * (CommonMark): `2.` on a wrapped paragraph's next line is the paragraph's text.
 */
function listItem(
	rest: string,
	indent: number,
	container: number,
	interrupts: boolean,
): { readonly content: number; readonly rest: string } | undefined {
	if (indent - container > 3 || THEMATIC_BREAK.test(rest)) return undefined;
	const marker = LIST_MARKER.exec(rest);
	if (marker === null) return undefined;
	const after = rest.slice(marker[0].length);
	const ordered = /^\d/.test(marker[0]);
	if (interrupts && (after.trim() === "" || (ordered && Number(marker[0].slice(0, -1)) !== 1))) return undefined;
	const end = indent + marker[0].length;
	const padding = columns(after, end);
	const content = after.trim() === "" || padding > 4 ? end + 1 : end + padding;
	if (after !== "" && padding === 0) return undefined;
	return { content, rest: after.trim() === "" ? "" : padding > 4 ? after.replace(/^[ \t]/, "") : after.trimStart() };
}

/** A list item's marker: a bullet, or one to nine digits and `.` or `)`. */
const LIST_MARKER = /^(?:[-*+]|\d{1,9}[.)])/;

/** A thematic break (`***`, `- - -`, `___`), which a bullet's marker doesn't start. */
const THEMATIC_BREAK = /^(?:(?:\*[ \t]*){3,}|(?:-[ \t]*){3,}|(?:_[ \t]*){3,})$/;

/** A fence's opening line, after its indentation: its run of backticks or tildes, then its info string. */
const OPENING = /^(`{3,}|~{3,})(.*)$/;

/** Whether `line` closes `fence`: its character, at least as long, nothing after it, at most three columns in. */
function closes(line: string, indent: number, fence: Fence): boolean {
	const closing = /^\s*(`{3,}|~{3,})\s*$/.exec(line);
	return (
		closing !== null &&
		closing[1]![0] === fence.char &&
		closing[1]!.length >= fence.length &&
		indent - fence.container <= 3
	);
}

/**
 * An ATX heading, from a line's text after its indentation (CommonMark: one to six `#`, then a space or the end; a
 * closing `#` run dropped). Its indentation is the caller's to judge.
 */
function atxHeading(rest: string): { readonly level: number; readonly title: string } | undefined {
	const match = /^(#{1,6})(?:[ \t]+(.*))?$/.exec(rest);
	if (match === null) return undefined;
	const title = (match[2] ?? "").replace(/(?:^|[ \t]+)#+[ \t]*$/, "").trim();
	return { level: match[1]!.length, title };
}

/** The text before the first heading, keyed `h0`, when there is any. */
const PREAMBLE = "h0";

/**
 * What `section` answers in `tree`: a key (`h<n>`, `h0` the text before the first heading), or the text of exactly one
 * heading; the heading's line through the line before the next heading of its level or a higher one. In a section-only
 * doc (`whole: false`) the title heading, whose span would run to the doc's end, answers only its introduction.
 */
export function sectionOf(tree: DocTree, section: string, whole: boolean): Span {
	const { headings, text } = tree;
	if (/^h\d+$/.test(section)) {
		const index = Number(section.slice(1));
		if (index === 0 && headings.length > 0 && headings[0]!.at > 0)
			return { key: PREAMBLE, start: 0, end: headings[0]!.at };
		if (index === 0 && headings.length === 0 && text.length > 0) return { key: PREAMBLE, start: 0, end: text.length };
		if (index >= 1 && index <= headings.length) return spanOf(tree, index - 1, whole);
		throw noSection();
	}
	const named: number[] = [];
	headings.forEach((heading, index) => {
		if (heading.title === section) named.push(index);
	});
	if (named.length === 1) return spanOf(tree, named[0]!, whole);
	if (named.length > 1)
		throw invalid(
			"args",
			`docs: ${named.length} headings read "${section}": use a key from the outline (h1, h2, ...)`,
		);
	throw noSection();
}

/** The refusal of a section no key or heading names: one short text for any doc and any argument. */
function noSection() {
	return invalid("args", `docs: no such section: ${DOCS_READ}({ doc, outline: true }) lists the keys`);
}

/** Heading `index`'s span: to the next heading of its level or higher; a section-only doc's title heading, its own. */
function spanOf({ headings, text }: DocTree, index: number, whole: boolean): Span {
	const heading = headings[index]!;
	const end = spanEnd(headings, index, text.length);
	const title = !whole && index === 0 && end === text.length;
	return { key: heading.key, start: heading.at, end: title ? ownEnd(headings, index, text.length) : end };
}

/** Where heading `index`'s span ends: the next heading of its level or a higher one, else the doc's end. */
function spanEnd(headings: readonly Heading[], index: number, length: number): number {
	const level = headings[index]!.level;
	for (let next = index + 1; next < headings.length; next++)
		if (headings[next]!.level <= level) return headings[next]!.at;
	return length;
}

/** Where heading `index`'s own text ends: the next heading of any level, else the doc's end. */
function ownEnd(headings: readonly Heading[], index: number, length: number): number {
	return headings[index + 1]?.at ?? length;
}

/**
 * Piece `part` of `text` (1-based) and how many pieces it makes: consecutive pieces of at most `PART_CHARS`, each
 * ending at the last line break inside its window, or, in a longer line, at the window's end moved back off a
 * surrogate pair. The pieces joined are `text` exactly. Refuses a part past the last.
 */
export function partOf(text: string, part: number): { readonly text: string; readonly parts: number } {
	let piece = "";
	let parts = 0;
	for (let start = 0; start < text.length || parts === 0; ) {
		const end = pieceEnd(text, start);
		parts++;
		if (parts === part) piece = text.slice(start, end);
		start = end;
	}
	if (part > parts) throw invalid("args", `docs: no part ${part}: the text makes ${parts} part(s)`);
	return { text: piece, parts };
}

/** How many pieces `text` makes (see `partOf`). */
export function partsOf(text: string): number {
	let parts = 0;
	for (let start = 0; start < text.length || parts === 0; start = pieceEnd(text, start)) parts++;
	return parts;
}

/** Where the piece starting at `start` ends (see `partOf`). */
function pieceEnd(text: string, start: number): number {
	if (text.length - start <= PART_CHARS) return text.length;
	const window = start + PART_CHARS;
	const line = text.lastIndexOf("\n", window - 1);
	if (line >= start) return line + 1;
	return isHighSurrogate(text.charCodeAt(window - 1)) ? window - 1 : window;
}

/** Whether `code` is the first half of a surrogate pair. */
function isHighSurrogate(code: number): boolean {
	return code >= 0xd800 && code <= 0xdbff;
}

/**
 * Page `page` (1-based) of `tree`'s outline: the text before the first heading (`h0`) when there is any, then each
 * heading with its own text's size (to the next heading of any level: the sizes add up to the doc) and its span's
 * (what reading its key answers); paged so each page's JSON stays within `OUTLINE_PAGE_CHARS`. Refuses a page past
 * the last.
 */
export function outlineOf(doc: string, title: string, tree: DocTree, whole: boolean, page: number): OutlinePage {
	const rows = outlineRows(tree, whole);
	const shown = cut(title, HEADING_CHARS, false);
	// The envelope at its largest page numbers: a page's rows fit in what is left of the limit.
	const envelope = JSON.stringify({ kind: "outline", doc, title: shown, page: 1e9, pages: 1e9, headings: [] }).length;
	let pages = 1;
	let size = envelope;
	const taken: OutlineRow[] = [];
	for (const row of rows) {
		const added = JSON.stringify(row).length + 1;
		if (size + added > OUTLINE_PAGE_CHARS && size > envelope) {
			pages++;
			size = envelope;
		}
		size += added;
		if (pages === page) taken.push(row);
	}
	if (page > pages) throw invalid("args", `docs: no page ${page}: the outline has ${pages} page(s)`);
	return { kind: "outline", doc, title: shown, page, pages, headings: taken };
}

/** Every row of `tree`'s outline, in order. */
function outlineRows(tree: DocTree, whole: boolean): OutlineRow[] {
	const { headings, text } = tree;
	const rows: OutlineRow[] = [];
	const first = headings[0]?.at ?? text.length;
	if (first > 0) rows.push({ key: PREAMBLE, level: 0, title: "", own: first, span: first });
	headings.forEach((heading, index) => {
		const span = spanOf(tree, index, whole);
		rows.push({
			key: heading.key,
			level: heading.level,
			title: cut(heading.title, HEADING_CHARS, false),
			own: ownEnd(headings, index, text.length) - heading.at,
			span: span.end - span.start,
		});
	});
	return rows;
}

/** `text` within `max` characters: longer, cut (at a word when `atWord`) and ended with "…", never inside a pair. */
function cut(text: string, max: number, atWord: boolean): string {
	if (text.length <= max) return text;
	let end = max - 1;
	if (atWord) {
		const space = text.lastIndexOf(" ", end);
		if (space > 0) end = space;
	}
	if (isHighSurrogate(text.charCodeAt(end - 1))) end--;
	return `${text.slice(0, end).trimEnd()}…`;
}
