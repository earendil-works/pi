// Elements inside a message's sentence (a name's button, a tagline's phrase): the code passes `slot(index)` as the
// message's value for each, the message puts it where its language does, and `slotted` splits the text it returns back
// into words and the elements between them.

/** One piece of a slotted text: words, or the element at `index` of those the code passed. */
export type SlottedPart =
	| { readonly kind: "text"; readonly text: string }
	| { readonly kind: "slot"; readonly index: number };

/** The mark that stands for element `index`: private-use characters no name or translation holds. */
export function slot(index: number): string {
	return `\uE000${index}\uE001`;
}

/** A mark in a text, its index captured: splitting by it alternates words and indices. */
const SLOT = /\uE000(\d+)\uE001/;

/** `text` split at its marks: its words and its elements, in order (words first and last, maybe empty). */
export function slotted(text: string): SlottedPart[] {
	return text
		.split(SLOT)
		.map((part, at) => (at % 2 === 0 ? { kind: "text", text: part } : { kind: "slot", index: Number(part) }));
}
