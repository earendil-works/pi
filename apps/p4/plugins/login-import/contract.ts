// The login import's object (`LoginImport`): the logins found where the server runs, a row per distinct credential,
// and the picked ones held as the owner's finished sign-ins, so the page makes each login as after any sign-in. Rows
// never carry a secret: only where it was found and its last four characters. Data only: every facet imports it.

import { arr, lit, method, obj, oneOf, Server, type Static, str, union } from "@earendil-works/p4/v1";
import { AttemptId, ProviderTypeId } from "@earendil-works/p4/v1/providers";
import { loginImportPlugin } from "./plugin.ts";

// The plugin's message catalog, for translations (`translations-de`).
export { messages } from "./messages.ts";

/** Where a credential was found: the server's environment variable, or pi's `auth.json`. */
export const FoundSource = union([obj({ kind: lit("env"), variable: str() }), obj({ kind: lit("pi") })]);

/** Where a credential was found (see `FoundSource`). */
export type FoundSource = Static<typeof FoundSource>;

/** A login's kind of credential: an API key, or a subscription's OAuth tokens (from pi's `auth.json` only). */
export const LoginMethod = oneOf("api_key", "oauth");

/** A login's kind of credential (see `LoginMethod`). */
export type LoginMethod = Static<typeof LoginMethod>;

/**
 * One credential found: its provider, its kind, the last four characters of its secret (an API key, a refresh
 * token), and every place it was found, an environment variable before `auth.json`. Two different keys of one
 * provider are two rows.
 */
export const FoundRow = obj({
	row: str(),
	providerType: ProviderTypeId,
	method: LoginMethod,
	last4: str(),
	sources: arr(FoundSource),
});

/** One API key found (see `FoundRow`). */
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
 * The owner's login import. `find` reads the server's machine and answers rows without credentials, keeping the
 * credentials in this object's memory while the caller holds it (the card on screen). `hold` turns the picked rows
 * into the caller's finished sign-ins (one attempt each), the credentials then dropped; a pick of nothing `find` kept
 * answers a refusal.
 */
export const LoginImport = loginImportPlugin.remote("import", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	// An owner-only object's admission carries no data.
	admission: obj({}),
	methods: {
		find: method(obj({}), arr(FoundRow)),
		hold: method(obj({ rows: arr(str()) }), arr(Held)),
	},
});
