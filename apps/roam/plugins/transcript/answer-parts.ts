// A long answer in parts: a few of its Markdown blocks each, in an element of their own, within the one element that holds
// its text (plugins count letters in it, and look for one answer in one row). While it is written only its last part
// changes, and in Safari the list paints each part as a picture and lets go of those far from the reader
// (`list/layered-rows.ts`). A short answer is one part: what Elanor's Markdown draws by itself.

import { type BlockNode, type MarkdownBlock, parseBlock } from "@earendil-works/elanor-markdown/core";
import { PIECE_LINES } from "./code-ahead.ts";
import { ANSWER_TAGS } from "./rows.ts";

/** Consecutive blocks of an answer. */
export type AnswerPart = {
	readonly blocks: readonly MarkdownBlock[];
	/** What the block before the first is, by what Elanor's Prose spaces its blocks by; none for an answer's first part. */
	readonly after: Spaced | undefined;
};

/** The element Prose sees in a block: what leaves the same room below it. */
export type Spaced = "h2" | "h3" | "h4" | "pre" | "blockquote" | "separator" | "div";

/** From this many lines on, of the letters a phone's line has, a part is full: some 800 px there, half of it on a desktop. */
const FULL = 30;
const LINE = 45;

/** How many such lines `source` takes, blank ones aside; never less than an answer's parts need to be more than one. */
function linesOf(source: string): number {
	let lines = 0;
	for (const line of source.split("\n")) lines += Math.ceil(line.length / LINE);
	return lines;
}

/** Whether an answer of `text` may be in several parts. */
export const isLong = (text: string): boolean => linesOf(text) >= FULL;

/** Whether `block` is code of more than one piece (`code-ahead.ts`, `PIECE_LINES`), its two fences beside it. */
export const isTallCode = ({ source }: MarkdownBlock): boolean =>
	/^ {0,3}(?:```|~~~)/.test(source) && source.split("\n").length > PIECE_LINES + 2;

const known = new WeakMap<MarkdownBlock, number>();

function heightOf(block: MarkdownBlock): number {
	let lines = known.get(block);
	if (lines === undefined) {
		lines = linesOf(block.source);
		known.set(block, lines);
	}
	return lines;
}

/**
 * `blocks` in parts, `growing` the one being written in. A part is full by what stands in it, never by what comes: so
 * text that is still to come never moves a block to another part, and the cut is the same once all of it is there.
 */
export function partsOf(
	blocks: readonly MarkdownBlock[],
	growing: MarkdownBlock | undefined,
	full = FULL,
): readonly AnswerPart[] {
	const parts: { readonly blocks: MarkdownBlock[]; readonly after: Spaced | undefined }[] = [];
	let lines = 0;
	for (const block of blocks) {
		const last = parts.at(-1);
		const after = last === undefined || lines < full ? undefined : spacedAbove(last.blocks);
		// What draws nothing (a comment, a link's address) begins no part: the one after it would be a first block twice.
		if (last === undefined || (after !== undefined && spacedOf(block, block === growing) !== undefined)) {
			parts.push({ blocks: [block], after });
			lines = 0;
		} else last.blocks.push(block);
		if (block !== growing) lines += heightOf(block);
	}
	return parts;
}

/** The last of `blocks` that draws something; none where nothing does. */
function spacedAbove(blocks: readonly MarkdownBlock[]): Spaced | undefined {
	for (let at = blocks.length - 1; at >= 0; at--) {
		const spaced = spacedOf(blocks[at]!, false);
		if (spaced !== undefined) return spaced;
	}
	return undefined;
}

/** Elanor's headings by the level the transcript gives them (`answer-markdown.tsx`): one below their depth. */
const HEADINGS = ["h2", "h2", "h3", "h4", "h4", "h4", "h4"] as const;

const HTML_HEADING = /^h[1-6]$/;

/** What Prose sees in `block`; none where it draws nothing. */
function spacedOf(block: MarkdownBlock, open: boolean): Spaced | undefined {
	const node = nodesOf(block, open)[0];
	switch (node?.type) {
		case undefined:
			return undefined;
		case "heading":
			return HEADINGS[node.depth];
		case "codeBlock":
			return "pre";
		case "diagram":
		case "blockquote":
			return "blockquote";
		case "thematicBreak":
			return "separator";
		case "element": {
			if (HTML_HEADING.test(node.name)) return HEADINGS[Number(node.name[1]) as 1];
			// Prose gives what wraps a heading the heading's room.
			for (const child of node.children) if (child.type === "heading") return HEADINGS[child.depth];
			return "div";
		}
		default:
			return "div";
	}
}

/** Each settled block's nodes as parsed: a block that changed is another object. */
const parsed = new WeakMap<MarkdownBlock, readonly BlockNode[]>();

function nodesOf(block: MarkdownBlock, open: boolean): readonly BlockNode[] {
	const options = { breaks: true, open, allowedTags: ANSWER_TAGS };
	if (open) return parseBlock(block, options).nodes;
	let nodes = parsed.get(block);
	if (nodes === undefined) {
		nodes = parseBlock(block, options).nodes;
		parsed.set(block, nodes);
	}
	return nodes;
}
