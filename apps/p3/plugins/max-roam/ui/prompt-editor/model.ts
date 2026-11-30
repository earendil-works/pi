// A prompt's value as plain data: text and chips in order, with offsets in which a chip counts as one character, and
// edits by range. Pure, so every edit rule is unit tested without a page.

/** What every chip has: an id, unique in its value, and the label it shows and is read out by. */
export type PromptChip = { readonly id: string; readonly label: string };

/** A piece of a prompt: text, or one of the app's chips. */
export type PromptSegment<T extends PromptChip> = string | T;

/** A prompt's value: text and chips in order. Adjacent texts are one, and there is no empty text. */
export type PromptValue<T extends PromptChip> = readonly PromptSegment<T>[];

/** A range of offsets in a value: a chip spans one. */
export type TextRange = { readonly start: number; readonly end: number };

/** A chip stands for this character where a value is read as text (`offsetText`): one offset, as in the value. */
export const CHIP_CHARACTER = "\uFFFC";

export const isChip = <T extends PromptChip>(segment: PromptSegment<T> | undefined): segment is T =>
	segment !== undefined && typeof segment !== "string";

/** A caret at `offset`. */
export const caretAt = (offset: number): TextRange => ({ start: offset, end: offset });

/**
 * `segments` as a value: adjacent texts joined, empty ones dropped, and a chip whose id came before dropped (an id
 * names one chip).
 */
export function normalize<T extends PromptChip>(segments: readonly PromptSegment<T>[]): PromptValue<T> {
	const result: PromptSegment<T>[] = [];
	const ids = new Set<string>();
	for (const segment of segments) {
		if (isChip(segment)) {
			if (ids.has(segment.id)) continue;
			ids.add(segment.id);
			result.push(segment);
			continue;
		}
		if (!segment) continue;
		const last = result.at(-1);
		if (last !== undefined && !isChip(last)) result[result.length - 1] = last + segment;
		else result.push(segment);
	}
	return result;
}

const lengthOf = <T extends PromptChip>(segment: PromptSegment<T>): number => (isChip(segment) ? 1 : segment.length);

/** How many offsets a value spans. */
export const valueLength = <T extends PromptChip>(value: PromptValue<T>): number =>
	value.reduce((total, segment) => total + lengthOf(segment), 0);

/** The value as text with each chip as `CHIP_CHARACTER`: offsets line up with the value's. */
export const offsetText = <T extends PromptChip>(value: PromptValue<T>): string =>
	value.map((segment) => (isChip(segment) ? CHIP_CHARACTER : segment)).join("");

/** The part of a value between two offsets. */
export function sliceValue<T extends PromptChip>(value: PromptValue<T>, start: number, end = Number.POSITIVE_INFINITY) {
	const result: PromptSegment<T>[] = [];
	let at = 0;
	for (const segment of value) {
		const length = lengthOf(segment);
		const from = Math.max(start - at, 0);
		const to = Math.min(end - at, length);
		if (from < to) result.push(isChip(segment) ? segment : segment.slice(from, to));
		at += length;
		if (at >= end) break;
	}
	return result;
}

/** `value` with `range` replaced by `content`. A chip is one offset, so a range never splits one. */
export const replaceRange = <T extends PromptChip>(
	value: PromptValue<T>,
	range: TextRange,
	content: readonly PromptSegment<T>[],
): PromptValue<T> => normalize([...sliceValue(value, 0, range.start), ...content, ...sliceValue(value, range.end)]);

/** The chip at `offset`, if one is there. */
export function chipAt<T extends PromptChip>(value: PromptValue<T>, offset: number): T | undefined {
	const [segment] = sliceValue(value, offset, offset + 1);
	return isChip(segment) ? segment : undefined;
}

/** Where the chip `id` is, or -1. */
export function offsetOfChip<T extends PromptChip>(value: PromptValue<T>, id: string): number {
	let at = 0;
	for (const segment of value) {
		if (isChip(segment) && segment.id === id) return at;
		at += lengthOf(segment);
	}
	return -1;
}

/** The chips of a value. */
export const chipsOf = <T extends PromptChip>(value: PromptValue<T>): T[] => value.filter(isChip);

/** The chips `before` has and `after` does not, by id. */
export function removedChips<T extends PromptChip>(before: PromptValue<T>, after: PromptValue<T>): T[] {
	const kept = new Set(chipsOf(after).map((chip) => chip.id));
	return chipsOf(before).filter((chip) => !kept.has(chip.id));
}

/** Whether two values hold the same text and the same chips (the same objects: a chip is changed by replacing it). */
export const sameValue = <T extends PromptChip>(a: PromptValue<T>, b: PromptValue<T>): boolean =>
	a.length === b.length && a.every((segment, index) => segment === b[index]);

/** The value as text, each chip written by `chipToText`. */
export const toText = <T extends PromptChip>(value: PromptValue<T>, chipToText: (chip: T) => string): string =>
	value.map((segment) => (isChip(segment) ? chipToText(segment) : segment)).join("");
