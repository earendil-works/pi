// Which words at the end of a line of text stay together, so that the last one is not alone on a line of its own.

/** A last word up to this long (characters) is not left alone, when it and the word before it are up to `PAIR`. */
const LAST_WORD = 12;
const PAIR = 24;

/**
 * Splits `text`, which ends a line of a paragraph, before its last two words: what comes before them, and the two.
 * Undefined when they are not to be held together: fewer than three words, or long ones, which fill a line well
 * enough and, held together, might not fit a narrow column.
 */
export function lastWords(text: string): { before: string; pair: string } | undefined {
	const words = /^([\s\S]*\s)(\S+\s+(\S+))$/.exec(text);
	const before = words?.[1];
	const pair = words?.[2];
	const last = words?.[3];
	if (before === undefined || !pair || !last || last.length > LAST_WORD || pair.length > PAIR) return undefined;
	return { before, pair };
}
