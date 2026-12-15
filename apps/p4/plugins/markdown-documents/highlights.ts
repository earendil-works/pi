// The words a person's comments not sent yet are about, highlighted where the document shows them (CSS custom
// highlights: the page's DOM stays as React made it). Each comment's words are found in the text of the blocks from the
// one its place starts in; a comment whose words aren't found there (a selection across a link's address, say) shows
// no highlight, and is still listed with its words.

import { type RefObject, useLayoutEffect } from "react";
import type { DraftComment } from "./comment-drafts.ts";
import { BLOCK } from "./source-range.ts";

/** The highlight's name, which `documents.module.css` styles (`::highlight(pi-markdown-documents-comments)`). */
const NAME = "pi-markdown-documents-comments";

/** Highlights `comments`' words in `content` while it shows them (none: nothing highlighted). */
export function useCommentHighlights(content: RefObject<HTMLElement | null>, comments: readonly DraftComment[]): void {
	useLayoutEffect(() => {
		const element = content.current;
		// Feature detection: a browser without custom highlights shows the comments listed only.
		if (element === null || comments.length === 0 || typeof CSS === "undefined" || !("highlights" in CSS)) return;
		const ranges = comments.flatMap((comment) => {
			const range = rangeOf(element, comment);
			return range === undefined ? [] : [range];
		});
		CSS.highlights.set(NAME, new Highlight(...ranges));
		return () => {
			CSS.highlights.delete(NAME);
		};
	}, [content, comments]);
}

/** The DOM range of `comment`'s words in `content`, from the block its place starts in; `undefined` where not found. */
function rangeOf(content: HTMLElement, comment: DraftComment): Range | undefined {
	const marker = [...content.querySelectorAll(`[${BLOCK}]`)].findLast(
		(element) => Number(element.getAttribute(BLOCK)) <= comment.start,
	);
	if (marker === undefined) return undefined;
	// The text nodes after the marker, with where each starts in their joined text.
	const walker = content.ownerDocument.createTreeWalker(content, NodeFilter.SHOW_TEXT);
	walker.currentNode = marker;
	const nodes: { readonly node: Text; readonly at: number }[] = [];
	let text = "";
	for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
		// The walker shows text nodes only.
		nodes.push({ node: node as Text, at: text.length });
		text += node.nodeValue ?? "";
	}
	const found = spaced(text).indexOf(comment.selected);
	if (found < 0) return undefined;
	const start = pointAt(nodes, original(text, found));
	const end = pointAt(nodes, original(text, found + comment.selected.length));
	if (start === undefined || end === undefined) return undefined;
	const range = content.ownerDocument.createRange();
	range.setStart(start.node, start.offset);
	range.setEnd(end.node, end.offset);
	return range;
}

/** `text` with every run of white space as one space, as a selection's words are kept. */
function spaced(text: string): string {
	return text.replace(/\s+/g, " ");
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
