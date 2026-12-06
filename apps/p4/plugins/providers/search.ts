// Searching models by name (`SessionModels.list` on the server, the model picker and the Settings part on the page):
// each word of the query a prefix of a word of the provider's name, the model's name or its id, folded as names are.
// Plain functions: every host imports them; the model picker ranks by the same words (`model-list.ts`).

import type { ModelInfo, ProviderRows } from "./contract.ts";

/** `rows` filtered by `query` (see the file's head); a provider with no model left is left out. No query: all. */
export function filtered(rows: readonly ProviderRows[], query: string | undefined): ProviderRows[] {
	const words = searchWords(query ?? "");
	if (words.length === 0) return [...rows];
	const result: ProviderRows[] = [];
	for (const row of rows) {
		const provider = searchWords(row.providerName);
		const models = row.models.filter((model) => matches(words, provider, model));
		if (models.length > 0) result.push({ ...row, models });
	}
	return result;
}

/** One provider's `models` filtered by `query`, its provider named `providerName`. */
export function filteredModels(
	models: readonly ModelInfo[],
	providerName: string,
	query: string,
): readonly ModelInfo[] {
	const words = searchWords(query);
	if (words.length === 0) return models;
	const provider = searchWords(providerName);
	return models.filter((model) => matches(words, provider, model));
}

/** Whether every one of `words` prefixes a word of the provider's (`provider`) or of the model's name or id. */
function matches(words: readonly string[], provider: readonly string[], model: ModelInfo): boolean {
	const own = [...provider, ...searchWords(model.name), ...searchWords(model.model)];
	return words.every((word) => own.some((candidate) => candidate.startsWith(word)));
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
