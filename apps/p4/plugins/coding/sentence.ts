// A message with parts of the page among its words (the start screen's pickers): the page renders the message with a
// mark in each part's place and cuts it at the marks, so each language orders its words around the parts itself.

/** A piece of a message cut at its marks: its own words, or the part its value `index` stands for. */
export type Piece =
	| { readonly kind: "words"; readonly text: string }
	| { readonly kind: "part"; readonly index: number };

/**
 * The marks a message is rendered with, one per part, in the order of the message's values: private-use characters,
 * which no message holds.
 */
export const MARKS: readonly [string, string] = ["\uE000", "\uE001"];

/** Any mark, kept by a split at it. */
const MARK = new RegExp(`([${MARKS.join("")}])`, "u");

/** `text`, a message rendered with `MARKS` as its values, cut at the marks in the order its language put them. */
export function piecesOf(text: string): readonly Piece[] {
	// A capturing split: words at even places (empty ones dropped), a mark at each odd one.
	return text.split(MARK).flatMap((piece, at): Piece[] => {
		if (at % 2 === 1) return [{ kind: "part", index: MARKS.indexOf(piece) }];
		return piece === "" ? [] : [{ kind: "words", text: piece }];
	});
}
