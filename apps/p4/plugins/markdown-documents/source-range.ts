// Where a person's selection in a rendered document lies in its Markdown: what `send` takes as a comment's `start` and
// `end`. The view draws a hidden marker before each of Elanor's blocks with the block's place in the source (`BLOCK`),
// so the blocks the selection starts and ends in are known exactly. Inside them the selected words are looked for in
// the source, skipping the inline markup the reader doesn't see (`**`, `_`, backticks, a link's brackets) and reading
// any run of white space as one, never starting in what the source holds and the reader doesn't see (a link's address,
// an image's alt text, a code fence's info string, a reference definition, a list item's mark: `hiddenSpans`); and not
// the first such match but the one selected: as many matches, overlapping ones too, are passed over as the reader's
// words show before the selection in its first block. Found, the comment covers just them, else the whole of those
// blocks. Known limit: the words before the selection are read without the breaks between elements a
// selection's text has, so a selection across elements may be counted short. The server reads the quote from the source
// (`sends.ts`), so a selection this misreads quotes too much, never words that aren't there.

import { QUOTE_MAX } from "./contract.ts";

/** The attribute on each block's marker: where the block starts in the Markdown; `BLOCK_END` where it ends. */
export const BLOCK = "data-markdown-documents-block";
export const BLOCK_END = "data-markdown-documents-block-end";

/**
 * A stretch of the Markdown, in UTF-16 code units (`end` past its last), and the words selected for it as a draft keeps
 * them (cut to `QUOTE_MAX`, never inside a surrogate pair).
 */
export type SourceRange = { readonly start: number; readonly end: number; readonly selected: string };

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
	// The reader's words from its first block's start to the selection's end: as many matches start before the
	// selection's start as come before the selected one, overlapping ones too (in "banana", the second "ana" has one
	// before it, which ends inside it).
	const before = content.ownerDocument.createRange();
	before.setStart(first.element, 0);
	before.setEnd(range.startContainer, range.startOffset);
	const upTo = content.ownerDocument.createRange();
	upTo.setStart(first.element, 0);
	upTo.setEnd(range.endContainer, range.endOffset);
	const occurrence = countStarting(spaced(upTo.toString()), selected, spaced(before.toString()).length);
	const kept = cut(selected, QUOTE_MAX);
	const found = end - start > SEARCH_MAX ? undefined : wordsIn(markdown.slice(start, end), selected, occurrence);
	return found === undefined
		? { start, end, selected: kept }
		: { start: start + found.start, end: start + found.end, selected: kept };
}

/** `text` with every run of white space as one space, as a selection's words are kept. */
export function spaced(text: string): string {
	return text.replace(/\s+/g, " ");
}

/** How many times `words` start in `text` before offset `before`, overlapping ones too (in "banana", "ana" twice). */
export function countStarting(text: string, words: string, before: number): number {
	let found = 0;
	for (let at = text.indexOf(words); at >= 0 && at < before; at = text.indexOf(words, at + 1)) found++;
	return found;
}

/** `text` cut to at most `max` code units, never between a surrogate pair's halves. */
export function cut(text: string, max: number): string {
	if (text.length <= max) return text;
	const low = text.charCodeAt(max);
	return text.slice(0, low >= 0xdc00 && low <= 0xdfff ? max - 1 : max);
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

/** Characters a search has examined so far, against `STEPS_MAX`. */
type Steps = { taken: number };

/**
 * Where match `occurrence` (from 0, overlapping matches counted) of `words` (white space runs as one space) is in
 * `source`, the markup the reader doesn't see skipped, white space runs read as one, none starting in what the reader
 * doesn't see (`hiddenSpans`); `undefined` where there is no such match, or finding it would examine past `STEPS_MAX`
 * characters (every one a match reads counts, skipped markup too).
 */
export function wordsIn(
	source: string,
	words: string,
	occurrence = 0,
): { readonly start: number; readonly end: number } | undefined {
	let seen = 0;
	for (const match of matchesIn(source, words)) {
		if (seen === occurrence) return match;
		seen++;
	}
	return undefined;
}

/**
 * The match of `words` in `source` (counted from 0 as `wordsIn` counts them) that starts at `at`, and where it ends;
 * `undefined` where none does: the reader's words there are no longer the comment's (or finding them would examine
 * past `STEPS_MAX`).
 */
export function matchAt(
	source: string,
	words: string,
	at: number,
): { readonly occurrence: number; readonly end: number } | undefined {
	let seen = 0;
	for (const match of matchesIn(source, words)) {
		if (match.start > at) return undefined;
		if (match.start === at) return { occurrence: seen, end: match.end };
		seen++;
	}
	return undefined;
}

/** The matches of `words` in `source` in order (see `wordsIn`), ending once a search examined `STEPS_MAX` characters. */
function* matchesIn(source: string, words: string): Generator<{ readonly start: number; readonly end: number }> {
	const hidden = hiddenSpans(source);
	const steps: Steps = { taken: 0 };
	for (let start = 0; start < source.length; start++) {
		steps.taken++;
		if (source[start] !== words[0] || within(hidden, start)) continue;
		const end = matchedFrom(source, start, words, steps);
		if (steps.taken > STEPS_MAX) return;
		if (end !== undefined) yield { start, end };
	}
}

/** A stretch of the source the reader doesn't see: from `start` to `end` (past its last), sorted by `start`. */
type Span = readonly [start: number, end: number];

/**
 * What `source` holds that the reader doesn't see, found in one pass: link and image addresses (`](…)`, nested
 * parentheses balanced), an image's alt text (`![…]`), a code fence's info string, a reference definition's line, and
 * a list item's mark or number at a line's start.
 */
function hiddenSpans(source: string): Span[] {
	const spans: Span[] = [];
	for (let at = 0; at < source.length; at++) {
		if (source[at] === "]" && source[at + 1] === "(") {
			const end = closing(source, at + 1);
			if (end !== undefined) spans.push([at + 1, end]);
		} else if (source[at] === "!" && source[at + 1] === "[") {
			const end = source.indexOf("]", at + 2);
			if (end >= 0 && !source.slice(at, end).includes("\n")) spans.push([at + 2, end]);
		}
		if (at === 0 || source[at - 1] === "\n") {
			const line = source.slice(at, source.indexOf("\n", at) >= 0 ? source.indexOf("\n", at) : source.length);
			const fence = /^ {0,3}(`{3,}|~{3,})/.exec(line);
			const mark = /^\s*(\d{1,9}[.)]|[-+*])\s/.exec(line);
			if (fence !== null) spans.push([at + fence[0].length, at + line.length]);
			else if (/^ {0,3}\[[^\]]+\]:/.test(line)) spans.push([at, at + line.length]);
			else if (mark !== null) spans.push([at, at + mark[0].length]);
		}
	}
	return spans.sort((a, b) => a[0] - b[0]);
}

/** Where the `(` at `open` of `source` is closed on its line, nested parentheses balanced; `undefined` if it isn't. */
function closing(source: string, open: number): number | undefined {
	let depth = 0;
	for (let at = open; at < source.length && source[at] !== "\n"; at++) {
		if (source[at] === "(") depth++;
		else if (source[at] === ")" && --depth === 0) return at + 1;
	}
	return undefined;
}

/** Whether offset `at` falls in one of `spans` (sorted by start): a binary search. */
function within(spans: readonly Span[], at: number): boolean {
	let low = 0;
	let high = spans.length - 1;
	while (low <= high) {
		const middle = (low + high) >> 1;
		const [start, end] = spans[middle]!;
		if (at < start) high = middle - 1;
		else if (at >= end) low = middle + 1;
		else return true;
	}
	return false;
}

/** Where a match of `words` starting at `start` in `source` ends, or `undefined` where none starts there. */
function matchedFrom(source: string, start: number, words: string, steps: Steps): number | undefined {
	let at = start;
	for (let index = 0; index < words.length; index++) {
		const wanted = words[index]!;
		if (wanted === " ") {
			// One space in the words: at least one character of white space or markup in the source, all of it taken.
			const from = at;
			at = pastSpace(source, at, steps);
			if (at === from) return undefined;
			continue;
		}
		while (at < source.length && source[at] !== wanted && MARKUP.has(source[at]!)) {
			at++;
			steps.taken++;
		}
		steps.taken++;
		if (source[at] !== wanted) return undefined;
		at++;
	}
	return at;
}

/**
 * Where a run of white space and markup from `from` in `source` ends: a list item's number too, but only at a line's
 * start (what follows a line break and its marks), so a number the reader sees mid-line ("version 2.") stays.
 */
function pastSpace(source: string, from: number, steps: Steps): number {
	let at = from;
	let lineStart = source[from - 1] === "\n";
	while (at < source.length) {
		steps.taken++;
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
