// The login import's object (`LoginImport`): the owner's API keys found on the Pi's machines, a row per distinct key,
// and the picked ones held as the owner's finished sign-ins, so the page makes each login as after any sign-in. Rows
// never carry a key: only where it was found and its last four characters. Data only: every facet imports it.

import {
	AttemptId,
	arr,
	lit,
	method,
	obj,
	oneOf,
	ProviderTypeId,
	Server,
	type Static,
	str,
	ThingId,
	union,
} from "@earendil-works/p4/v1";
import { loginImportPlugin } from "./plugin.ts";

/** Where a credential was found: a machine's environment variable, or pi 1.0's `auth.json` there. */
export const FoundSource = union([
	obj({ kind: lit("env"), machine: ThingId, variable: str() }),
	obj({ kind: lit("pi"), machine: ThingId }),
]);

/** Where a credential was found (see `FoundSource`). */
export type FoundSource = Static<typeof FoundSource>;

/**
 * One API key found: its provider, its last four characters, and every place it was found, the most authoritative
 * first (this device before another machine, an environment variable before `auth.json` on one machine). Two
 * different keys of one provider are two rows.
 */
export const FoundRow = obj({ row: str(), providerType: ProviderTypeId, last4: str(), sources: arr(FoundSource) });

/** One API key found (see `FoundRow`). */
export type FoundRow = Static<typeof FoundRow>;

/** What `find` found: the rows, and the machines asked that could not be read now. */
export const Found = obj({ rows: arr(FoundRow), unreachable: arr(ThingId) });

/** What `find` found. */
export type Found = Static<typeof Found>;

/**
 * What holding row `row` gave: the finished sign-in's attempt, or why not (`gone`: nothing found
 * for it any more, the last `find` used or expired: find again).
 */
export const Held = union([
	obj({ kind: lit("held"), row: str(), attempt: AttemptId }),
	obj({ kind: lit("refused"), row: str(), reason: oneOf("gone") }),
]);

/** What holding a pick gave (see `Held`). */
export type Held = Static<typeof Held>;

/**
 * The owner's login import. `find` reads the machines `machines` (the Pi's, as the page lists them; each checked
 * against the caller's machine rule) and answers rows without credentials, keeping the credentials in the server's
 * memory for this caller a while. `hold` turns the picked rows into the caller's finished sign-ins (one attempt
 * each), the credentials then dropped; a pick of nothing `find` kept answers a refusal.
 */
export const LoginImport = loginImportPlugin.remote("import", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	// An owner-only object's admission carries no data.
	admission: obj({}),
	methods: {
		find: method(obj({ machines: arr(ThingId) }), Found),
		hold: method(obj({ rows: arr(str()) }), arr(Held)),
	},
});
