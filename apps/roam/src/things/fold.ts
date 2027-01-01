// How names are compared and searched (target §14): one rule for the server's lists and the page's sorts and filters.
// A workspace's folded name is stored (`pi.things.workspaces.sort`, which the agents picker matches a search
// against): a change of this rule needs that column migrated; the other records fold their names in their caches'
// `map`, at each load.

import type { GroupId, KindName, PartyKey, PersonId, ThingId, WorkspaceId } from "@earendil-works/pi-roam/v1";

/** `text` folded: decomposed, its marks dropped, lower case; `text` itself when folding changes nothing (shared). */
export function foldName(text: string): string {
	const folded = text.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();
	return folded === text ? text : folded;
}

// Both widths of the Japanese long vowel mark belong to the Common script, but work like kana here.
const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\u30fc\uff70]/u;

// Split runs at CJK boundaries so mixed names ("用户ID", "ユーザーID") keep Latin/digit tokens at word starts while
// keeping contiguous CJK runs together.
const WORD = new RegExp(`${CJK.source}+|(?:(?!${CJK.source})[\\p{L}\\p{N}])+`, "gu");

/** The folded words of `text`: runs of CJK characters or of other letters and digits, case and accents dropped. */
export function wordsOf(text: string): string[] {
	return foldName(text).match(WORD) ?? [];
}

/**
 * Whether every word of `words` (folded) matches a word of `name`: CJK runs anywhere inside a word of `name`, other
 * words at a word start; no words: every name.
 */
export function matches(name: string, words: readonly string[]): boolean {
	if (words.length === 0) return true;
	const own = wordsOf(name);
	return words.every((word) =>
		CJK.test(word) ? own.some((each) => each.includes(word)) : own.some((each) => each.startsWith(word)),
	);
}

/**
 * A row a page sorts by name: its name, and its own id or key under the name of what it is, which breaks ties
 * (required: a row with none would tie with every row of its name). A list's row has its own field; a kind's title
 * row its `kind`.
 */
export type Named = { readonly name: string } & (
	| { readonly thing: ThingId }
	| { readonly workspace: WorkspaceId }
	| { readonly partyKey: PartyKey }
	| { readonly person: PersonId }
	| { readonly group: GroupId }
	| { readonly kind: KindName }
);

/** Every key field a `Named` row may carry, each optional: what `keyOf` reads. */
type KeyFields = {
	readonly thing?: string;
	readonly workspace?: string;
	readonly partyKey?: string;
	readonly person?: string;
	readonly group?: string;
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

/**
 * Orders two of a person's role rows (`PersonRoleRow`) as their summary and their sheet list them, with no locale: by
 * the folded place name, then the folded thing name (a place's own row first), the row's key breaking ties.
 */
export function comparePersonRoles(a: RoleAt, b: RoleAt): number {
	return (
		compareFolded(a.place, b.place) ||
		compareFolded(a.thing?.name ?? "", b.thing?.name ?? "") ||
		(a.at < b.at ? -1 : a.at > b.at ? 1 : 0)
	);
}

/** What `comparePersonRoles` reads of a role row: its place's name, its thing's, and its key. */
type RoleAt = {
	readonly at: string;
	readonly place: string;
	readonly thing: { readonly name: string } | null;
};

/** Two names by their folded forms, by code unit. */
function compareFolded(a: string, b: string): number {
	const [x, y] = [foldName(a), foldName(b)];
	return x < y ? -1 : x > y ? 1 : 0;
}

/** `row`'s own id or key (see `Named`): its own id before its kind (a thing row carries both). */
function keyOf(row: Named): string {
	const keys: KeyFields = row;
	return keys.thing ?? keys.workspace ?? keys.partyKey ?? keys.person ?? keys.group ?? keys.kind ?? "";
}

/** Whether `name` matches `query`: each folded CJK word inside a word of it, each other word at a word start. */
export function matchesWords(name: string, query: string): boolean {
	return matches(name, wordsOf(query));
}
