/**
 * Fuzzy matching utilities.
 * Matches if all query characters appear in order (not necessarily consecutive).
 * Lower score = better match.
 */

export interface FuzzyMatch {
	matches: boolean;
	score: number;
}

function scorePositions(textLower: string, positions: readonly number[]): number {
	let score = 0;
	let lastMatchIndex = -1;
	let consecutiveMatches = 0;

	for (const i of positions) {
		// Reward consecutive matches
		if (lastMatchIndex === i - 1) {
			consecutiveMatches++;
			score -= consecutiveMatches * 5;
		} else {
			consecutiveMatches = 0;
			// Penalize gaps
			if (lastMatchIndex >= 0) {
				score += (i - lastMatchIndex - 1) * 2;
			}
		}

		// Reward word boundary matches
		if (i === 0 || /[\s\-_./:]/.test(textLower[i - 1]!)) {
			score -= 10;
		}

		// Slight penalty for later matches
		score += i * 0.1;

		lastMatchIndex = i;
	}

	return score;
}

/**
 * Greedy alignment from `start`: each query character at its first occurrence after the previous one.
 * Fills `positions` and returns false when a character is missing.
 */
function alignFrom(normalizedQuery: string, textLower: string, start: number, positions: number[]): boolean {
	let next = start;
	for (const char of normalizedQuery) {
		const i = textLower.indexOf(char, next);
		if (i === -1) {
			return false;
		}
		positions.push(i);
		next = i + 1;
	}
	return true;
}

function matchQuery(normalizedQuery: string, textLower: string): FuzzyMatch {
	if (normalizedQuery.length === 0) {
		return { matches: true, score: 0 };
	}

	if (normalizedQuery.length > textLower.length) {
		return { matches: false, score: 0 };
	}

	const positions: number[] = [];
	if (!alignFrom(normalizedQuery, textLower, 0, positions)) {
		return { matches: false, score: 0 };
	}

	let score = scorePositions(textLower, positions);

	// The greedy alignment can also take the letters of a word followed by a version from unrelated words,
	// e.g. "opus55" in "anthropic anthropic/claude-opus-5-5" takes o, p from "anthropic" and u from "claude",
	// so it scores worse than "claude-sonnet-5-5". Also align from every occurrence of the query's leading
	// run of letters or digits ("opus").
	const lead = normalizedQuery.match(/^(?:[a-z]+|[0-9]+)/)?.[0];
	if (lead !== undefined && lead.length > 1 && lead.length < normalizedQuery.length) {
		const anchored: number[] = [];
		for (let start = textLower.indexOf(lead); start !== -1; start = textLower.indexOf(lead, start + 1)) {
			anchored.length = 0;
			if (!alignFrom(normalizedQuery, textLower, start, anchored)) break;
			score = Math.min(score, scorePositions(textLower, anchored));
		}
	}

	// The greedy alignment can scatter the query over an earlier, unrelated part of the text,
	// e.g. "opus" in "openrouter openrouter/anthropic/claude-opus" takes o, p, u from "openrouter".
	// Also score every contiguous occurrence and keep the best alignment.
	for (
		let start = textLower.indexOf(normalizedQuery);
		start !== -1;
		start = textLower.indexOf(normalizedQuery, start + 1)
	) {
		for (let k = 0; k < positions.length; k++) {
			positions[k] = start + k;
		}
		score = Math.min(score, scorePositions(textLower, positions));
	}

	if (normalizedQuery === textLower) {
		score -= 100;
	}

	return { matches: true, score };
}

export function fuzzyMatch(query: string, text: string): FuzzyMatch {
	const queryLower = query.toLowerCase();
	const textLower = text.toLowerCase();

	const primaryMatch = matchQuery(queryLower, textLower);

	// Also try the swapped query when the query matches: in a long text it nearly always matches
	// somewhere, e.g. "55opus" takes 5, 5 from "sonnet-5-5" and o, p, u, s from the words after it.
	const alphaNumericMatch = queryLower.match(/^(?<letters>[a-z]+)(?<digits>[0-9]+)$/);
	const numericAlphaMatch = queryLower.match(/^(?<digits>[0-9]+)(?<letters>[a-z]+)$/);
	const swappedQuery = alphaNumericMatch
		? `${alphaNumericMatch.groups?.digits ?? ""}${alphaNumericMatch.groups?.letters ?? ""}`
		: numericAlphaMatch
			? `${numericAlphaMatch.groups?.letters ?? ""}${numericAlphaMatch.groups?.digits ?? ""}`
			: "";

	if (!swappedQuery) {
		return primaryMatch;
	}

	const swappedMatch = matchQuery(swappedQuery, textLower);
	if (!swappedMatch.matches) {
		return primaryMatch;
	}

	const swappedScore = swappedMatch.score + 5;
	if (primaryMatch.matches && primaryMatch.score <= swappedScore) {
		return primaryMatch;
	}
	return { matches: true, score: swappedScore };
}

/**
 * Filter and sort items by fuzzy match quality (best matches first).
 * Supports whitespace- and slash-separated tokens: all tokens must match.
 * `getPenalty` adds to an item's match score (lower is better), which demotes the item
 * among similar matches without hiding it.
 */
export function fuzzyFilter<T>(
	items: T[],
	query: string,
	getText: (item: T) => string,
	getPenalty?: (item: T) => number,
): T[] {
	if (!query.trim()) {
		return items;
	}

	const tokens = query
		.trim()
		.split(/[\s/]+/)
		.filter((t) => t.length > 0);

	if (tokens.length === 0) {
		return items;
	}

	const results: { item: T; totalScore: number }[] = [];

	for (const item of items) {
		const text = getText(item);
		let totalScore = 0;
		let allMatch = true;

		for (const token of tokens) {
			const match = fuzzyMatch(token, text);
			if (match.matches) {
				totalScore += match.score;
			} else {
				allMatch = false;
				break;
			}
		}

		if (allMatch) {
			if (getPenalty) totalScore += getPenalty(item);
			results.push({ item, totalScore });
		}
	}

	results.sort((a, b) => a.totalScore - b.totalScore);
	return results.map((r) => r.item);
}
