// The secrets plugin's part of a restore's carry-over (`RestoreCarryOvers`, applied first): the vault key. A restored
// Pi's vault selection names the old Pi's key, which stays on the old machine: no secret could be read or stored. The
// new Pi's key lives outside its data directory and survives the restore, so the new Pi's selection is carried, and
// the restored Pi adopts it when its own key isn't here; a restored Pi whose own key is here (restored on the machine
// it ran on, or its key copied over first) keeps its own, and its secrets with it. A backup taken mid-migration (after
// the switch, before `finish`) whose source key is here keeps that source and its values beside the adopted vault, for
// `finish` to move; only values of vaults whose keys are not here are dropped.

import { type Context, contribute, type FacetHost, type P4Principal, PluginError } from "@earendil-works/p4/v1";
import { RestoreCarryOvers, restoreCarryOver } from "@earendil-works/p4/v1/server/backup";
import { EncryptedValueStore } from "./encrypted-value-store.ts";
import { secretsPlugin } from "./plugin.ts";
import { withVaultKey } from "./secret-encryption.ts";
import { type VaultBackendLookup, vaultBackendLookup } from "./vault-backends.ts";
import { RegisteredVault } from "./vault-selection.ts";

/** Contributes the vault's carry-over on `host`. */
export function contributeCarryOver(host: FacetHost<P4Principal>): void {
	contribute(host, secretsPlugin.id("carry-over"), (self) => {
		const values = self.get(EncryptedValueStore, {});
		const backends = vaultBackendLookup(self);
		self.contribute(RestoreCarryOvers, [
			restoreCarryOver(RegisteredVault, {
				name: secretsPlugin.id("vault"),
				stage: "vault",
				exported: async (ctx) => (await values.vaultSelection({}, ctx)).primaryVault,
				apply: async (carried, ctx) => {
					const { primaryVault, activeMigration } = await values.vaultSelection({}, ctx);
					if (primaryVault !== null && (await readable(backends, primaryVault, ctx))) return;
					// Its key must be here: a selection naming a missing key would refuse every secret just the same.
					await withVaultKey(backends.forKey(carried.vault, ctx), carried, ctx, () => {});
					const source =
						activeMigration !== null &&
						"source" in activeMigration &&
						(await readable(backends, activeMigration.source, ctx))
							? activeMigration.source
							: null;
					await values.adopt({ primary: carried, source }, ctx);
				},
			}),
		]);
	});
}

/** Whether vault `vault`'s key is here; a failure other than its absence passes on. */
async function readable(backends: VaultBackendLookup, vault: RegisteredVault, context: Context): Promise<boolean> {
	try {
		await withVaultKey(backends.forKey(vault.vault, context), vault, context, () => {});
		return true;
	} catch (error) {
		if (error instanceof PluginError && error.code === secretsPlugin.id("key-missing")) return false;
		throw error;
	}
}
