// The logins found, deduplicated: every credential read (`sources.ts`) becomes a row per provider, kind of credential
// and distinct secret, listing every place it was found. Compared by value, in memory: nothing is hashed or stored. The
// more authoritative place comes first, among the rows and among a row's places: an environment variable before pi's
// `auth.json`. The credentials stay beside the rows, by row, for `hold`.

import type { JsonValue } from "@earendil-works/p4/v1";
import type { ProviderTypeId } from "@earendil-works/p4/v1/providers";
import type { FoundRow, FoundSource, LoginMethod } from "./contract.ts";

/**
 * A credential read: its provider, its kind, where it was, the secret that tells it apart (an API key, a
 * subscription's refresh token) and the credential as pi-ai stores it.
 */
export type Candidate = {
	readonly providerType: ProviderTypeId;
	readonly method: LoginMethod;
	readonly source: FoundSource;
	readonly secret: string;
	readonly credential: JsonValue;
};

/** The rows, and each row's credential by its id. */
export type Deduped = { readonly rows: readonly FoundRow[]; readonly credentials: ReadonlyMap<string, JsonValue> };

/** One distinct credential, while rows are built. */
type Row = Omit<Candidate, "source"> & { readonly sources: FoundSource[] };

/**
 * Deduplicates `candidates` into rows: one per provider, kind and distinct secret, an environment variable's first.
 */
export function dedupe(candidates: readonly Candidate[]): Deduped {
	const rank = (source: FoundSource) => (source.kind === "env" ? 0 : 1);
	const sorted = candidates.toSorted((a, b) => rank(a.source) - rank(b.source));
	const rows: Row[] = [];
	for (const { source, ...candidate } of sorted) {
		const same = rows.find(
			(row) =>
				row.providerType === candidate.providerType &&
				row.method === candidate.method &&
				row.secret === candidate.secret,
		);
		if (same === undefined) rows.push({ ...candidate, sources: [source] });
		else same.sources.push(source);
	}
	const credentials = new Map<string, JsonValue>();
	const found = rows.map(({ providerType, method, secret, credential, sources }, r): FoundRow => {
		const row = String(r);
		credentials.set(row, credential);
		return { row, providerType, method, last4: secret.slice(-4), sources };
	});
	return { rows: found, credentials };
}
