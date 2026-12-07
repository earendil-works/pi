// Markdown by block (the performance rule for streaming): an answer's text is cut into its top-level blocks
// (paragraphs, lists, code blocks, tables...) by Marked's lexer. While it streams, every block but the last is settled:
// lexed once, kept, and drawn once (the block's component is memoized by its text); only the open last block is lexed
// again as text arrives. A committed answer's blocks are lexed once, when its row mounts.

import { lexer, type Token } from "marked";

/** One top-level block: its Markdown source and its token (with its inline tokens). */
export type Block = { readonly raw: string; readonly token: Token };

/** How text is lexed: Marked's lexer with GitHub's additions and a line break where a line breaks (chat). */
export type Lex = (text: string) => readonly Token[];

/** Marked's lexer as the transcript reads Markdown. */
export const lexMarkdown: Lex = (text) => lexer(text, { gfm: true, breaks: true });

/** `text`'s blocks, lexed once. */
export function blocksOf(text: string, lex: Lex = lexMarkdown): readonly Block[] {
	return lex(text)
		.filter((token) => token.type !== "space")
		.map((token) => ({ raw: token.raw, token }));
}

/**
 * The blocks of a text that grows (a streaming answer): the settled ones kept from the last update, the rest lexed
 * again. A text that doesn't continue the last one starts over.
 */
export class StreamingBlocks {
	readonly #lex: Lex;
	#text = "";
	/** Where the unsettled rest starts in the text. */
	#offset = 0;
	#settled: Block[] = [];
	#blocks: readonly Block[] = [];

	constructor(lex: Lex = lexMarkdown) {
		this.#lex = lex;
	}

	/** `text`'s blocks: the settled ones (the same objects as before) and the open last one. */
	update(text: string): readonly Block[] {
		if (text === this.#text) return this.#blocks;
		if (!text.startsWith(this.#text)) {
			this.#offset = 0;
			this.#settled = [];
		}
		this.#text = text;
		const rest = text.slice(this.#offset);
		const tokens = this.#lex(rest);
		const last = tokens.findLastIndex((token) => token.type !== "space");
		// Settled: every block before the last; taken only when their sources are the rest's start as written (Marked
		// normalizes some whitespace, and then the rest is lexed whole again, which is correct, only slower).
		let consumed = 0;
		const settling: Block[] = [];
		for (const token of tokens.slice(0, Math.max(last, 0))) {
			consumed += token.raw.length;
			if (token.type !== "space") settling.push({ raw: token.raw, token });
		}
		if (
			consumed > 0 &&
			rest.startsWith(
				tokens
					.slice(0, last)
					.map((token) => token.raw)
					.join(""),
			)
		) {
			this.#settled = this.#settled.concat(settling);
			this.#offset += consumed;
		}
		const open = last < 0 ? undefined : tokens[last]!;
		const settledNow = this.#offset > text.length - rest.length;
		this.#blocks =
			open === undefined
				? this.#settled
				: [...this.#settled, ...(settledNow ? [] : settling), { raw: open.raw, token: open }];
		return this.#blocks;
	}
}
