// Where a person's selection in a rendered document lies in its Markdown: what `send` takes as a comment's `start` and
// `end`. The view draws a hidden marker before each of Elanor's blocks with the block's place in the source (`BLOCK`),
// so the blocks the selection starts and ends in are known exactly. Inside them the selected words are looked for in
// the source, skipping the inline markup the reader doesn't see (`**`, `_`, backticks, a link's brackets) and reading
// any run of white space as one, never inside a link's address (which the reader doesn't see either); and not the first
// such match but the one selected: as many matches are passed over as the reader's words show before the selection in
// those blocks (`occurrence`). Found, the comment covers just them, else the whole of those blocks. The server reads
// the quote from the source (`sends.ts`), so a selection this misreads quotes too much, never words that aren't there.

/** The attribute on each block's marker: where the block starts in the Markdown; `BLOCK_END` where it ends. */
export const BLOCK = "data-markdown-documents-block";
export const BLOCK_END = "data-markdown-documents-block-end";

/**
 * A stretch of the Markdown, in UTF-16 code units (`end` past its last), the words selected for it, and which match of
 * those words in their blocks they are (`occurrence`, from 0), as the highlights find them again.
 */
export type SourceRange = {
	readonly start: number;
	readonly end: number;
	readonly selected: string;
	readonly occurrence: number;
};

/**
 * The longest stretch of source the selected words are looked for in, without markup: past it the comment covers the
 * blocks whole.
 */
const SEARCH_MAX = 20_000;

/**
 * How many characters a search compares at most (a selection of a long run of one letter compares its length at each
 * start): past it the comment covers its blocks whole, so a selection costs at most this.
 */
const STEPS_MAX = 2_000_000;

/** Inline markup the reader doesn't see, skipped in the source while matching the selected words. */
const MARKUP = new Set(["*", "_", "`", "~", "[", "]", "\\", "<", ">"]);

/**
 * What starts a line in the source and the reader doesn't see (a list item's, a heading's, a quote's, a table's marks),
 * skipped where the selected words have white space: never inside a word, where `-` is a hyphen.
 */
const LINE_MARKUP = new Set(["-", "+", "#", "|"]);

/** An ordered list item's number at a line's start (`1.`, `12)`), skipped as line markup is. */
const ITEM_NUMBER = /^\d{1,9}[.)]/;

/**
 * Where `selection`'s range, inside `content` (the drawn version of `markdown`), lies in `markdown`; `undefined` for a
 * selection that is empty, collapsed, or not wholly in `content`'s blocks.
 */
export function sourceRange(content: HTMLElement, selection: Selection, markdown: string): SourceRange | undefined {
	if (selection.rangeCount === 0 || selection.isCollapsed) return undefined;
	const range = selection.getRangeAt(0);
	const selected = spaced(selection.toString()).trim();
	if (selected === "") return undefined;
	const first = blockOf(content, range.startContainer);
	const last = blockOf(content, range.endContainer);
	if (first === undefined || last === undefined) return undefined;
	const start = first.start;
	const end = Math.max(first.end, last.end);
	// The reader's words before the selection in its first block: as many matches come before the selected one.
	const before = content.ownerDocument.createRange();
	before.setStart(first.element, 0);
	before.setEnd(range.startContainer, range.startOffset);
	const occurrence = count(spaced(before.toString()), selected);
	const found = end - start > SEARCH_MAX ? undefined : wordsIn(markdown.slice(start, end), selected, occurrence);
	return found === undefined
		? { start, end, selected, occurrence }
		: { start: start + found.start, end: start + found.end, selected, occurrence };
}

/** `text` with every run of white space as one space, as a selection's words are kept. */
export function spaced(text: string): string {
	return text.replace(/\s+/g, " ");
}

/** How many times `words` occur in `text`, not overlapping. */
export function count(text: string, words: string): number {
	let found = 0;
	for (let at = text.indexOf(words); at >= 0; at = text.indexOf(words, at + words.length)) found++;
	return found;
}

/**
 * The block `node` is in, by the marker before its top-level element in `content`'s Markdown root: its place in the
 * source and that element.
 */
function blockOf(
	content: HTMLElement,
	node: Node,
): { readonly start: number; readonly end: number; readonly element: Element } | undefined {
	const root = content.firstElementChild;
	if (root === null || !root.contains(node)) return undefined;
	let top: Node | null = node;
	while (top !== null && top.parentNode !== root) top = top.parentNode;
	if (!(top instanceof Element)) return undefined;
	for (let at: Element | null = top; at !== null; at = at.previousElementSibling) {
		const start = at.getAttribute(BLOCK);
		const end = at.getAttribute(BLOCK_END);
		if (start !== null && end !== null) return { start: Number(start), end: Number(end), element: top };
	}
	return undefined;
}

/**
 * Where match `occurrence` (from 0) of `words` (white space runs as one space) is in `source`, the markup the reader
 * doesn't see skipped, white space runs read as one, none inside a link's address; `undefined` where there is no such
 * match, or finding it would compare past `STEPS_MAX`.
 */
export function wordsIn(
	source: string,
	words: string,
	occurrence = 0,
): { readonly start: number; readonly end: number } | undefined {
	let seen = 0;
	let steps = 0;
	for (let start = 0; start < source.length; start++) {
		if (source[start] !== words[0] || inLinkAddress(source, start)) continue;
		const end = matchedFrom(source, start, words);
		steps += (end ?? start + words.length) - start;
		if (steps > STEPS_MAX) return undefined;
		if (end === undefined) continue;
		if (seen === occurrence) return { start, end };
		seen++;
		start = end - 1;
	}
	return undefined;
}

/** Whether offset `at` of `source` is inside a link's address (`[words](address)`), which the reader doesn't see. */
function inLinkAddress(source: string, at: number): boolean {
	const opened = source.lastIndexOf("](", at);
	if (opened < 0) return false;
	const between = source.slice(opened + 2, at);
	return !between.includes(")") && !between.includes("\n");
}

/** Where a match of `words` starting at `start` in `source` ends, or `undefined` where none starts there. */
function matchedFrom(source: string, start: number, words: string): number | undefined {
	let at = start;
	for (let index = 0; index < words.length; index++) {
		const wanted = words[index]!;
		if (wanted === " ") {
			// One space in the words: at least one character of white space or markup in the source, all of it taken.
			const from = at;
			at = pastSpace(source, at);
			if (at === from) return undefined;
			continue;
		}
		while (at < source.length && source[at] !== wanted && MARKUP.has(source[at]!)) at++;
		if (source[at] !== wanted) return undefined;
		at++;
	}
	return at;
}

/**
 * Where a run of white space and markup from `from` in `source` ends: a list item's number too, but only at a line's
 * start (what follows a line break and its marks), so a number the reader sees mid-line ("version 2.") stays.
 */
function pastSpace(source: string, from: number): number {
	let at = from;
	let lineStart = source[from - 1] === "\n";
	while (at < source.length) {
		const char = source[at]!;
		if (/\s/.test(char) || MARKUP.has(char) || LINE_MARKUP.has(char)) {
			if (char === "\n") lineStart = true;
			at++;
			continue;
		}
		const number = lineStart ? ITEM_NUMBER.exec(source.slice(at, at + 11)) : null;
		if (number === null) break;
		at += number[0].length;
		lineStart = false;
	}
	return at;
}
