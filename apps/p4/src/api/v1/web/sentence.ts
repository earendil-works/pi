// A translated sentence with parts of the page among its words (a picker, a chip, a name in bold): the code passes
// `slot(index)` as the message's value for each part, the message puts it where its language does, and the page cuts
// the rendered text at the marks and puts the parts in their places. Written with `createElement`: `/v1/web` loads as
// plain modules (Node strips types but runs no JSX).

import { createElement, Fragment, type ReactNode } from "react";

/** A piece of a sentence cut at its slots: its own words, or the slot standing for the part at `index`. */
export type SentencePart =
	| { readonly kind: "text"; readonly text: string }
	| { readonly kind: "slot"; readonly index: number };

/** What `Sentence` takes: `text`, a message rendered with `slot(index)` values, and `slots`, the parts by index. */
export type SentenceProps = { readonly text: string; readonly slots: readonly ReactNode[] };

/**
 * `text` with each slot's part of `slots` in its place, in the order the language put them. A part keeps its mount
 * while the sentence around it changes (another message, another language): it is keyed by its index.
 */
export function Sentence({ text, slots }: SentenceProps): ReactNode {
	// A language naming a part twice gets a second copy; its key tells the two apart.
	const seen = new Set<number>();
	return sentenceParts(text).map((part, at) => {
		if (part.kind === "text") return createElement(Fragment, { key: `text-${at}` }, part.text);
		const key = seen.has(part.index) ? `slot-${part.index}-${at}` : `slot-${part.index}`;
		seen.add(part.index);
		return createElement(Fragment, { key }, slots[part.index]);
	});
}

/** A slot in a text, its index captured: a split by it alternates words and indices. */
const SLOT = /\uE000(\d+)\uE001/;

/** `text` (a message rendered with `slot(index)` values) cut at its slots, in order; no empty words. */
export function sentenceParts(text: string): readonly SentencePart[] {
	return text.split(SLOT).flatMap((piece, at): SentencePart[] => {
		if (at % 2 === 1) return [{ kind: "slot", index: Number(piece) }];
		return piece === "" ? [] : [{ kind: "text", text: piece }];
	});
}

/** The value a message gets for the part at `index`: private-use characters around it, which no message holds. */
export function slot(index: number): string {
	return `\uE000${index}\uE001`;
}
