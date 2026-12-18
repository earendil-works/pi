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

	// The greedy alignment can scatter the query over an earlier, unrelated part of the text:
	// "opus" in "openrouter openrouter/anthropic/claude-opus" takes o, p, u from "openrouter", and
	// "opus55" in "anthropic anthropic/claude-opus-5-5" takes o, p from "anthropic" and u from "claude".
	// Also align from every occurrence of an anchor and keep the best score. The anchor is the query's
	// leading run of at least two letters or digits ("opus" for "opus55"), else the whole query.
	// Every contiguous occurrence of the query starts with the anchor, so it is among these alignments.
	const anchor = normalizedQuery.match(/^(?:[a-z]{2,}|[0-9]{2,})/)?.[0] ?? normalizedQuery;
	for (
		let start = textLower.indexOf(anchor, positions[0]! + 1);
		start !== -1;
		start = textLower.indexOf(anchor, start + 1)
	) {
		positions.length = 0;
		if (!alignFrom(normalizedQuery, textLower, start, positions)) break;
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
	const parts = queryLower.match(/^([a-z]+)([0-9]+)$/) ?? queryLower.match(/^([0-9]+)([a-z]+)$/);
	if (!parts) {
		return primaryMatch;
	}

	const swappedMatch = matchQuery(`${parts[2]}${parts[1]}`, textLower);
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
