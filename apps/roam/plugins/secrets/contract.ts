// The secrets plugin's contract (`@earendil-works/pi-roam/v1/secrets`): the vault interface, Pi's built-in file-vault kind,
// and the owner's recovery key (`VaultRecovery`: shown in Settings, typed on a new Pi's restore card).

import { admin, editor, method, obj, Server, str } from "@earendil-works/pi-roam/v1";
import { secretsPlugin } from "./plugin.ts";

// The plugin's message catalog, for translations (`translations`).
export { messages } from "./messages.ts";
export { VaultSettingsKind } from "./vault-settings.ts";

/** Implemented by each vault kind; Secrets stores its encrypted values separately. */
export const Vault = secretsPlugin.interface("vault", {
	version: 1,
	ticks: {},
});

/** File-backed custodians; Pi seeds its built-in key vault. */
export const FileVaultKind = secretsPlugin.thing("file", {
	implements: Vault,
	version: 1,
	placeAtLeast: { people: editor, agents: admin },
	seed: { name: "Built-in key vault", input: {} },
	input: obj({}),
	ticks: {},
});

/**
 * The owner's recovery key, for the owner only (`admitOwner`): `recoveryKey()` answers the primary vault's key as text
 * (`recovery-key.ts`), read on the server at each call, never in state; refused with `no-recovery-key` for a vault that
 * keeps its own key (not the built-in file vault) or no vault. The owner types it on a new Pi's restore card, where the
 * restore checks it before the restart (`Secrets.stageRecoveryKey`).
 */
export const VaultRecovery = secretsPlugin.remote("recovery", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	// An owner-only object's admission carries no data.
	admission: obj({}),
	state: {},
	methods: {
		recoveryKey: method(obj({}), str()),
	},
});
