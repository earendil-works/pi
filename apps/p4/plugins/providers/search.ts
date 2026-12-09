// Searching models (`SessionModels.list` on the server, the model picker and the Settings part on the page), as pi's
// terminal model selector searches: the query split at spaces and `/` into tokens, each token's characters found in
// order in the model's search text (its name, its id and its provider's name, folded as names are), not necessarily
// together, so "opus55" finds "Claude Opus 5.5" and "son4" finds "claude-sonnet-4". A token of letters then digits
// (or digits then letters) not found as typed is tried swapped ("5opus" finds "Opus 5"). Each match has a score, lower is better:
// characters together and at the start of a word score better, gaps and later places worse. Plain functions: every
// host imports them; the model picker ranks by the score (`model-list.ts`).

import type { ModelInfo, ProviderRows } from "./contract.ts";

/** `rows` filtered by `query` (see the file's head); a provider with no model left is left out. No query: all. */
export function filtered(rows: readonly ProviderRows[], query: string | undefined): ProviderRows[] {
	const tokens = searchTokens(query ?? "");
	if (tokens.length === 0) return [...rows];
	const result: ProviderRows[] = [];
	for (const row of rows) {
		const models = matchingModels(row.models, row.providerName, tokens);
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
	const tokens = searchTokens(query);
	return tokens.length === 0 ? models : matchingModels(models, providerName, tokens);
}

/** The models of one provider that `tokens` match, in their order. */
function matchingModels(models: readonly ModelInfo[], providerName: string, tokens: readonly string[]): ModelInfo[] {
	return models.filter((model) => matchScore(tokens, searchText(model, providerName)) !== undefined);
}

/**
 * A model's search text, folded: its name first, so a query matching the name ranks above one matching only the id or
 * the provider, then its id, then its provider's name.
 */
export function searchText(model: ModelInfo, providerName: string): string {
	return fold([model.name, model.model, providerName].join(" "));
}

/** The tokens of `query`, folded: its runs between spaces and `/`. */
export function searchTokens(query: string): string[] {
	return fold(query)
		.split(/[\s/]+/)
		.filter((token) => token.length > 0);
}

/**
 * Folded as the things layer folds names (`things/fold.ts`: decomposed, marks dropped, lowercased, so "elan" finds
 * "Élan" and "fine" finds "ﬁne").
 */
function fold(text: string): string {
	return text.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();
}

/** The score of `text` for `tokens` (both folded), lower is better; `undefined` when a token does not match. */
export function matchScore(tokens: readonly string[], text: string): number | undefined {
	let total = 0;
	for (const token of tokens) {
		const score = tokenScore(token, text);
		if (score === undefined) return undefined;
		total += score;
	}
	return total;
}

/** A token's score in `text`, or with its letters and digits swapped, a little worse; `undefined`: no match. */
function tokenScore(token: string, text: string): number | undefined {
	const score = inOrderScore(token, text);
	if (score !== undefined) return score;
	const parts = /^(\p{L}+)(\p{N}+)$/u.exec(token) ?? /^(\p{N}+)(\p{L}+)$/u.exec(token);
	if (parts === null) return undefined;
	const swapped = inOrderScore(`${parts[2]}${parts[1]}`, text);
	return swapped === undefined ? undefined : swapped + 5;
}

/** The best score of `token`'s characters found in order in `text`, or `undefined` when they are not all there. */
function inOrderScore(token: string, text: string): number | undefined {
	if (token.length > text.length) return undefined;
	// Each character at its first place after the one before.
	const positions: number[] = [];
	let last = -1;
	for (let i = 0; i < token.length; i++) {
		const at = text.indexOf(token[i]!, last + 1);
		if (at === -1) return undefined;
		positions.push(at);
		last = at;
	}
	let score = placesScore(text, positions);
	// The first places can scatter the token over an earlier, unrelated part ("opus" over "openrouter … opus"): every
	// place the token stands whole is scored too, the best kept.
	for (let start = text.indexOf(token); start !== -1; start = text.indexOf(token, start + 1)) {
		for (let k = 0; k < positions.length; k++) positions[k] = start + k;
		score = Math.min(score, placesScore(text, positions));
	}
	return token === text ? score - 100 : score;
}

/** The score of the characters found at `positions` in `text`: together and at a word's start better, gaps worse. */
function placesScore(text: string, positions: readonly number[]): number {
	let score = 0;
	let last = -1;
	let together = 0;
	for (const at of positions) {
		if (last === at - 1) {
			together++;
			score -= together * 5;
		} else {
			together = 0;
			if (last >= 0) score += (at - last - 1) * 2;
		}
		if (at === 0 || /[\s\-_./:]/.test(text[at - 1]!)) score -= 10;
		score += at * 0.1;
		last = at;
	}
	return score;
}
