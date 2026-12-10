// How a source ranks a label against a query (target §18), one scale for every source, the server's searches
// included: exact 100, a prefix 80, every word of the query starting a word of the label 60 (`matchesWords`, as the
// page's lists filter; only for a query with a letter or digit: one of punctuation alone has no words, which every label
// would match), a substring 50, its characters in order 1 to 20 (the closer together, the higher), else 0 (left out).
// Case and accents are folded first. A query holding a `/` (a path) matches only labels holding one. Lengths and places are UTF-16 code units throughout, so a character outside the
// Basic Multilingual Plane (an emoji) counts as its two units on both sides. Pure, on every host: `/v1` and `/v1/web`
// export `rankLabel` (a server's search ranks with it); `matchesWords` comes from the things layer's file, which is.

import type { JsonValue } from "@earendil-works/p4/v1";
import { matchesWords } from "@earendil-works/p4/v1";
import type { SourceItem } from "./contract.web.ts";

/** How well `label` matches `query`, from 0 (no match: leave it out) to 100 (the same); an empty query: 1. */
export function rankLabel(query: string, label: string): number {
	const wanted = fold(query.trim());
	if (wanted === "") return 1;
	const own = fold(label);
	// A query naming a path (it holds a `/`) matches only labels that are paths: a person or a thing is no step of one.
	if (wanted.includes("/") && !own.includes("/")) return 0;
	if (own === wanted) return 100;
	if (own.startsWith(wanted)) return 80;
	if (WORDY.test(wanted) && matchesWords(label, query)) return 60;
	if (own.includes(wanted)) return 50;
	return inOrder(wanted, own);
}

/** A letter or a digit: a query with one has words. */
const WORDY = /[\p{L}\p{N}]/u;

/** `text` folded: decomposed, its marks dropped, lower case (the lists' folding). */
function fold(text: string): string {
	return text.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();
}

/** 1 to 20 when `wanted`'s characters are in `own` in order (20: side by side), else 0. */
function inOrder(wanted: string, own: string): number {
	let first = -1;
	let end = 0;
	for (const char of wanted) {
		const at = own.indexOf(char, end);
		if (at === -1) return 0;
		if (first === -1) first = at;
		end = at + char.length;
	}
	// Both in code units: `wanted` side by side spans exactly its own length (20).
	return Math.max(1, Math.round((20 * wanted.length) / (end - first)));
}

/** How many items a source reports at most. */
const SOURCE_MAX = 20;

/** The best of `items` a source reports: by score, then label, at most `SOURCE_MAX`. */
export function topItems<R extends JsonValue>(items: readonly SourceItem<R>[]): readonly SourceItem<R>[] {
	return [...items].sort(byRank).slice(0, SOURCE_MAX);
}

/** Orders two items as a group shows them: the higher score first, then by label. */
export function byRank(
	a: { readonly score: number; readonly label: string },
	b: { readonly score: number; readonly label: string },
): number {
	return b.score - a.score || a.label.localeCompare(b.label);
}
