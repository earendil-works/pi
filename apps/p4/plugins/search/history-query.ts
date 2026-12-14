// Turns history keywords into FTS5 phrases, without exposing SQLite's query language.

/** A MATCH expression with every term required, or undefined when there are no terms. */
export function historyMatch(query: string): string | undefined {
	const terms: string[] = [];
	for (const [, quoted, bare] of query.matchAll(/"([^"]*)"|(\S+)/g)) {
		const term = quoted ?? bare ?? "";
		const prefix = quoted === undefined && term.endsWith("*");
		// Words cannot contain MATCH syntax. Joining inside quotes keeps punctuated terms as adjacent tokens.
		const words = (prefix ? term.slice(0, -1) : term).match(/[\p{L}\p{N}\p{M}_]+/gu);
		if (words !== null) terms.push(`"${words.join(" ")}"${prefix ? "*" : ""}`);
	}
	return terms.length === 0 ? undefined : terms.join(" AND ");
}
