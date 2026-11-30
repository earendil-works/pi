// Which suggestions to offer: the trigger before the caret (`@` at a word's start, `/` at the text's) and what was
// typed after it. Pure, on the text before the caret, so it works the same for any text field.
import { CHIP_CHARACTER, type TextRange } from "./model.ts";

/**
 * Where a trigger opens suggestions: at the start of the whole text only (`start`), of a line (`line-start`), of a
 * word (`word-start`: after a space, a line break, an opening bracket or quotation mark, or a chip), or anywhere.
 */
export type SuggestionPosition = "start" | "line-start" | "word-start" | "anywhere";

/** A character that opens suggestions, and where (default: at a word's start). */
export type SuggestionTrigger = { readonly character: string; readonly position?: SuggestionPosition | undefined };

/** A trigger being typed: which, what follows it up to the caret (the query), and the range of both. */
export type SuggestionMatch = { readonly character: string; readonly query: string; readonly range: TextRange };

/** What may stand right before a trigger at a word's start, besides a space: an opening bracket or quotation mark. */
const OPENING = new Set(["(", "[", "{", "<", '"', "'", "`", "“", "‘", "«", CHIP_CHARACTER]);

/** Whether a trigger at `index` of `text` is at `position`. */
function at(text: string, index: number, position: SuggestionPosition): boolean {
	const before = text[index - 1];
	switch (position) {
		case "start":
			return index === 0;
		case "line-start":
			return before === undefined || before === "\n";
		case "word-start":
			return before === undefined || /\s/.test(before) || OPENING.has(before);
		case "anywhere":
			return true;
	}
}

/**
 * The trigger nearest before the caret in the word the caret ends, in `before` (the text before the caret, a chip as
 * one character), with what was typed after it. A word ends at a space, a line break or a chip.
 */
export function findMatch(before: string, triggers: readonly SuggestionTrigger[]): SuggestionMatch | null {
	let start = before.length;
	while (start > 0 && !/\s/.test(before[start - 1] ?? "") && before[start - 1] !== CHIP_CHARACTER) start -= 1;
	let found: SuggestionMatch | null = null;
	for (const { character, position = "word-start" } of triggers) {
		for (
			let index = before.lastIndexOf(character);
			index >= start;
			index = index > 0 ? before.lastIndexOf(character, index - 1) : -1
		) {
			if (!at(before, index, position)) continue;
			if (!found || index > found.range.start)
				found = {
					character,
					query: before.slice(index + character.length),
					range: { start: index, end: before.length },
				};
			break;
		}
	}
	return found;
}
