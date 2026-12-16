// A document's live text as its renderer reads it. Elanor's Markdown reads every `\r\n` as `\n`, and its blocks' places
// are offsets in that text, while the live text keeps whatever was typed or pasted (a paste from Windows brings
// `\r\n`). A comment's place is found in the rendered text and anchored in the live one, and a comment's anchor shown
// in the rendered one: the two offsets differ by the `\r\n`s before them. A lone `\r` reads as `\n`: the same length.

/** The live text as rendered, with the offsets between the two. */
export type RenderedText = {
	/** The Markdown the renderer reads: the live text with every `\r\n` as `\n`. */
	readonly markdown: string;
	/** Offset `at` of `markdown` as an offset of the live text. */
	source(at: number): number;
	/** Offset `at` of the live text as an offset of `markdown` (inside a `\r\n`, before it). */
	rendered(at: number): number;
};

/** `text` as rendered (see the file's head): O(n) once; each offset O(log b) for b line breaks of two characters. */
export function renderedText(text: string): RenderedText {
	// Where each `\r\n` stands in `markdown` (its `\n`), in order: most texts have none, and their offsets are the same.
	const pairs: number[] = [];
	for (let at = text.indexOf("\r\n"); at >= 0; at = text.indexOf("\r\n", at + 2)) pairs.push(at - pairs.length);
	if (pairs.length === 0) return { markdown: text, source: same, rendered: same };
	return {
		markdown: text.replaceAll("\r\n", "\n"),
		// Each pair before `at` (its `\n` before `at`) had one more character in the live text.
		source: (at) => at + countBelow(pairs, at),
		rendered: (at) => {
			// The pairs whose `\r` (at `pair + index` in the live text) is before `at`, each one character fewer.
			let low = 0;
			let high = pairs.length;
			while (low < high) {
				const middle = (low + high) >> 1;
				if (pairs[middle]! + middle < at) low = middle + 1;
				else high = middle;
			}
			return at - low;
		},
	};
}

const same = (at: number) => at;

/** How many of `sorted` are below `at`: a binary search. */
function countBelow(sorted: readonly number[], at: number): number {
	let low = 0;
	let high = sorted.length;
	while (low < high) {
		const middle = (low + high) >> 1;
		if (sorted[middle]! < at) low = middle + 1;
		else high = middle;
	}
	return low;
}
