// The secrets plugin's contract (`@earendil-works/p4/v1/secrets`): the vault interface, Pi's built-in file-vault kind,
// and the owner's recovery key (`VaultRecovery`: shown in Settings, asked for after a restore).

import { bool, method, obj, Server, str } from "@earendil-works/p4/v1";
import { secretsPlugin } from "./plugin.ts";

// The plugin's message catalog, for translations (`translations-de`).
export { messages } from "./messages.ts";

/** Implemented by each vault kind; Secrets stores its encrypted values separately. */
export const VaultV1 = secretsPlugin.interface("vault", {
	version: 1,
	ticks: {},
});

/** File-backed custodians; Pi seeds its built-in key vault. */
export const FileVaultKind = secretsPlugin.thing("file", {
	implements: VaultV1,
	version: 1,
	seed: { name: "Built-in key vault", input: {} },
	input: obj({}),
	ticks: {},
});

/**
 * The owner's recovery key, for the owner only (`admitOwner`): `recoveryKey()` answers the primary vault's key as text
 * (`recovery-key.ts`), read on the server at each call, never in state; refused with `no-recovery-key` for a vault that
 * keeps its own key (not the built-in file vault) or no vault. `asking`: a restored Pi whose vault key is not on this
 * machine waits for the owner's choice (`restore-carry-over.ts`): `restoreKey` with the typed key (checked against the
 * restored vault's fingerprint before anything is written; then the key is written and the restored vault kept), or
 * `withoutKey` (the new Pi's vault adopted, the old logins dropped). `asking` stays true while a typed key is checked.
 * A backup taken during a migration also asks for its source vault's key: `partly` once the primary's is back (then
 * `withoutKey` keeps the restored vault, the source's logins locked). Each is refused with `not-asked` while nothing
 * asks or the other choice is under way.
 */
export const VaultRecovery = secretsPlugin.remote("recovery", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	// An owner-only object's admission carries no data.
	admission: obj({}),
	state: { asking: bool(), partly: bool() },
	methods: {
		recoveryKey: method(obj({}), str()),
		restoreKey: method(obj({ key: str({ max: 200 }) })),
		withoutKey: method(obj({})),
	},
});
