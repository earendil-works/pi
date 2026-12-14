// The secrets plugin's part of a restore's carry-over (`RestoreCarryOvers`, applied first): the vault key. A restored
// Pi's vault selection names the old Pi's key, which stays on the old machine: no secret could be read or stored. The
// new Pi's key lives outside its data directory and survives the restore, so the new Pi's selection is carried, and
// the restored Pi adopts it when its own key isn't here; a restored Pi whose own key is here (restored on the machine
// it ran on, or its key copied over first) keeps its own, and its secrets with it.

import {
	type Context,
	checkValue,
	contribute,
	type FacetHost,
	invalid,
	type P4Principal,
	PluginError,
} from "@earendil-works/p4/v1";
import { RestoreCarryOvers } from "@earendil-works/p4/v1/server/backup";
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
			{
				name: secretsPlugin.id("vault"),
				stage: "vault",
				exported: async (ctx) => (await values.vaultSelection({}, ctx)).primaryVault,
				apply: async (record, ctx) => {
					// A record this plugin exported, read back from a file (a trust boundary).
					if (checkValue(RegisteredVault, record) !== undefined) {
						throw invalid("args", "secrets: the carried vault is not one this plugin exported");
					}
					const carried = record as RegisteredVault;
					const { primaryVault } = await values.vaultSelection({}, ctx);
					if (primaryVault !== null && (await readable(backends, primaryVault, ctx))) return;
					// Its key must be here: a selection naming a missing key would refuse every secret just the same.
					await withVaultKey(backends.forKey(carried.vault, ctx), carried, ctx, () => {});
					await values.adopt(carried, ctx);
				},
			},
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
