// The logins found, deduplicated: every credential read on the machines (`sources.ts`) becomes a row per provider and
// kind of credential, one option per distinct credential, each listing every place it was found. Compared by value, in
// memory: nothing is hashed or stored. The most authoritative place comes first, in a row's options and in an option's
// sources: this device before another machine, then an environment variable before pi 1.0's `auth.json` on one machine,
// then the machines' order. The credentials stay beside the rows, by row and option, for `hold`.

import type { JsonValue, ThingId } from "@earendil-works/p4/v1";
import type { FoundRow, FoundSource } from "./contract.ts";

/** A credential read on a machine: its provider, its kind, where it was, and the credential itself. */
export type Candidate = {
	readonly providerType: string;
	readonly method: "api_key" | "oauth";
	readonly source: FoundSource;
	/** What two candidates compare by: an API key, or a subscription's refresh token. */
	readonly secret: string;
	/** The credential as pi-ai stores it (`{ type: "api_key", key }`, or OAuth's tokens). */
	readonly credential: JsonValue;
};

/** The rows, and each option's credential: by row id, then option id. */
export type Deduped = {
	readonly rows: readonly FoundRow[];
	readonly credentials: ReadonlyMap<string, ReadonlyMap<string, JsonValue>>;
};

/** One distinct credential of a row, while rows are built. */
type Option = { readonly secret: string; readonly credential: JsonValue; readonly sources: FoundSource[] };

/** One row, while rows are built: its provider and kind, its options in order. */
type Row = { readonly providerType: string; readonly method: "api_key" | "oauth"; readonly options: Option[] };

/**
 * Deduplicates `candidates` into rows: grouped by provider and kind, then by credential; sorted by authority, with
 * `thisDevice` first and `machines` giving the rest's order.
 */
export function dedupe(candidates: readonly Candidate[], thisDevice: ThingId, machines: readonly ThingId[]): Deduped {
	const rank = (source: FoundSource) =>
		(source.machine === thisDevice ? 0 : 1 + machines.indexOf(source.machine)) * 2 + (source.kind === "env" ? 0 : 1);
	const sorted = candidates.toSorted((a, b) => rank(a.source) - rank(b.source));
	const rows: Row[] = [];
	for (const candidate of sorted) {
		let row = rows.find((r) => r.providerType === candidate.providerType && r.method === candidate.method);
		if (row === undefined) {
			row = { providerType: candidate.providerType, method: candidate.method, options: [] };
			rows.push(row);
		}
		const same = row.options.find((option) => option.secret === candidate.secret);
		if (same === undefined) {
			row.options.push({ secret: candidate.secret, credential: candidate.credential, sources: [candidate.source] });
		} else {
			same.sources.push(candidate.source);
		}
	}
	const credentials = new Map<string, ReadonlyMap<string, JsonValue>>();
	const found = rows.map(({ providerType, method, options }, r): FoundRow => {
		const row = String(r);
		credentials.set(row, new Map(options.map((option, o) => [String(o), option.credential])));
		return {
			row,
			providerType,
			method,
			options: options.map(({ secret, sources }, o) => ({ option: String(o), last4: secret.slice(-4), sources })),
		};
	});
	return { rows: found, credentials };
}
