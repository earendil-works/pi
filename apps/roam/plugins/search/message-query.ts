// The index and the result excerpts must agree on where a person's search terms start and end.

// Both widths of the Japanese long vowel mark belong to the Common script, but work like kana here.
const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\u30fc\uff70]/u;

/** A unit separator splits adjacent letters for FTS5 without consuming a token. */
export const TOKEN_BREAK = "\u001f";

/** FTS5's unicode61 indexes private-use characters as letters. Keep this token distinct from words in the text. */
export const GAP_TOKEN = "\ue000gap\ue000";

const BESIDE_CJK = new RegExp(`(?<=${CJK.source})(?=[\\p{L}\\p{N}])|(?<=[\\p{L}\\p{N}\\p{M}])(?=${CJK.source})`, "gu");
// Marks alone are no gap: a decomposed kana's voicing mark or a variation selector belongs to its character.
const BEFORE_GAP = new RegExp(`(?<=${CJK.source})(?=\\p{M}*[^\\p{L}\\p{N}\\p{M}][^\\p{L}\\p{N}]*${CJK.source})`, "gu");

/**
 * Give each CJK character its own token. FTS5 phrases ignore punctuation and whitespace, so put a token at a
 * real gap before inserting the artificial breaks. Otherwise 压缩 would also match 解压，缩小. The index stores this
 * text: a changed rule needs a new `FORMAT` (`database.ts`).
 */
export function splitCjk(text: string): string {
	if (!CJK.test(text)) return text;
	return text.replace(BEFORE_GAP, TOKEN_BREAK + GAP_TOKEN).replace(BESIDE_CJK, TOKEN_BREAK);
}

/** In the original text, an empty match at a real gap stands for GAP_TOKEN without changing highlight offsets. */
export const TOKEN = new RegExp(
	`${CJK.source}|${BEFORE_GAP.source}|(?!${CJK.source})[\\p{L}\\p{N}](?:(?!${CJK.source})[\\p{L}\\p{N}\\p{M}])*`,
	"gu",
);

/** Each term is a literal phrase. A NUL would end SQLite's MATCH expression mid-quote. */
export function messageTerms(query: string): readonly string[] {
	return query.replaceAll("\0", " ").match(/\S+/g) ?? [];
}

/** Quote each phrase for FTS5 and require all of them. */
export function messageMatch(query: string): string | undefined {
	const terms = messageTerms(query);
	return terms.length === 0
		? undefined
		: terms.map((term) => `"${splitCjk(term).replaceAll('"', '""')}"`).join(" AND ");
}
