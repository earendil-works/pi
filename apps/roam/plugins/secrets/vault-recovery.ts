// Serves the owner's recovery key (`VaultRecovery`, `contract.ts`): the built-in file vault's key shown as text, for the
// owner to keep and type on the restore card of a new Pi (`Secrets.stageRecoveryKey` checks it there).

import type { FacetHost, PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import { admitOwner } from "@earendil-works/pi-roam/v1/server";
import { VaultRecovery } from "./contract.ts";
import { EncryptedValueStore } from "./encrypted-value-store.ts";
import { fileVaultOf } from "./file-vault.ts";
import { recoveryKeyText } from "./recovery-key.ts";
import { withVaultKey } from "./secret-encryption.ts";
import { secretError, vaultBackendLookup } from "./vault-backends.ts";

/** Serves `VaultRecovery` on `host`, untraced: an answer is the key. */
export function serveVaultRecovery(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(
		VaultRecovery,
		(_params, _principal, _admitted, self) => {
			const values = self.get(EncryptedValueStore, {});
			const backends = vaultBackendLookup(self);
			return {
				recoveryKey: async (_args, ctx) => {
					const { primaryVault } = await values.vaultSelection({}, ctx);
					// No vault yet (a first start cut short): no key to show.
					if (primaryVault === null) throw secretError("no-recovery-key");
					// Awaited here: `withVaultKey` would sanitize a refusal of its backend's promise to `vault-failed`.
					const backend = fileVaultOf(await backends.forKey(primaryVault.vault, ctx));
					return withVaultKey(backend, primaryVault, ctx, recoveryKeyText);
				},
			};
		},
		{ admit: admitOwner, untraced: true },
	);
}
