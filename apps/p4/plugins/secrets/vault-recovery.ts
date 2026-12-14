// Serves the owner's recovery key (`VaultRecovery`, `contract.ts`): the built-in file vault's key shown as text, and a
// restored Pi's ask for it, which the vault's carry-over takes (`VaultRestore`): the typed key, or the owner going on
// without it.

import type { FacetHost, P4Principal } from "@earendil-works/p4/v1";
import { admitOwner } from "@earendil-works/p4/v1/server";
import { VaultRecovery } from "./contract.ts";
import { EncryptedValueStore } from "./encrypted-value-store.ts";
import { fileVaultOf } from "./file-vault.ts";
import { recoveryKeyText } from "./recovery-key.ts";
import { VaultRestore } from "./restore-carry-over.ts";
import { withVaultKey } from "./secret-encryption.ts";
import { secretError, vaultBackendLookup } from "./vault-backends.ts";

/** Serves `VaultRecovery` on `host`, untraced: an answer is the key. */
export function serveVaultRecovery(host: FacetHost<P4Principal>): void {
	host.serve(
		VaultRecovery,
		(_params, _principal, _admitted, self) => {
			const values = self.get(EncryptedValueStore, {});
			const restore = self.get(VaultRestore, {});
			const backends = vaultBackendLookup(self);
			return {
				asking: restore.asking,
				partly: restore.partly,
				recoveryKey: async (_args, ctx) => {
					const { primaryVault } = await values.vaultSelection({}, ctx);
					// No vault yet (a first start cut short): no key to show.
					if (primaryVault === null) throw secretError("no-recovery-key");
					// Awaited here: `withVaultKey` would sanitize a refusal of its backend's promise to `vault-failed`.
					const backend = fileVaultOf(await backends.forKey(primaryVault.vault, ctx));
					return withVaultKey(backend, primaryVault, ctx, recoveryKeyText);
				},
				restoreKey: (args, ctx) => restore.restoreKey(args, ctx),
				withoutKey: (args, ctx) => restore.withoutKey(args, ctx),
			};
		},
		{ admit: admitOwner, untraced: true },
	);
}
