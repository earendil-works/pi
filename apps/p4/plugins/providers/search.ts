// Searching models by name: each word of the query a prefix of a word of the provider's names, the model's name or id.
// Plain functions: every host imports them (the server, the model picker, the Settings part); the model picker ranks on
// top of the same rule (`model-list.ts`).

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
export function providerWords(row: Pick<ProviderRows, "name" | "providerName">): string[] {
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
 * Whether every one of `typed` prefixes a word of the provider's name (`provider`), the model's name (`name`) or its
 * id (`id`), each given as `searchWords` folds it.
 */
export function matches(
	typed: readonly string[],
	provider: readonly string[],
	name: readonly string[],
	id: readonly string[],
): boolean {
	return typed.every((word) => startsOne(word, provider) || startsOne(word, name) || startsOne(word, id));
}

/** Whether `word` prefixes one of `words`. */
export function startsOne(word: string, words: readonly string[]): boolean {
	return words.some((each) => each.startsWith(word));
}

/**
 * The words of `text`, folded as the things layer folds names (`things/fold.ts`: decomposed, marks dropped,
 * lowercased, so "elan" finds "Élan" and "fine" finds "ﬁne"): runs of letters and digits.
 */
export function searchWords(text: string): string[] {
	return (
		text
			.normalize("NFKD")
			.replace(/\p{M}/gu, "")
			.toLowerCase()
			.match(/[\p{L}\p{N}]+/gu) ?? []
	);
}
