// The words a person's comments not sent yet are about, highlighted where the document shows them (CSS custom
// highlights: the page's DOM stays as React made it). The page has one highlight of that name, shared by every document
// view open on it (two panes, two documents): each view adds its own ranges and takes back only those. Each comment's
// words are found in the text of its own blocks only (from the block its place now starts in to the one it ends in),
// the match its place is now: which match of its words in the Markdown of those blocks starts where its anchor does
// and ends where it ends, so a copy of the words written before it takes nothing, and words after it never extend it.
// One whose words don't fill its place any more (edited since) or aren't drawn as such (a selection across blocks)
// shows no highlight and is still listed with its words.

import { type RefObject, useLayoutEffect } from "react";
import { QUOTE_MAX } from "./contract.ts";
import { BLOCK, BLOCK_END, matchAt, spaced } from "./source-range.ts";

/** A comment as highlighted: its place in the rendered Markdown now and its words. */
export type Mark = { readonly start: number; readonly end: number; readonly selected: string };

/** The highlight's name, which `documents.module.css` styles (`::highlight(pi-markdown-documents-comments)`). */
const NAME = "pi-markdown-documents-comments";

/**
 * Highlights `comments`' words in `content` while it shows them (none: nothing highlighted), found again once `drawn`,
 * the Markdown drawn there (their places are in it), changes: the text is drawn after the comments are known (a
 * reload finds them first).
 */
export function useCommentHighlights(
	content: RefObject<HTMLElement | null>,
	comments: readonly Mark[],
	drawn: string | undefined,
): void {
	useLayoutEffect(() => {
		const element = content.current;
		// Nothing drawn yet, nothing to find; feature detection: a browser without custom highlights shows the comments
		// listed only.
		if (drawn === undefined || element === null || comments.length === 0) return;
		if (typeof CSS === "undefined" || !("highlights" in CSS)) return;
		// The blocks' markers read once for all the comments.
		const markers = [...element.querySelectorAll(`[${BLOCK}]`)];
		const ranges = comments.flatMap((comment) => {
			const range = rangeOf(element, markers, drawn, comment);
			return range === undefined ? [] : [range];
		});
		const highlight = CSS.highlights.get(NAME) ?? new Highlight();
		CSS.highlights.set(NAME, highlight);
		for (const range of ranges) highlight.add(range);
		return () => {
			for (const range of ranges) highlight.delete(range);
			if (highlight.size === 0 && CSS.highlights.get(NAME) === highlight) CSS.highlights.delete(NAME);
		};
	}, [content, comments, drawn]);
}

/**
 * The DOM range of `comment`'s words in `content` (its blocks' `markers`, drawn from `markdown`), in the text of the
 * blocks from the one its place starts in to the one it ends in: the match of its words its place is in the Markdown
 * (overlapping matches counted as the selection counted them); `undefined` where none fills its place.
 */
function rangeOf(
	content: HTMLElement,
	markers: readonly Element[],
	markdown: string,
	comment: Mark,
): Range | undefined {
	const first = markers.findLastIndex((marker) => Number(marker.getAttribute(BLOCK)) <= comment.start);
	const last = markers.findIndex((marker) => Number(marker.getAttribute(BLOCK_END)) >= comment.end);
	if (first < 0 || last < first) return undefined;
	const from = Number(markers[first]!.getAttribute(BLOCK));
	const to = Number(markers[last]!.getAttribute(BLOCK_END));
	const match = matchAt(markdown.slice(from, to), comment.selected, comment.start - from);
	// Its words must end where its anchor does (before it, where the words kept are the first `QUOTE_MAX` of a longer
	// selection: then `cut` kept `QUOTE_MAX` code units, or one fewer where it stepped back before a surrogate pair):
	// never painted past the anchor, onto words after a partial deletion left it shorter.
	if (match === undefined) return undefined;
	const matchEnd = from + match.end;
	if (matchEnd > comment.end || (matchEnd < comment.end && comment.selected.length < QUOTE_MAX - 1)) return undefined;
	const { occurrence } = match;
	// The text nodes from the first block's marker to the marker after the last block, with where each starts in their
	// joined text.
	const stop = markers[last + 1];
	const walker = content.ownerDocument.createTreeWalker(content, NodeFilter.SHOW_TEXT);
	walker.currentNode = markers[first]!;
	const nodes: { readonly node: Text; readonly at: number }[] = [];
	let text = "";
	for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
		if (stop !== undefined && stop.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING) break;
		// The walker shows text nodes only.
		nodes.push({ node: node as Text, at: text.length });
		text += node.nodeValue ?? "";
	}
	const found = nth(spaced(text), comment.selected, occurrence);
	if (found < 0) return undefined;
	const start = pointAt(nodes, original(text, found));
	const end = pointAt(nodes, original(text, found + comment.selected.length));
	if (start === undefined || end === undefined) return undefined;
	const range = content.ownerDocument.createRange();
	range.setStart(start.node, start.offset);
	range.setEnd(end.node, end.offset);
	return range;
}

/** Where match `occurrence` (from 0, overlapping ones counted) of `words` starts in `text`; -1 where there is none. */
function nth(text: string, words: string, occurrence: number): number {
	let at = text.indexOf(words);
	for (let seen = 0; seen < occurrence && at >= 0; seen++) at = text.indexOf(words, at + 1);
	return at;
}

/** Where the `index`th character of `spaced(text)` is in `text`. */
function original(text: string, index: number): number {
	let at = 0;
	let seen = 0;
	while (at < text.length && seen < index) {
		if (/\s/.test(text[at]!)) while (at + 1 < text.length && /\s/.test(text[at + 1]!)) at++;
		at++;
		seen++;
	}
	return at;
}

/** The text node and offset at `index` of the nodes' joined text. */
function pointAt(
	nodes: readonly { readonly node: Text; readonly at: number }[],
	index: number,
): { readonly node: Text; readonly offset: number } | undefined {
	const found = nodes.findLast(({ at }) => at <= index);
	return found === undefined ? undefined : { node: found.node, offset: index - found.at };
}
