// The index and the result excerpts must agree on where a person's search terms start and end.

/** Each term is a literal phrase. A NUL would end SQLite's MATCH expression mid-quote. */
export function messageTerms(query: string): readonly string[] {
	return query.replaceAll("\0", " ").match(/\S+/g) ?? [];
}

/** Quote each phrase for FTS5 and require all of them. */
export function messageMatch(query: string): string | undefined {
	const terms = messageTerms(query);
	return terms.length === 0 ? undefined : terms.map((term) => `"${term.replaceAll('"', '""')}"`).join(" AND ");
}
