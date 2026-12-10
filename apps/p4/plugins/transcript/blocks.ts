// Markdown by block (the performance rule for streaming): an answer's text is cut into its top-level blocks
// (paragraphs, lists, code blocks, tables...) by Marked's lexer. While it streams, the blocks later text can't change
// are settled: lexed once, kept, and drawn once (the block's component is memoized by its text); only the open blocks
// at the end are lexed again as text arrives. A committed answer's blocks are lexed once, when its row mounts.

import { lexer, type Token, type TokensList } from "marked";

/** One top-level block: its Markdown source and its token (with its inline tokens). */
export type Block = { readonly raw: string; readonly token: Token };

/** How text is lexed: Marked's lexer with GitHub's additions and a line break where a line breaks (chat). */
export type Lex = (text: string) => TokensList;

/** Marked's lexer as the transcript reads Markdown. */
export const lexMarkdown: Lex = (text) => lexer(text, { gfm: true, breaks: true });

/** `text`'s blocks, lexed once. */
export function blocksOf(text: string, lex: Lex = lexMarkdown): readonly Block[] {
	return blocksIn(lex(text));
}

/**
 * The blocks of a text that grows (a streaming answer): the settled ones kept from the last update, the open ones lexed
 * again. A text that doesn't continue the last one starts over.
 */
export class StreamingBlocks {
	readonly #lex: Lex;
	#text = "";
	/** Where the open rest starts in the text. */
	#offset = 0;
	#settled: Block[] = [];
	#blocks: readonly Block[] = [];

	constructor(lex: Lex = lexMarkdown) {
		this.#lex = lex;
	}

	/** `text`'s blocks: the settled ones (the same objects as before) and the open ones. */
	update(text: string): readonly Block[] {
		if (text === this.#text) return this.#blocks;
		if (!text.startsWith(this.#text)) {
			this.#offset = 0;
			this.#settled = [];
		}
		this.#text = text;
		const rest = text.slice(this.#offset);
		const tokens = this.#lex(rest);
		// A link definition resolves references in every block, settled ones too, and a rest lexed alone misses the
		// definitions before it: a text with one is lexed whole and settles nothing.
		if (Object.keys(tokens.links).length > 0) {
			this.#blocks = blocksIn(this.#offset === 0 ? tokens : this.#lex(text));
			this.#offset = 0;
			this.#settled = [];
			return this.#blocks;
		}
		const open = firstOpen(tokens);
		const settling = tokens.slice(0, open);
		const source = settling.map((token) => token.raw).join("");
		// Settled only when their sources are the rest's start as written: Marked normalizes some whitespace, and then
		// the rest is lexed whole again, which is correct, only slower.
		if (source !== "" && rest.startsWith(source)) {
			this.#settled = this.#settled.concat(blocksIn(settling));
			this.#offset += source.length;
			this.#blocks = [...this.#settled, ...blocksIn(tokens.slice(open))];
		} else {
			this.#blocks = [...this.#settled, ...blocksIn(tokens)];
		}
		return this.#blocks;
	}
}

/**
 * The index of the first block later text can still change. The last block can always grow. While its first line is
 * incomplete, it can also stop being a block of its own and continue the block before it, so that one stays open too:
 * `See issue\n#` lexes as a paragraph and an empty heading, `See issue\n#12959` as one paragraph. Once a block's first
 * line is complete, what it is, and so where the block before it ends, no longer changes.
 */
function firstOpen(tokens: readonly Token[]): number {
	const last = tokens.findLastIndex((token) => token.type !== "space");
	if (last <= 0 || tokens[last]!.raw.includes("\n")) return Math.max(last, 0);
	return Math.max(
		tokens.findLastIndex((token, index) => index < last && token.type !== "space"),
		0,
	);
}

/** The blocks among `tokens`: every token but the blank lines between them. */
function blocksIn(tokens: readonly Token[]): Block[] {
	return tokens.filter((token) => token.type !== "space").map((token) => ({ raw: token.raw, token }));
}
