// How a source ranks a label against a query (target §18): one scale for every source, the server's searches included.
// Exact 100, a prefix 80, every query word starting a label word 60 (only for a query with a letter or digit: one of
// punctuation alone has no words, so every label would match), a substring 50, its characters in order 1 to 20, else 0.
// Case and accents are folded first; a query holding a `/` (a path) matches only labels holding one. Lengths are UTF-16
// code units on both sides. Pure, on every host: a server's search ranks with it.

import { foldName, type JsonValue, wordsOf } from "@earendil-works/pi-roam/v1";
import type { SourceItem } from "./contract.web.ts";

/** A label or query prepared once for repeated comparisons. */
export type PreparedLabel = { readonly folded: string; readonly words: readonly string[] };

/** Prepare a label as written, or a query with its surrounding whitespace trimmed. */
export function prepareLabel(text: string): PreparedLabel {
	return { folded: foldName(text), words: wordsOf(text) };
}

/** How well `label` matches `query`, from 0 (no match: leave it out) to 100 (the same); an empty query: 1. */
export function rankLabel(query: string, label: string): number {
	const wanted = foldName(query.trim());
	return wanted === "" ? 1 : rank(wanted, foldName(label));
}

/** The same scores as rankLabel, reusing the prepared query and label across a list. */
export function rankPreparedLabel(query: PreparedLabel, label: PreparedLabel): number {
	return query.folded === "" ? 1 : rank(query.folded, label.folded, query.words, label.words);
}

function rank(wanted: string, own: string, queryWords?: readonly string[], labelWords?: readonly string[]): number {
	// A query naming a path (it holds a `/`) matches only labels that are paths: a person or a thing is no step of one.
	if (wanted.includes("/") && !own.includes("/")) return 0;
	if (own === wanted) return 100;
	if (own.startsWith(wanted)) return 80;
	if (WORDY.test(wanted) && startsWords(queryWords ?? wordsOf(wanted), labelWords ?? wordsOf(own))) return 60;
	if (own.includes(wanted)) return 50;
	return inOrder(wanted, own);
}

/** A letter or a digit: a query with one has words. */
const WORDY = /[\p{L}\p{N}]/u;

function startsWords(query: readonly string[], label: readonly string[]): boolean {
	return query.every((word) => label.some((each) => each.startsWith(word)));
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
