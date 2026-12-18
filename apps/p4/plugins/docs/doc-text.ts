// The text rules of a doc, over its Markdown as read: its title and summary from its head, its headings (marked's
// top-level headings, as the page reads them) with their keys `h<n>`, what a section key or heading answers, lossless
// parts of any text, and the outline's pages. Pure: the server reads the file, these cut it.

import { invalid } from "@earendil-works/p4/v1";
import { Marked, type Tokens } from "@earendil-works/p4/v1/server";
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
	const first = /^ {0,3}#/.test(line) ? atxHeading(line.trimStart()) : undefined;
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
 * `text` split into its headings, in order: the top-level headings of marked's block lexer, the reader the page's
 * Markdown is built on (`Marked`, `/v1/server`), so a doc's outline is what the page shows. Headings inside lists,
 * quotes and code are no top-level tokens; ATX and setext headings both are. Marked reads `text` with its line breaks
 * made LF (CRLF and lone CR alike), and its top-level tokens' `raw` texts are that text in order, whole: a heading's
 * offset is the sum of the `raw` lengths before it, mapped back over each CRLF made one character.
 */
export function treeOf(text: string): DocTree {
	const read = text.replace(LINE_BREAKS, "\n");
	const headings: Heading[] = [];
	const crlf = crlfIn(text);
	let at = 0;
	for (const token of MARKDOWN.lexer(read)) {
		if (token.type === "heading") {
			// Marked's `Token` holds a generic member (`type: string`), so its tag doesn't narrow: a heading is this shape.
			const heading = token as Tokens.Heading;
			headings.push({
				key: `h${headings.length + 1}`,
				level: heading.depth,
				title: heading.text,
				at: at + before(crlf, at),
			});
		}
		at += token.raw.length;
	}
	return { text, headings };
}

/** One Markdown reader for every doc: its own defaults, untouched by any other reader's `use`. */
const MARKDOWN = new Marked();

/** Every line break marked reads as LF. */
const LINE_BREAKS = /\r\n|\r/g;

/** Where each CRLF of `text` sits in the text marked reads (one character less per CRLF before it), in order. */
function crlfIn(text: string): number[] {
	const found: number[] = [];
	for (let at = text.indexOf("\r\n"); at !== -1; at = text.indexOf("\r\n", at + 2)) found.push(at - found.length);
	return found;
}

/** How many CRLFs end before offset `at` of the text marked reads (each one character shorter there). */
function before(crlf: readonly number[], at: number): number {
	let low = 0;
	let high = crlf.length;
	while (low < high) {
		const middle = (low + high) >> 1;
		if (crlf[middle]! < at) low = middle + 1;
		else high = middle;
	}
	return low;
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
