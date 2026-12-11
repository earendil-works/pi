// The logins found, deduplicated: every API key read (`sources.ts`) becomes a row per provider and distinct key,
// listing every place it was found, each once (a variable the login shell and the server's own environment both
// hold is one place). Compared by value, in memory: nothing is hashed or stored. The place a login follows comes
// first, among the rows and among a row's places: an environment variable before pi's `auth.json`, so a key found in
// both is imported as following its variable. The credentials stay beside the rows, by row, for `hold`.

import type { JsonValue } from "@earendil-works/p4/v1";
import type { ProviderTypeId } from "@earendil-works/p4/v1/providers";
import type { FoundRow, FoundSource } from "./own.ts";

/** A key read: its provider, where it was, the key that tells it apart and the credential (pi-ai's API key). */
export type Candidate = {
	readonly providerType: ProviderTypeId;
	readonly source: FoundSource;
	readonly secret: string;
	readonly credential: JsonValue;
};

/** The rows, and each row's credential by its id. */
export type Deduped = { readonly rows: readonly FoundRow[]; readonly credentials: ReadonlyMap<string, JsonValue> };

/** One distinct key, while rows are built: the credential of the first place it was found. */
type Row = Omit<Candidate, "source"> & { readonly sources: FoundSource[] };

/** Deduplicates `candidates` into rows: one per provider and distinct key, an environment variable's first. */
export function dedupe(candidates: readonly Candidate[]): Deduped {
	const rank = (source: FoundSource) => (source.kind === "env" ? 0 : 1);
	const sorted = candidates.toSorted((a, b) => rank(a.source) - rank(b.source));
	const rows: Row[] = [];
	for (const { source, ...candidate } of sorted) {
		const same = rows.find((row) => row.providerType === candidate.providerType && row.secret === candidate.secret);
		if (same === undefined) rows.push({ ...candidate, sources: [source] });
		else if (!same.sources.some((place) => samePlace(place, source))) same.sources.push(source);
	}
	const credentials = new Map<string, JsonValue>();
	const found = rows.map(({ providerType, secret, credential, sources }, r): FoundRow => {
		const row = String(r);
		credentials.set(row, credential);
		return { row, providerType, last4: secret.slice(-4), sources };
	});
	return { rows: found, credentials };
}

/** Whether `a` and `b` are one place: pi's auth.json, or the same variable. */
function samePlace(a: FoundSource, b: FoundSource): boolean {
	return a.kind === "pi" ? b.kind === "pi" : b.kind === "env" && a.variable === b.variable;
}
