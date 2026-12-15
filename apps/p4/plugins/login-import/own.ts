// The login-import plugin's own names, which its facets share: not its public API (its contract files), so no other
// plugin imports them.

import { arr, lit, method, obj, oneOf, Server, type Static, str, union } from "@earendil-works/p4/v1";
import { AttemptId } from "@earendil-works/p4/v1/auth";
import { ProviderTypeId } from "@earendil-works/p4/v1/providers";
import { loginImportPlugin } from "./plugin.ts";

/**
 * Where a key was found: an environment variable of the login shell (its login follows it), one of the server's own
 * environment (`server`: inherited where Pi was started; a login shell started anew never has it, so its login is a
 * copy), or pi's `auth.json` (its login is a copy).
 */
export const FoundSource = union([
	obj({ kind: lit("shell"), variable: str({ min: 1 }) }),
	obj({ kind: lit("server"), variable: str({ min: 1 }) }),
	obj({ kind: lit("pi") }),
]);

/** Where a credential was found (see `FoundSource`). */
export type FoundSource = Static<typeof FoundSource>;

/**
 * One key found: its provider, its last four characters, and every place it was found, the login shell's variable
 * first, then the server's own, then `auth.json` (the first is what its login is: following the login shell's
 * variable, or a copy). Two different keys of one provider are two rows.
 */
export const FoundRow = obj({
	row: str(),
	providerType: ProviderTypeId,
	last4: str(),
	sources: arr(FoundSource),
});

/** One key found (see `FoundRow`). */
export type FoundRow = Static<typeof FoundRow>;

/**
 * What holding row `row` gave: the finished sign-in's attempt, or why not (`gone`: nothing found for it any more, the
 * last `find` used: find again).
 */
export const Held = union([
	obj({ kind: lit("held"), row: str(), attempt: AttemptId }),
	obj({ kind: lit("refused"), row: str(), reason: oneOf("gone") }),
]);

/** What holding a pick gave (see `Held`). */
export type Held = Static<typeof Held>;

/**
 * What a `find` answers: its id (`find`, which a `hold` names), and its rows.
 */
export const Found = obj({ find: str(), rows: arr(FoundRow) });

/** What a `find` answers (see `Found`). */
export type Found = Static<typeof Found>;

/**
 * The owner's login import. `find` reads the server's machine and answers rows without credentials, keeping the
 * credentials in this object's memory while the caller holds it (the card on screen), under the find's id: a later
 * find (another tab of the owner's) replaces them. `hold` turns the picked rows of find `find` into the caller's
 * finished sign-ins (one attempt each), the credentials then dropped; a pick of nothing that find kept, or of a find
 * replaced since, answers a refusal and leaves the latest find's as they are. A login made from a variable is
 * followed by the providers plugin from its commit on.
 */
export const LoginImport = loginImportPlugin.remote("import", {
	// Rows are keys only (no subscriptions, no `method`), the server's own variables a place of their own, a hold names
	// its find; no `made` (the providers plugin follows the logins' variables itself). A page on an older version
	// reloads.
	version: 3,
	params: {},
	hostAddress: () => Server(),
	// An owner-only object's admission carries no data.
	admission: obj({}),
	methods: {
		find: method(obj({}), Found),
		hold: method(obj({ find: str(), rows: arr(str()) }), arr(Held)),
	},
});
