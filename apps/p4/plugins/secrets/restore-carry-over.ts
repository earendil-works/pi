// The secrets plugin's part of a restore's carry-over (`RestoreCarryOvers`, applied first): the vault key. A restored
// Pi's vault selection names the old Pi's key, which stays on the old machine: no secret could be read or stored. The
// new Pi's key lives outside its data directory and survives the restore, so the new Pi's selection is carried. A
// restored Pi whose own key is here (restored on the machine it ran on, or its key copied over first) keeps its own,
// and its secrets with it. One whose key is missing waits for the owner's choice (`VaultRestore`, asked on Home through
// `VaultRecovery`): the recovery key pasted, the restored vault is kept; "I don't have it", the carried vault is
// adopted. The records after it wait with it. Once every carried record applied, the new Pi's key, now unused when the
// restored vault was kept, is removed (`finish`).

import {
	bool,
	type Context,
	checkValue,
	type FacetHost,
	invalid,
	method,
	obj,
	oneOf,
	type P4Principal,
	PluginError,
	type Static,
	until,
} from "@earendil-works/p4/v1";
import { ServerRuntime } from "@earendil-works/p4/v1/server";
import { RestoreCarryOvers } from "@earendil-works/p4/v1/server/backup";
import { EncryptedValueStore } from "./encrypted-value-store.ts";
import { removeFileVaultKey } from "./file-vault.ts";
import { secretsPlugin } from "./plugin.ts";
import { withVaultKey } from "./secret-encryption.ts";
import { secretError, type VaultBackendLookup, vaultBackendLookup } from "./vault-backends.ts";
import { RegisteredVault } from "./vault-selection.ts";

/** The owner's choice for a restored vault whose key is missing: its key pasted back, or the carried vault adopted. */
const RestoreChoice = oneOf("kept", "adopted");

/** The owner's choice for a restored vault whose key is missing. */
type RestoreChoice = Static<typeof RestoreChoice>;

/**
 * The vault's carry-over and the owner's choice it waits for, in memory (a restart asks again): `asking` while a
 * carried vault record waits for it, `choose` once the owner chose (`VaultRecovery`, which checks and writes a pasted
 * key first); refused while nothing asks.
 */
export const VaultRestore = secretsPlugin.local("vault-restore", {
	version: 1,
	params: {},
	members: {
		asking: bool(),
		choose: method(obj({ choice: RestoreChoice })),
	},
});

/** Serves `VaultRestore` on `host`, which contributes the vault's carry-over. */
export function serveVaultRestore(host: FacetHost<P4Principal>): void {
	host.serve(VaultRestore, (_params, self) => {
		const values = self.get(EncryptedValueStore, {});
		const backends = vaultBackendLookup(self);
		const runtime = self.registry(ServerRuntime);
		const waiting = self.writable(false);
		const chosen = self.writable<RestoreChoice | null>(null);
		// Asks the owner, then waits for the choice: the backup's carry-over waits with it, and goes on once it is made.
		const ask = async (context: Context): Promise<RestoreChoice> => {
			waiting.set(true);
			// `until`'s test narrows nothing: the value it resolves with passed it, so it is a choice.
			return (await until(chosen, (choice) => choice !== null, context)) as RestoreChoice;
		};
		self.contribute(RestoreCarryOvers, [
			{
				name: secretsPlugin.id("vault"),
				stage: "vault",
				exported: async (ctx) => (await values.vaultSelection({}, ctx)).primaryVault,
				apply: async (record, ctx) => {
					const carried = carriedVault(record);
					const { primaryVault } = await values.vaultSelection({}, ctx);
					if (primaryVault !== null && (await readable(backends, primaryVault, ctx))) return;
					// Its key must be here: a selection naming a missing key would refuse every secret just the same.
					await withVaultKey(backends.forKey(carried.vault, ctx), carried, ctx, () => {});
					if (primaryVault === null || (await ask(ctx)) === "adopted") {
						await values.adopt(carried, ctx);
						return;
					}
					// Kept: the pasted key was written; a key gone again meanwhile asks again at the next pass.
					await withVaultKey(backends.forKey(primaryVault.vault, ctx), primaryVault, ctx, () => {});
				},
				finish: async (record, ctx) => {
					const carried = carriedVault(record);
					const { primaryVault, activeMigration } = await values.vaultSelection({}, ctx);
					const used =
						primaryVault?.vault === carried.vault ||
						(activeMigration !== null &&
							("source" in activeMigration ? activeMigration.source : activeMigration.target).vault ===
								carried.vault);
					// The new Pi's built-in vault: no thing here records it (the restored store replaced its own).
					if (used || (await backends.forVault(carried.vault, ctx)) !== undefined) return;
					await removeFileVaultKey(runtime.value.dataDir, carried.vault);
				},
			},
		]);
		return {
			asking: self.derive([waiting, chosen], ([asks, choice]) => asks && choice === null),
			choose: async ({ choice }) => {
				if (!waiting.value || chosen.value !== null) throw secretError("not-asked");
				chosen.set(choice);
				return null;
			},
		};
	});
}

/** The carried vault in `record`, a record this plugin exported read back from a file (a trust boundary). */
function carriedVault(record: unknown): RegisteredVault {
	if (checkValue(RegisteredVault, record) !== undefined) {
		throw invalid("args", "secrets: the carried vault is not one this plugin exported");
	}
	return record as RegisteredVault;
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
