// The secrets plugin's part of a restore's carry-over (`RestoreCarryOvers`, stage `vault`): the vault key. A
// restored Pi's vault selection names the old Pi's key, which stays on the old machine unless the restore was given
// it: the recovery key the owner typed on the restore card, checked against the backup's primary vault and written
// beside the data directory before the restore was marked, with the decision staged beside the restored stores
// (`Secrets.stageRecoveryKey`, `STAGED_KEY_FILE`). The old key is decided then, once: after the restart nothing
// waits. The new Pi's key lives outside its data directory and survives the restore, so the new Pi's selection is
// carried. Given the key, the restored vault is kept with its secrets (what the later carry-overs store goes into
// it); a backup taken during a migration keeps its source vault's values only if that key is here too, else drops
// them. Given it but its key gone, the record fails and stays for the next pass, the old values kept. Not given it
// (a decision is this restore's only when it names the vault the restore carries), a key file of the restored vault
// left by a restore cut off after writing it goes first, then the carried vault is adopted and the old values
// dropped (their things ask to sign in again): a file's presence is no decision. A vault that keeps its own key (not
// the built-in file vault) is kept whenever it is readable. Once every carried record applied, the decision is
// removed and the new Pi's key, unused when the restored vault was kept, too (`finish`): nothing else needs it, as a
// new Pi uploads no backup before its restore (so none is sealed with its key), and the old key was checked at the
// restore.

import { rm } from "node:fs/promises";
import { join } from "node:path";
import {
	type Context,
	checkValue,
	contribute,
	type FacetHost,
	invalid,
	obj,
	type P4Principal,
	PluginError,
	ThingId,
} from "@earendil-works/p4/v1";
import { ServerRuntime } from "@earendil-works/p4/v1/server";
import { RestoreCarryOvers } from "@earendil-works/p4/v1/server/backup";
import { FileVaultKind } from "./contract.ts";
import { EncryptedValueStore } from "./encrypted-value-store.ts";
import { fileVaultOf } from "./file-vault.ts";
import { secretsPlugin } from "./plugin.ts";
import { withVaultKey } from "./secret-encryption.ts";
import { STAGED_KEY_FILE, stagedKeyIn } from "./staged-recovery-key.ts";
import { type VaultBackendLookup, vaultBackendLookup } from "./vault-backends.ts";
import { RegisteredVault, usesVault } from "./vault-selection.ts";

/** Contributes the vault's carry-over on `host`. */
export function serveVaultCarryOver(host: FacetHost<P4Principal>): void {
	contribute(host, secretsPlugin.id("vault-carry-over"), (self) => {
		const values = self.get(EncryptedValueStore, {});
		const backends = vaultBackendLookup(self);
		const runtime = self.registry(ServerRuntime);
		// Whether this restore, carrying vault `carried`, was given the key of restored vault `primary`
		// (`STAGED_KEY_FILE`): a key file, or a decision, another restore left is no decision of this one.
		const given = async (primary: RegisteredVault, carried: RegisteredVault): Promise<boolean> => {
			const decision = await stagedKeyIn(runtime.value.dataDir);
			return (
				decision?.vault === primary.vault &&
				decision.fingerprint === primary.fingerprint &&
				decision.carried === carried.vault
			);
		};
		self.contribute(RestoreCarryOvers, [
			{
				name: secretsPlugin.id("vault"),
				stage: "vault",
				exported: async (ctx) => (await values.vaultSelection({}, ctx)).primaryVault,
				apply: async (record, ctx) => {
					const carried = carriedVault(record);
					const { primaryVault, activeMigration } = await values.vaultSelection({}, ctx);
					// The restored vault, not adopted yet (a pass run again after adopting finds the carried one).
					if (primaryVault !== null && primaryVault.vault !== carried.vault) {
						const backend = await backends.forKey(primaryVault.vault, ctx);
						const file = backend.kind === FileVaultKind.name;
						// A file vault is kept only for the key this restore was given; a vault keeping its own key whenever
						// it is readable.
						if (file ? await given(primaryVault, carried) : await readable(backends, primaryVault, ctx)) {
							// Given, its key must be here: missing or another, this throws, and the record stays for the next
							// pass with the old values, never dropping what a restore given the key keeps.
							await withVaultKey(backend, primaryVault, ctx, () => {});
							// A backup taken during a migration: its source's values stay only if that key is here too.
							if (
								activeMigration !== null &&
								"source" in activeMigration &&
								!(await readable(backends, activeMigration.source, ctx))
							) {
								await values.dropSource(activeMigration.source, ctx);
							}
							return;
						}
						// Not given: a key file of the restored vault left here (a restore cut off after writing it) goes,
						// before its values, so a failed removal is tried again with the selection still naming it.
						if (file) await fileVaultOf(backend).removeKey(primaryVault.vault, ctx);
					}
					// Its key must be here: a selection naming a missing key would refuse every secret just the same.
					await withVaultKey(backends.forKey(carried.vault, ctx), carried, ctx, () => {});
					await values.adopt(carried, ctx);
				},
				finish: {
					// The vault's id, no secret: what the cleanup needs once the new Pi's key may be gone.
					checkpoint: async (record) => ({ vault: carriedVault(record).vault }),
					run: async (checkpoint, ctx) => {
						// A checkpoint this carry-over made, read back from a file (a trust boundary).
						if (checkValue(Checkpoint, checkpoint) !== undefined) {
							throw invalid("args", "secrets: the vault's checkpoint is not one this plugin made");
						}
						const { vault } = checkpoint as { readonly vault: ThingId };
						// Every record applied: the restore's decision is spent.
						await rm(join(runtime.value.dataDir, STAGED_KEY_FILE), { force: true });
						const used = usesVault(await values.vaultSelection({}, ctx), vault);
						// The new Pi's built-in vault: no thing here records it (the restored store replaced its own).
						if (used || (await backends.forVault(vault, ctx)) !== undefined) return;
						await fileVaultOf(await backends.forKey(vault, ctx)).removeKey(vault, ctx);
					},
				},
			},
		]);
	});
}

/** The vault's checkpoint: the carried vault's id. */
const Checkpoint = obj({ vault: ThingId });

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
