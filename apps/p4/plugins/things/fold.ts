// How names are compared and searched (target §14): a name folded (decomposed, its marks dropped, lower case) is what
// lists order by ("apple" before "Zebra", "Ärger" beside "Arm"), and a search matches when each of its folded words
// starts a word of the folded name. One rule for the server's lists and the page's own sorts and filters
// (`compareNames`, `matchesWords`, exported from `/v1/web`: whole lists come by key). A workspace's folded
// name is stored (`@earendil-works/p4-things.workspaces.sort`, its ordered cache indexes walk it): a change of this
// rule needs that column migrated; the other records fold their names in their caches' `map`, at each load.

import type { GroupId, KindName, PartyKey, PersonId, ThingId, WorkspaceId } from "@earendil-works/p4/v1";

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

/**
 * A row a page sorts by name: its name, and its own id or key under the name of what it is, which breaks ties
 * (required: a row with none would tie with every row of its name). A list's row has its own field; a kind's title
 * row its `kind`, a machine's its `machine`.
 */
export type Named = { readonly name: string } & (
	| { readonly thing: ThingId }
	| { readonly workspace: WorkspaceId }
	| { readonly partyKey: PartyKey }
	| { readonly person: PersonId }
	| { readonly group: GroupId }
	| { readonly machine: ThingId }
	| { readonly kind: KindName }
);

/** Every key field a `Named` row may carry, each optional: what `keyOf` reads. */
type KeyFields = {
	readonly thing?: string;
	readonly workspace?: string;
	readonly partyKey?: string;
	readonly person?: string;
	readonly group?: string;
	readonly machine?: string;
	readonly kind?: string;
};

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
	const [p, q] = [keyOf(a), keyOf(b)];
	return p < q ? -1 : p > q ? 1 : 0;
}

/** `row`'s own id or key (see `Named`): its own id before its kind (a thing row carries both). */
function keyOf(row: Named): string {
	const keys: KeyFields = row;
	return keys.thing ?? keys.workspace ?? keys.partyKey ?? keys.person ?? keys.group ?? keys.machine ?? keys.kind ?? "";
}

/** Whether `name` matches `query` as the server's search does: each folded word of the query starts a word of it. */
export function matchesWords(name: string, query: string): boolean {
	return matches(name, wordsOf(query));
}
