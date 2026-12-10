export interface ModelSearchItem {
	id: string;
	provider: string;
	name?: string;
	label?: string;
}

export function getModelSearchText(item: ModelSearchItem): string {
	const { id, provider } = item;
	return `${id} ${provider} ${provider}/${id} ${provider} ${id}${searchSuffix(item)}`;
}

function searchSuffix(item: ModelSearchItem): string {
	const name = item.name ? ` ${item.name}` : "";
	const label = item.label ? ` ${item.label}` : "";
	return `${name}${label}`;
}

// Half a word-boundary match per rank step: a lower rank wins among near-equal matches, while a
// better match still wins. "3b" must find Llama-3.2-3B (rank 1) before the preset gemma-3-12b,
// which matches only through "3-12b" and scores about 8 worse.
const RANK_SEARCH_PENALTY = 5;

/** Fuzzy-search score penalty for a model's `rank`, to pass as `fuzzyFilter`'s `getPenalty`. */
export function getModelSearchPenalty(model: { rank?: number }): number {
	return (model.rank ?? 0) * RANK_SEARCH_PENALTY;
}

const splitModelLabel = (value: string): string[] =>
	value
		.toLowerCase()
		.split(/[^\p{L}\p{N}]+/u)
		.filter(Boolean);

/**
 * Returns the model name when it has words the ID does not, e.g. a renamed override like
 * "MiniMax M3 [rasmus@openrouter, parasail]" for "minimax/minimax-m3". Names that only
 * restate the ID with different casing, separators, or a dropped namespace/version suffix
 * ("Claude Sonnet 4.5 (EU)" for "eu.anthropic.claude-sonnet-4-5-20250929-v1:0") return undefined.
 */
export function getDistinctModelName(item: { id: string; name?: string }): string | undefined {
	const name = item.name?.trim();
	if (!name) return undefined;
	const idWords = splitModelLabel(item.id);
	const idTokens = new Set(idWords);
	const compactId = idWords.join("");
	// Single-character words must match a whole ID token: "4" is not covered by "mistral-small-2603".
	const isCovered = (word: string) => idTokens.has(word) || (word.length > 1 && compactId.includes(word));
	return splitModelLabel(name).every(isCovered) ? undefined : name;
}

/**
 * The /model selector search should rank exact provider-prefixed queries before proxy-provider IDs
 * like openrouter/openai/gpt-5, so keep the bare model ID out of the leading position.
 */
export function getModelSelectorSearchText(item: ModelSearchItem): string {
	const { id, provider } = item;
	return `${provider} ${provider}/${id} ${provider} ${id}${searchSuffix(item)}`;
}
