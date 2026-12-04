// How names are compared and searched (target §14): a name folded (decomposed, its marks dropped, lower case) is what
// lists order by ("apple" before "Zebra", "Ärger" beside "Arm"), and a search matches when each of its folded words
// starts a word of the folded name. One rule for the server's lists and the page's own sorts and filters
// (`compareNames`, `matchesWords`, exported from `/v1/web`: whole lists come by key). A workspace's folded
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

/** A row a page sorts by name: its id and name. */
export type Named = { readonly id: string; readonly name: string };

/** Each row's folded name, made once per row object (a whole list's rows are kept, never changed: Chord's values). */
const FOLDED = new WeakMap<Named, string>();

/** `row`'s folded name, made at its first comparison. */
function foldedOf(row: Named): string {
	let folded = FOLDED.get(row);
	if (folded === undefined) {
		folded = foldName(row.name);
		FOLDED.set(row, folded);
	}
	return folded;
}

/**
 * Orders two rows of a whole list as the server orders names: by their folded names ("apple" before "Zebra"), the id
 * breaking ties. For `rows.sort(compareNames)` on the page.
 */
export function compareNames(a: Named, b: Named): number {
	const x = foldedOf(a);
	const y = foldedOf(b);
	if (x !== y) return x < y ? -1 : 1;
	return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/** Whether `name` matches `query` as the server's search does: each folded word of the query starts a word of it. */
export function matchesWords(name: string, query: string): boolean {
	return matches(name, wordsOf(query));
}
