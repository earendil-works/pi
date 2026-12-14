// The logins found, deduplicated: every API key read (`sources.ts`) becomes a row per provider and distinct key,
// listing every place it was found, each once. Compared by value, in memory: nothing is hashed or stored. The place a
// login follows comes first, among the rows and among a row's places: the login shell's variable, then the server's
// own (a copy), then pi's `auth.json` (a copy), so a key found in the login shell is imported as following its variable
// wherever else it was too. The same key in the server's own environment is another place of that row; another key
// there is a row of its own, a copy. The credentials stay beside the rows, by row, for `hold`.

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

/** The order of places, among rows and in a row: the login shell's variable, the server's own, pi's `auth.json`. */
const RANK = { shell: 0, server: 1, pi: 2 } as const;

/** Deduplicates `candidates` into rows: one per provider and distinct key, the login shell's variable first. */
export function dedupe(candidates: readonly Candidate[]): Deduped {
	const rank = (source: FoundSource) => RANK[source.kind];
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

/** Whether `a` and `b` are one place: pi's auth.json, or the same variable of the same environment. */
function samePlace(a: FoundSource, b: FoundSource): boolean {
	switch (a.kind) {
		case "pi":
			return b.kind === "pi";
		case "shell":
		case "server":
			return b.kind === a.kind && b.variable === a.variable;
	}
}
