// How a source ranks a label against a query (target §18): one scale for every source, the server's searches included.
// Exact 100, a prefix 80, every query word starting a label word 60, or some of them in pieces starting label words one
// after another 55 ("ns" for "New Session", "gpt5" for "GPT-5", "opus47" for "Claude Opus 4.7"), a substring 50, the
// query's characters in order 1 to 40, else 0. Characters in order score by where they land: at a word's start and
// side by side high, scattered low, so "sonet" finds "Claude Sonnet" well above letters strewn over a long id. Case and accents are folded first; a query holding a `/` (a path) matches only labels holding one.
// Pure, on every host: a server's search ranks with it. A list searched at every keystroke folds its labels once
// (`foldedLabel`) and hands them to `rankLabel` as it would their text; the query is short and folded at each call.

import type { JsonValue } from "@earendil-works/p4/v1";
import type { SourceItem } from "./contract.web.ts";

/**
 * A label folded once (`foldedLabel`), for a list searched at every keystroke: `rankLabel` takes it as it takes the
 * label's text, without folding it again. Opaque: what it holds is the matcher's own.
 */
export type FoldedLabel = { readonly [OPAQUE]: "pi.mentions.folded-label" };

/** The brand that keeps `FoldedLabel` opaque: no value carries it. */
declare const OPAQUE: unique symbol;

/** A label as `rankLabel` takes it: its text, or folded once. */
type Label = string | FoldedLabel;

/** A label as the matcher reads it: folded (`fold`), its words (runs of letters and digits), its characters. */
type Folded = {
	readonly text: string;
	readonly words: readonly string[];
	readonly chars: readonly string[];
};

/**
 * A query as the matcher reads it: folded and trimmed, its words, the characters of each of its whitespace-separated
 * parts (what characters in order match), and whether it names a path (it holds a `/`).
 */
type Query = {
	readonly text: string;
	readonly words: readonly string[];
	readonly parts: readonly (readonly string[])[];
	readonly path: boolean;
};

/**
 * How well `query` matches `label`, or the best of several labels (a model's name and its id), from 0 (no match: leave
 * it out) to 100 (the same); an empty query: 1. Its words may also match in `context`, labels that say what the item
 * belongs to (a model's provider: "anth opus"): a context matches a word of the query, or the whole query as a prefix
 * (80), never the item itself.
 */
export function rankLabel(
	query: string,
	label: string | FoldedLabel | readonly (string | FoldedLabel)[],
	context: readonly (string | FoldedLabel)[] = NONE,
): number {
	const own = isList(label) ? label.map(read) : [read(label)];
	return ranked(readQuery(query), own, context.length === 0 ? NO_LABELS : context.map(read));
}

/** Whether `rankLabel` was given several labels. */
function isList(label: Label | readonly Label[]): label is readonly Label[] {
	return Array.isArray(label);
}

/** No labels. */
const NONE: readonly Label[] = [];
const NO_LABELS: readonly Folded[] = [];

/** `text` folded once, for a list searched at every keystroke. */
export function foldedLabel(text: string): FoldedLabel {
	const folded = fold(text);
	const label: Folded = { text: folded, words: folded.match(WORD) ?? [], chars: Array.from(folded) };
	// Opaque to every caller: only `read` looks inside.
	return label as unknown as FoldedLabel;
}

/** What `label` holds as the matcher reads it: folded now when given as text. */
function read(label: Label): Folded {
	// Made by `foldedLabel` alone: a `Folded` under its opaque type.
	return typeof label === "string" ? (foldedLabel(label) as unknown as Folded) : (label as unknown as Folded);
}

/** `rankLabel` over the query and labels as the matcher reads them. */
function ranked(query: Query, labels: readonly Folded[], context: readonly Folded[]): number {
	if (query.text === "") return 1;
	// A query naming a path matches only labels that are paths: a person or a thing is no step of one.
	if (query.path && !labels.some((label) => label.text.includes("/"))) return 0;
	let whole = 0;
	for (const { text } of labels) {
		if (text === query.text) return 100;
		if (text.startsWith(query.text)) whole = 80;
		else if (whole === 0 && text.includes(query.text)) whole = 50;
	}
	// A context named whole ("anthropic", "openai") lists what it holds as a prefix of the item's own label would.
	if (whole === 80 || context.some(({ text }) => text.startsWith(query.text))) return 80;
	if (query.words.length > 0) {
		const each = query.words.map((word) => startsWords(word, labels, context));
		if (each.every((how) => how === "word")) return 60;
		if (each.every((how) => how !== "none")) return 55;
	}
	if (whole === 50) return 50;
	return inOrder(query.parts, labels, context);
}

/** `text` as the matcher reads a query. */
function readQuery(text: string): Query {
	const folded = fold(text.trim());
	const parts = folded === "" ? [] : folded.split(/\s+/u).map((part) => Array.from(part));
	return { text: folded, words: folded.match(WORD) ?? [], parts, path: folded.includes("/") };
}

/** A word: a run of letters and digits (the things layer's words, `things/fold.ts`). */
const WORD = /[\p{L}\p{N}]+/gu;

/**
 * `text` folded as the things layer folds names (decomposed, marks dropped, lower case: "elan" finds "Élan", "fine"
 * finds "ﬁne"); ASCII only lowered, as decomposing changes none of it.
 */
function fold(text: string): string {
	if (ASCII.test(text)) return text.toLowerCase();
	return text.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();
}

/** Text of ASCII alone. */
const ASCII = /^\p{ASCII}*$/u;

/**
 * How `word` starts words of one of the labels: as a prefix of one (`word`), in pieces starting words one after another
 * (`pieces`, `inPieces`), or not (`none`).
 */
function startsWords(word: string, labels: readonly Folded[], context: readonly Folded[]): "word" | "pieces" | "none" {
	const prefixes = (label: Folded) => label.words.some((each) => each.startsWith(word));
	if (labels.some(prefixes) || context.some(prefixes)) return "word";
	const pieces = (label: Folded) => inPieces(word, label.words);
	return labels.some(pieces) || context.some(pieces) ? "pieces" : "none";
}

/**
 * Whether `word` is made of pieces each starting one of `words`, one word after another: "opus47" over "claude opus 4
 * 7" as "opus", "4", "7". One pass over the words, carrying how far into `word` each way of cutting it has come, so a
 * word that cuts many ways ("aaaa" over "aa aa aa") costs its length per word, never the ways.
 */
function inPieces(word: string, words: readonly string[]): boolean {
	let reached = new Set<number>();
	for (const own of words) {
		// A cut may start at any word.
		reached.add(0);
		const next = new Set<number>();
		for (const from of reached) {
			let same = 0;
			while (from + same < word.length && same < own.length && word[from + same] === own[same]) same++;
			if (from + same === word.length) return true;
			for (let piece = 1; piece <= same; piece++) next.add(from + piece);
		}
		reached = next;
	}
	return false;
}

/**
 * 1 to 40 when each part of the query has its characters in order in one of the labels (`context` too), by how well
 * they land there (`placed`, the parts' mean), else 0.
 */
function inOrder(parts: readonly (readonly string[])[], labels: readonly Folded[], context: readonly Folded[]): number {
	if (parts.length === 0) return 0;
	let sum = 0;
	for (const part of parts) {
		let best = 0;
		for (const label of labels) best = Math.max(best, placed(part, label.chars));
		for (const label of context) best = Math.max(best, placed(part, label.chars));
		if (best === 0) return 0;
		sum += best;
	}
	return Math.max(1, Math.round((IN_ORDER_MAX * sum) / parts.length));
}

/** The best score of characters in order: below a substring's 50, so letters strewn never bury a word. */
const IN_ORDER_MAX = 40;

/** What a character matched scores: one, more at a word's start and right after the one before. */
const CHAR = 1;
const AT_START = 2;
const SIDE_BY_SIDE = 2;

/** What each character skipped between two matched ones costs. */
const GAP = 0.25;

/**
 * How well `part`'s characters land in `chars` in order, the best of every way they can (not the first found: "opus"
 * in "openrouter claude opus" lands on "opus", not on "o", "p", "u" of "openrouter"): its score over a part matched
 * whole at a word's start, above 0 when they are in order at all, else 0. Linear in `chars` per character of `part`.
 */
function placed(part: readonly string[], chars: readonly string[]): number {
	const n = chars.length;
	if (part.length > n) return 0;
	let before = new Float64Array(n).fill(Number.NEGATIVE_INFINITY);
	let now = new Float64Array(n);
	for (let i = 0; i < n; i++) if (chars[i] === part[0]) before[i] = charScore(chars, i);
	for (let j = 1; j < part.length; j++) {
		// The best of the earlier matches two or more back, each with its gap's cost to `i` added (`- GAP * i` below).
		let farthest = Number.NEGATIVE_INFINITY;
		for (let i = 0; i < n; i++) {
			if (i >= 2) farthest = Math.max(farthest, before[i - 2]! + GAP * (i - 2));
			if (chars[i] !== part[j]) {
				now[i] = Number.NEGATIVE_INFINITY;
				continue;
			}
			const next = i >= 1 ? before[i - 1]! + SIDE_BY_SIDE : Number.NEGATIVE_INFINITY;
			const apart = farthest - GAP * (i - 1);
			now[i] = Math.max(next, apart) + charScore(chars, i);
		}
		[before, now] = [now, before];
	}
	let best = Number.NEGATIVE_INFINITY;
	for (let i = 0; i < n; i++) best = Math.max(best, before[i]!);
	if (best === Number.NEGATIVE_INFINITY) return 0;
	// The whole part side by side from a word's start: every character, a start, every one after next to the one before.
	const whole = part.length * CHAR + AT_START + (part.length - 1) * SIDE_BY_SIDE;
	// Matched at all keeps a sliver above nothing, however scattered.
	return Math.min(1, Math.max(MATCHED_MIN, best / whole));
}

/** The least a part whose characters are in order at all scores (of 1). */
const MATCHED_MIN = 0.01;

/** What the character at `at` scores: one, and more at a word's start (after a non-word character or a digit edge). */
function charScore(chars: readonly string[], at: number): number {
	return CHAR + (startsWord(chars, at) ? AT_START : 0);
}

/** Whether `chars[at]` starts a word: the first, after a character no word holds, or where letters and digits meet. */
function startsWord(chars: readonly string[], at: number): boolean {
	if (at === 0) return true;
	const previous = chars[at - 1]!;
	if (!WORD_CHAR.test(previous)) return true;
	return DIGIT.test(previous) !== DIGIT.test(chars[at]!);
}

/** A character of a word, and a digit. */
const WORD_CHAR = /^[\p{L}\p{N}]$/u;
const DIGIT = /^\p{N}$/u;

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
