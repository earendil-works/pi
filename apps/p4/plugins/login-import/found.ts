// The logins found, deduplicated: every API key read on the machines (`sources.ts`) becomes a row per provider and
// distinct key, listing every place that key was found. Compared by value, in memory: nothing is hashed or stored. The
// most authoritative place comes first, among the rows and among a row's places: this device before another machine,
// then an environment variable before pi 1.0's `auth.json` on one machine, then the machines' order. The credentials
// stay beside the rows, by row, for `hold`.

import type { JsonValue, ProviderTypeId, ThingId } from "@earendil-works/p4/v1";
import type { FoundRow, FoundSource } from "./contract.ts";

/** An API key read on a machine: its provider, where it was, and the key. */
export type Candidate = { readonly providerType: ProviderTypeId; readonly source: FoundSource; readonly key: string };

/** The rows, and each row's credential by its id. */
export type Deduped = { readonly rows: readonly FoundRow[]; readonly credentials: ReadonlyMap<string, JsonValue> };

/** One distinct key, while rows are built. */
type Row = { readonly providerType: ProviderTypeId; readonly key: string; readonly sources: FoundSource[] };

/**
 * Deduplicates `candidates` into rows: one per provider and distinct key; sorted by authority, with
 * `thisDevice` first and `machines` giving the rest's order.
 */
export function dedupe(candidates: readonly Candidate[], thisDevice: ThingId, machines: readonly ThingId[]): Deduped {
	const rank = (source: FoundSource) =>
		(source.machine === thisDevice ? 0 : 1 + machines.indexOf(source.machine)) * 2 + (source.kind === "env" ? 0 : 1);
	const sorted = candidates.toSorted((a, b) => rank(a.source) - rank(b.source));
	const rows: Row[] = [];
	for (const candidate of sorted) {
		const same = rows.find((row) => row.providerType === candidate.providerType && row.key === candidate.key);
		if (same === undefined) {
			rows.push({ providerType: candidate.providerType, key: candidate.key, sources: [candidate.source] });
		} else {
			same.sources.push(candidate.source);
		}
	}
	const credentials = new Map<string, JsonValue>();
	const found = rows.map(({ providerType, key, sources }, r): FoundRow => {
		const row = String(r);
		// The credential as pi-ai stores an API key.
		credentials.set(row, { type: "api_key", key });
		return { row, providerType, last4: key.slice(-4), sources };
	});
	return { rows: found, credentials };
}
