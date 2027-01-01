// Searching models by name: each CJK word of the query inside a word, each other word a prefix of a word, of the
// provider's names, the model's name or id. The server and Settings filter by this rule. The model picker shares their
// folding, not their ranking (`model-list.ts`).

import { wordsOf } from "@earendil-works/pi-roam/v1";
import type { ModelInfo, ProviderRows } from "./contract.ts";

/**
 * `rows` filtered by `query` (see the file's head); a provider with no model left is left out. No query: all. Chat
 * models' rows and image or classifier models' alike.
 */
export function filtered<
	M extends { readonly name: string; readonly model: string },
	R extends Pick<ProviderRows, "name" | "providerName"> & { readonly models: readonly M[] },
>(rows: readonly R[], query: string | undefined): R[] {
	const words = searchWords(query ?? "");
	if (words.length === 0) return [...rows];
	const result: R[] = [];
	for (const row of rows) {
		const provider = providerWords(row);
		const models = row.models.filter((model) =>
			matches(words, provider, searchWords(model.name), searchWords(model.model)),
		);
		if (models.length > 0) result.push({ ...row, models });
	}
	return result;
}

/** The words of a provider's names, its own and its pi-ai provider's (each once), as `searchWords` folds them. */
function providerWords(row: Pick<ProviderRows, "name" | "providerName">): string[] {
	if (row.name === row.providerName) return searchWords(row.name);
	return [...new Set([...searchWords(row.name), ...searchWords(row.providerName)])];
}

/**
 * One provider's `models` (its provider named `providerName`) as a search takes them: each model's words folded once,
 * then `filter(query)` per query.
 */
export function modelSearch(
	models: readonly ModelInfo[],
	providerName: string,
): { readonly filter: (query: string) => readonly ModelInfo[] } {
	const provider = searchWords(providerName);
	const folded = models.map((info) => ({ info, name: searchWords(info.name), id: searchWords(info.model) }));
	return {
		filter: (query) => {
			const typed = searchWords(query);
			if (typed.length === 0) return models;
			return folded.filter(({ name, id }) => matches(typed, provider, name, id)).map(({ info }) => info);
		},
	};
}

/**
 * Whether every one of `typed` matches a word of the provider's name (`provider`), the model's name (`name`) or its
 * id (`id`), each given as `searchWords` folds it: CJK runs anywhere inside a word, other words at a word start.
 */
function matches(
	typed: readonly string[],
	provider: readonly string[],
	name: readonly string[],
	id: readonly string[],
): boolean {
	return typed.every((word) => matchesOne(word, provider) || matchesOne(word, name) || matchesOne(word, id));
}

// Both widths of the Japanese long vowel mark belong to the Common script, but work like kana here.
const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\u30fc\uff70]/u;

/** Whether `word` matches one of `words`: CJK runs anywhere inside a word, other words at a word start. */
function matchesOne(word: string, words: readonly string[]): boolean {
	return CJK.test(word) ? words.some((each) => each.includes(word)) : words.some((each) => each.startsWith(word));
}

/** The words of `text`, folded and split as the things layer does (`things/fold.ts`). */
export function searchWords(text: string): string[] {
	return wordsOf(text);
}
