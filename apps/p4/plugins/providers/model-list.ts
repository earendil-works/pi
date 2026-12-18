// The model picker's list: the models grouped by model provider, or ranked by how well each matches while searching.
// A group is headed by its provider's own name (its row's `name`: "Personal Radius" and "Radius" apart, though both
// are Radius). The picker and Change model… score each field separately, folded once per change of the rows.

import type { ModelInfo, ProviderId, ProviderRows } from "./contract.ts";
import { searchWords } from "./search.ts";

/**
 * A model the picker lists: its model provider (the thing), the provider's name as people know it (`providerLabel`, its
 * row's `name`), the model, its folded name and id, and `key`, the provider and the
 * model's id (its React key: two providers may offer one model id). One object for as long as the model's row (the
 * list keeps an unchanged model's) and its provider's name stay (`listedProviders`' `before`), so a memoized row
 * renders only for its own change.
 */
export type ListedModel = {
	readonly key: string;
	readonly provider: ProviderId;
	readonly providerLabel: string;
	readonly info: ModelInfo;
	readonly nameText: string;
	readonly idText: string;
};

/**
 * One model provider's models as the picker lists them, by name, headed by its name as people know it
 * (`providerLabel`), with its names' folded words (its own and its pi-ai provider's).
 */
export type ModelGroup = {
	readonly provider: ProviderId;
	readonly providerLabel: string;
	readonly accountText: string;
	readonly providerText: string;
	readonly models: readonly ListedModel[];
};

/**
 * The providers of `rows` (nearest last, as the hooks answer them) as the picker lists them, in the rows' order: each
 * model's and provider's words folded once per change of the rows, never per keystroke; a provider offering no model
 * left out. A model listed in `before` (the listing of the rows before) with the same provider name and the same row
 * (the provider's list keeps an unchanged model's row) keeps its object there.
 */
export function listedProviders(
	rows: readonly ProviderRows[],
	before: readonly ModelGroup[] = NO_GROUPS,
): readonly ModelGroup[] {
	const kept = new Map<string, ListedModel>();
	for (const group of before) for (const listed of group.models) kept.set(listed.key, listed);
	const groups: ModelGroup[] = [];
	for (const row of rows) {
		if (row.models.length === 0) continue;
		const { provider, name: providerLabel } = row;
		const models = row.models
			.slice()
			.sort(byName)
			.map((info): ListedModel => {
				// A provider id holds no line break: the key names one provider's one model.
				const key = `${provider}\n${info.model}`;
				const last = kept.get(key);
				if (last !== undefined && last.providerLabel === providerLabel && last.info === info) return last;
				return {
					key,
					provider,
					providerLabel,
					info,
					nameText: folded(info.name),
					idText: folded(info.model),
				};
			});
		const accountText = folded(providerLabel);
		const providerText = providerLabel === row.providerName ? accountText : folded(row.providerName);
		groups.push({ provider, providerLabel, accountText, providerText, models });
	}
	return groups;
}

/** No listing before: every model listed anew. */
const NO_GROUPS: readonly ModelGroup[] = [];

/** By name, the model's id breaking ties. */
export function byName(a: ModelInfo, b: ModelInfo): number {
	return a.name.localeCompare(b.name) || a.model.localeCompare(b.model);
}

/**
 * The groups before anything is typed, in the list's order: the provider in use first, then by when one of their models
 * was last chosen (the most recent first), then those never chosen here nearest first (`listed` comes nearest last).
 */
export function groupedModels(
	listed: readonly ModelGroup[],
	recent: ReadonlyMap<ProviderId, number>,
	current: ProviderId | undefined,
): readonly ModelGroup[] {
	const used = (group: ModelGroup): number =>
		group.provider === current ? Number.POSITIVE_INFINITY : (recent.get(group.provider) ?? Number.NEGATIVE_INFINITY);
	// Nearest first, then a stable sort by use keeps that order among the unused.
	return listed
		.slice()
		.reverse()
		.sort((a, b) => {
			const [x, y] = [used(a), used(b)];
			return x === y ? 0 : y > x ? 1 : -1;
		});
}

/** Fold accents as the server does and treat separators alike: "GPT-5.2" and "GPT 5-2" become "gpt 5 2". */
function folded(text: string): string {
	return searchWords(text).join(" ");
}

/**
 * The picker's ranked results, or undefined for the grouped list. Each term must match in one field: a match
 * starting in a provider and finishing in a model could find "opus" in "OpenRouter" and "Claude Sonnet".
 * Spaces and slashes separate terms, not dots: the two digits in "5.5" cannot both match the 5 in "4.5".
 */
export function rankedModels(groups: readonly ModelGroup[], query: string): readonly ListedModel[] | undefined {
	const words = query
		.split(/[\s/]+/)
		.map(folded)
		.filter(Boolean);
	if (words.length === 0) return undefined;
	const phrase = words.join(" ");
	const terms = words.map(searchTerm);
	const found: { model: ListedModel; rank: number; score: number }[] = [];
	for (const group of groups) {
		const provider = terms.map(({ word }) => {
			const account = scoreOf(word, group.accountText);
			return group.accountText === group.providerText
				? account
				: Math.min(account, scoreOf(word, group.providerText));
		});
		// A named provider competes with a proxy whose displayed model name starts with that provider.
		const named = words.includes(group.accountText) || words.includes(group.providerText);
		for (const model of group.models) {
			let score = 0;
			for (let i = 0; i < terms.length; i++) {
				const { word, swapped } = terms[i]!;
				let best = Math.min(provider[i]!, scoreOf(word, model.nameText), scoreOf(word, model.idText));
				if (best === Infinity && swapped !== undefined)
					best = 5 + Math.min(scoreOf(swapped, model.nameText), scoreOf(swapped, model.idText));
				score += best;
				if (score === Infinity) break;
			}
			if (score === Infinity) continue;
			const rank = model.nameText.startsWith(phrase) || named ? 0 : 1;
			found.push({ model, rank, score });
		}
	}
	// The stable sort keeps provider order, then model name, for ties.
	found.sort((a, b) => a.rank - b.rank || a.score - b.score);
	return found.map(({ model }) => model);
}

type SearchWord = { readonly text: string; readonly stem?: string };

/** The version may come first in the model id: "codex52" for "gpt-5.2-codex", or the reverse. */
function searchTerm(text: string): { word: SearchWord; swapped?: SearchWord } {
	const forward = /^([a-z]+)([0-9]+)$/.exec(text);
	const parts = forward ?? /^([0-9]+)([a-z]+)$/.exec(text);
	if (!parts) return { word: { text } };
	const swapped = parts[2]! + parts[1]!;
	return forward
		? { word: { text, stem: parts[1]! }, swapped: { text: swapped } }
		: { word: { text }, swapped: { text: swapped, stem: parts[2]! } };
}

/**
 * Adapted from packages/tui/src/fuzzy.ts (lower is better). Start at a literal match when possible: a namespace
 * early in an id can draw letters away from the actual model name. Prefer a word start to an embedded match.
 */
function scoreOf({ text: word, stem }: SearchWord, text: string): number {
	if (word.length > text.length) return Infinity;
	const literal = text.indexOf(word);
	if (literal === -1) {
		// For "opus46", try the whole "opus" as well as a greedy match starting at "op" in "Anthropic".
		const greedy = scoreFrom(word, text, 0);
		if (stem === undefined || greedy === Infinity) return greedy;
		const start = text.indexOf(stem);
		return start > 0 ? Math.min(greedy, scoreFrom(word, text, start)) : greedy;
	}
	let from = literal;
	if (literal > 0 && text[literal - 1] !== " ") {
		const boundary = text.indexOf(` ${word}`, literal);
		if (boundary !== -1) from = boundary + 1;
	}
	// A literal like "3b" should outrank the same characters scattered over "5.3:batch".
	return scoreFrom(word, text, from, text === word ? -100 : -20);
}

function scoreFrom(word: string, text: string, from: number, score = 0): number {
	let previous = -1;
	let consecutive = 0;
	for (const char of word) {
		const at = text.indexOf(char, from);
		if (at === -1) return Infinity;
		if (at === previous + 1) {
			consecutive++;
			score -= consecutive * 5;
		} else {
			consecutive = 0;
			if (previous >= 0) score += (at - previous - 1) * 2;
		}
		if (at === 0 || text[at - 1] === " ") score -= 10;
		score += at * 0.1;
		from = at + char.length;
		previous = from - 1;
	}
	return score;
}
