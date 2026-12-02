// How names are compared and searched (target §14): a name folded (decomposed, its marks dropped, lower case) is what
// lists order by ("apple" before "Zebra", "Ärger" beside "Arm"), and a search matches when each of its folded words
// starts a word of the folded name. One rule for the server's lists and the page's own filters. A workspace's folded
// name is stored (`things.workspaces.sort`, its ordered cache indexes walk it): a change of this rule needs that column
// migrated; the other records fold their names in their caches' `map`, at each load.

/** `text` folded: decomposed, its marks dropped, lower case; `text` itself when folding changes nothing (shared). */
export function foldName(text: string): string {
	const folded = text.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();
	return folded === text ? text : folded;
}

/** The folded words of `text`: runs of letters and digits, case and accents dropped. */
export function wordsOf(text: string): string[] {
	return foldName(text).match(/[\p{L}\p{N}]+/gu) ?? [];
}

/** Whether every word of `words` (folded) starts a word of `name`; no words: every name. */
export function matches(name: string, words: readonly string[]): boolean {
	if (words.length === 0) return true;
	const own = wordsOf(name);
	return words.every((word) => own.some((each) => each.startsWith(word)));
}
