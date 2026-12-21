// What the config files fix on seeded kinds, as a page reads it (target §4 "Device policy: a seeded kind's values and
// locks"): `FilePolicy`, for anyone signed in, names per seeded kind its seed, the lock (its layer, fields and state)
// and the unlocked fields a file sets (by layer), never a value or a reason; `useFilePolicy` reads one kind's row on
// the page. Owners read the values and states themselves in `PolicyValuesView` (`policy-values-report.ts`).

import { arr, KindName, nul, obj, oneOf, Server, type Static, str, ThingId, union } from "@earendil-works/pi-roam/v1";
// The config layers straight from their file: `/v1` re-exports this module, a value read at load needs its source.
import { ConfigLayer } from "../api/v1/shared/config-layer.ts";
import type { RegisteredKind } from "./contract.server.ts";
import { thingsPlugin } from "./plugin.ts";
import type { PolicyNow } from "./policy.ts";
import { PolicyValues } from "./policy-values-report.ts";

/** One seeded kind's row (see the file's head). */
export const FilePolicyRow = obj({
	kind: KindName,
	/** The seeded thing: the only one the row labels. */
	seed: ThingId,
	lock: union([
		nul(),
		obj({ by: ConfigLayer, fields: arr(str()), state: oneOf("applying", "inForce", "heldClosed") }),
	]),
	/** The unlocked fields a file sets, each with its layer. */
	defaults: arr(obj({ field: str(), by: ConfigLayer })),
});

/** One seeded kind's row (see the schema). */
export type FilePolicyRow = Static<typeof FilePolicyRow>;

/** The seeded kinds the config files set values or a lock on (see the file's head), for anyone signed in. */
export const FilePolicy = thingsPlugin.remote("file-policy", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	state: { kinds: arr(FilePolicyRow) },
});

/** The values and locks of the config files' `kinds` entries, live, for owners (`admitOwner`; `null` before installed). */
export const PolicyValuesView = thingsPlugin.remote("policy-values", {
	// 2: a lock's reason (held closed, released) as a message.
	version: 2,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: { values: union([nul(), PolicyValues]) },
});

/**
 * The rows of `now` over the kinds registered `kinds` and the seeded things `seeds` (by kind): each seeded kind with a
 * lock requested (applying or held closed) or in force, or a value set; its seed the lock's, else the made one (none
 * made yet: no row). Sorted by kind.
 */
export function filePolicyOf(
	now: PolicyNow | undefined,
	kinds: ReadonlyMap<KindName, { readonly value: RegisteredKind }>,
	seeds: Readonly<Record<string, ThingId>>,
): FilePolicyRow[] {
	if (now === undefined) return [];
	const rows: FilePolicyRow[] = [];
	for (const [name, { value }] of kinds) {
		if (value.policy.values === undefined) continue;
		const policy = now.compiled.of(value.policy);
		const gate = now.gates.get(name);
		const held = gate ?? now.locked.get(name);
		const lock =
			held === undefined
				? null
				: {
						by: held.by,
						fields: [...held.fields.keys()],
						state:
							gate === undefined
								? ("inForce" as const)
								: gate.kind === "applying"
									? ("applying" as const)
									: ("heldClosed" as const),
					};
		const locked = new Set(lock?.fields ?? []);
		const defaults = [...(policy?.values ?? [])]
			.filter(([field]) => !locked.has(field))
			.map(([field, { by }]) => ({ field, by }));
		const seed = held?.seed || seeds[name];
		if (seed === undefined || seed === "" || (lock === null && defaults.length === 0)) continue;
		rows.push({ kind: name, seed, lock, defaults });
	}
	return rows.sort((a, b) => (a.kind < b.kind ? -1 : a.kind > b.kind ? 1 : 0));
}
