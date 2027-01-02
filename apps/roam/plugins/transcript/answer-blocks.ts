// An answer as rows of the list, one per Markdown block (`AnswerBlocks`): a long answer is then many small rows, and while
// it is written only its last one changes. Cut by Elanor's own splitter, so a block renders as it does within the whole
// text, the same while written and once committed.
//
// The first block takes the answer's row: its key, its scroll anchor. Each further one is a row keyed by the answer and
// its offset in the text (`a:<time>#<offset>`), which stays from its first letter on. A row changes when its block
// settles or another comes after it, never with a word: the block being written is read by its own row (`CutAnswer.view`).

import {
	type BlockNode,
	type MarkdownBlock,
	MarkdownBlocks,
	parseBlock,
	repairOpenEnd,
} from "@earendil-works/elanor-markdown/core";
import type { EntryId } from "@earendil-works/pi-durable";
import type { AssistantMessage, EntryRecord } from "@earendil-works/pi-roam/v1/web";
import { answerOf } from "./content.ts";
import type { LiveSlices, LiveStore } from "./live-store.ts";
import { RowCache } from "./row-cache.ts";
import { ANSWER_TAGS, type AnswerPart, type AnswerRowOf, type AnyRow, answerKey } from "./rows.ts";

/** What of a block decides the room around it, as Elanor's Prose spaces its blocks (`rows.module.css`). */
export type BlockKind = "h2" | "h3" | "h4" | "code" | "large" | "rule" | "text" | "diagram";

/** A block as its row draws it: the same object while nothing of it changes. */
export type BlockView = {
	readonly block: MarkdownBlock;
	readonly kind: BlockKind;
	/** The block's before it; none for the first. */
	readonly after: BlockKind | undefined;
	/** It is the one being written. */
	readonly growing: boolean;
};

/**
 * One answer's text in its blocks. While it is written it reads the live text itself, when it is asked: what is read in
 * one render is of one frame, and no reading tells anybody anything.
 */
export class CutAnswer {
	readonly #cut = new MarkdownBlocks({ allowedTags: ANSWER_TAGS });
	readonly #views = new Map<number, BlockView>();
	/** Where its text comes from while it is written; none once committed. */
	#live: { readonly store: LiveStore; readonly key: string } | undefined;
	#read: LiveSlices["answer"];
	#text = "";
	#blocks: readonly MarkdownBlock[] = [];
	#settled = 0;
	#growing: MarkdownBlock | undefined;

	/** Calls `listener` at the frames that may change it, until the returned function is called. */
	readonly subscribe: (listener: () => void) => () => void;

	/** The answer written at `live`'s key; none: one committed already (`commit`). */
	constructor(live: { readonly store: LiveStore; readonly key: string } | undefined) {
		this.#live = live;
		this.subscribe = (listener) => live?.store.subscribe("answer", listener) ?? NOT_FOLLOWED;
	}

	/** Takes the committed text, for good; the blocks it had written keep what they are. */
	commit(text: string): void {
		this.#live = undefined;
		this.#take(text, false);
	}

	/** Takes the live text as of the last frame; what it had when that is another answer's already, or none. */
	#follow(): void {
		if (this.#live === undefined) return;
		const answer = this.#live.store.get("answer");
		if (answer === undefined || answer === this.#read || answerKey(answer) !== this.#live.key) return;
		this.#read = answer;
		this.#take(textOf(answer), true);
	}

	#take(text: string, writing: boolean): void {
		this.#text = text;
		const { settled, open, growing } = this.#cut.update(text, { writing });
		const first = settled.filter((block) => shows(block, false));
		const blocks = [...first, ...open.filter((block) => shows(block, block === growing))];
		// A text that shows nothing (a comment alone) is an answer all the same: its foot stands there.
		this.#blocks = blocks.length === 0 ? [...settled, ...open].slice(0, 1) : blocks;
		this.#settled = writing ? first.length : this.#blocks.length;
		this.#growing = growing;
	}

	/** The answer's text. */
	get text(): string {
		this.#follow();
		return this.#text;
	}

	/** Its blocks that show something, in order. */
	get blocks(): readonly MarkdownBlock[] {
		this.#follow();
		return this.#blocks;
	}

	/** How many of them, from the first, no further text changes. */
	get settled(): number {
		this.#follow();
		return this.#settled;
	}

	/** The block at `start` as it is now; as last seen once it went (its row goes with the list's next render). */
	view(start: number): BlockView {
		this.#follow();
		const before = this.#views.get(start);
		const index = this.#indexOf(start);
		const block = this.#blocks[index];
		if (block === undefined) return before!;
		const growing = block === this.#growing;
		const previous = this.#blocks[index - 1];
		// Only the last block grows.
		const after = previous === undefined ? undefined : kindOf(previous, false);
		if (before?.block === block && before.growing === growing && before.after === after) return before;
		const view = { block, kind: kindOf(block, growing), after, growing };
		this.#views.set(start, view);
		return view;
	}

	/** Where the block at `start` is: they lie in the order of their starts. */
	#indexOf(start: number): number {
		let low = 0;
		let high = this.#blocks.length - 1;
		while (low < high) {
			const middle = (low + high) >> 1;
			if (this.#blocks[middle]!.start < start) low = middle + 1;
			else high = middle;
		}
		return this.#blocks[low]?.start === start ? low : -1;
	}
}

/** The answers of one shown conversation in their blocks (see the file's head). */
export class AnswerBlocks {
	readonly #live: LiveStore;
	readonly #cuts = new WeakMap<EntryRecord, CutAnswer>();
	readonly #rows = new RowCache<AnyRow>();
	/** The answer being written, or written last, by its row's key while it streamed. */
	#written: { readonly key: string; readonly cut: CutAnswer } | undefined;
	#shape: readonly unknown[] = [];

	constructor(live: LiveStore) {
		this.#live = live;
	}

	/** Calls `listener` at the frames that change the answer being written. */
	readonly subscribe = (listener: () => void): (() => void) => this.#live.subscribe("answer", listener);

	/** The rows the answer being written takes, as one value that changes with them: its blocks' places, what settled. */
	readonly shape = (): readonly unknown[] => {
		const answer = this.#live.get("answer");
		const cut = answer === undefined ? undefined : this.#cutAt(answerKey(answer));
		const shape = cut === undefined ? NO_SHAPE : [cut, cut.settled, ...cut.blocks.map(({ start }) => start)];
		if (shape.length !== this.#shape.length || shape.some((each, index) => each !== this.#shape[index]))
			this.#shape = shape;
		return this.#shape;
	};

	/**
	 * `rows` with each answer's row in its blocks'; a block's row is the same object while it draws the same. `named`: the
	 * entry the page's address names.
	 */
	rows(rows: readonly AnyRow[], named: EntryId | undefined): readonly AnyRow[] {
		const all: AnyRow[] = [];
		for (const row of rows) {
			if (row.kind !== "answer" && row.kind !== "streaming") {
				all.push(row);
				continue;
			}
			const cut = this.#cutOf(row);
			const { blocks, settled } = cut;
			const ringed = row.kind === "answer" && row.entry.id === named && blocks.length > 1;
			for (const [index, { start }] of blocks.entries()) {
				const last = index === blocks.length - 1;
				const key = index === 0 ? row.key : `${row.key}#${start}`;
				all.push(
					this.#rows.row(key, [row, cut, last, index < settled, ringed], () => {
						const part: AnswerPart = { cut, start, first: index === 0, last, settled: index < settled, ringed };
						return index === 0 ? { ...row, part } : { kind: "block", key, answer: row, part };
					}),
				);
			}
		}
		this.#rows.sweep();
		return all;
	}

	/** The cut of the answer written under row key `key`. */
	#cutAt(key: string): CutAnswer {
		if (this.#written?.key !== key) this.#written = { key, cut: new CutAnswer({ store: this.#live, key }) };
		return this.#written.cut;
	}

	#cutOf(row: AnswerRowOf): CutAnswer {
		if (row.kind === "streaming") return this.#cutAt(row.key);
		let cut = this.#cuts.get(row.entry);
		if (cut !== undefined) return cut;
		// The answer just written goes on with its blocks: they keep what they drew.
		cut = this.#written?.key === row.streamingKey ? this.#written.cut : new CutAnswer(undefined);
		// SAFETY: a committed answer's entry holds its assistant message.
		cut.commit(answerOf(row.entry.model![0] as AssistantMessage).text);
		this.#cuts.set(row.entry, cut);
		return cut;
	}
}

const NOT_FOLLOWED = (): void => {};

const NO_SHAPE: readonly unknown[] = [];

/** How many characters of an answer `row` shows, for a list that treats long rows apart; 0 while it may still grow. */
export function blockLength(row: AnyRow): number {
	const part = row.kind === "block" || row.kind === "answer" || row.kind === "streaming" ? row.part : undefined;
	return part?.settled === true ? part.cut.view(part.start).block.source.length : 0;
}

function textOf(answer: NonNullable<LiveSlices["answer"]>): string {
	// SAFETY: the live answer is the JSON form of an assistant message; its text parts are the same strings.
	return answerOf(answer as unknown as AssistantMessage).text;
}

/** What may show nothing: a link's definition, HTML that is a comment or an element left out. */
const MAY_BE_BLANK = /^\s*(?:\[|<|$)/;

/** Whether `block` draws anything; one being written may not yet (a fence's first line): an empty row has room around it. */
function shows(block: MarkdownBlock, growing: boolean): boolean {
	if (growing) return repairOpenEnd(block.source, ANSWER_TAGS).text.trim() !== "";
	return !MAY_BE_BLANK.test(block.source) || nodesOf(block, false).length > 0;
}

/** Each block's nodes as parsed: a block that changed is another object. */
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

/** Elanor's headings by the level the transcript gives them (`answer-markdown.tsx`): one below their depth. */
const HEADINGS = ["h2", "h2", "h3", "h4", "h4", "h4", "h4"] as const;

const HTML_HEADING = /^h[1-6]$/;

function kindOf(block: MarkdownBlock, open: boolean): BlockKind {
	const node = nodesOf(block, open)[0];
	switch (node?.type) {
		case "heading":
			return HEADINGS[node.depth];
		case "codeBlock":
			return "code";
		case "diagram":
			return "diagram";
		case "blockquote":
			return "large";
		case "thematicBreak":
			return "rule";
		case "element": {
			if (HTML_HEADING.test(node.name)) return HEADINGS[Number(node.name[1]) as 1];
			// Prose gives what wraps a heading the heading's room.
			for (const child of node.children) if (child.type === "heading") return HEADINGS[child.depth];
			return "text";
		}
		default:
			return "text";
	}
}
