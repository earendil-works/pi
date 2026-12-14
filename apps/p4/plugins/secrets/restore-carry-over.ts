// The secrets plugin's part of a restore's carry-over (`RestoreCarryOvers`, stage `vault`): the vault key. A
// restored Pi's vault selection names the old Pi's key, which stays on the old machine unless the restore was given
// it: the recovery key the owner typed on the restore card, checked against the backup's primary vault and written
// beside the data directory before the restore was marked, with the decision staged beside the restored stores
// (`Secrets.stageRecoveryKey`, `STAGED_KEY_FILE`). The old key is decided then, once: after the restart nothing
// waits. The new Pi's key lives outside its data directory and survives the restore, so the new Pi's selection is
// carried (its record checked against `CarriedVault` by the backup). Given the key, the restored vault is kept with its secrets (what the later carry-overs store goes into
// it); a backup taken during a migration keeps its source vault's values only if that key is here too, else drops
// them. Given it but its key gone, the record fails and stays for the next pass, the old values kept. Not given it
// (a decision is this restore's only when it names the attempt the vault's record carries: each restore exports a
// fresh one), a key file of the restored vault left by a restore cut off after writing it goes first, then the
// carried vault is adopted and the old values dropped (their things ask to sign in again): a file's presence is no
// decision. A vault that keeps its own key (not the built-in file vault) is kept whenever it is readable. Once every
// carried record applied, the decision is removed and the new Pi's key, unused when the restored vault was kept, too
// (`finish`): nothing else needs it, as a new Pi uploads no backup before its restore (so none is sealed with its
// key), and the old key was checked at the restore.

import { rm } from "node:fs/promises";
import { join } from "node:path";
import {
	type Context,
	checkValue,
	type FacetHost,
	invalid,
	method,
	nul,
	obj,
	type P4Principal,
	PluginError,
	type Static,
	str,
	ThingId,
	union,
} from "@earendil-works/p4/v1";
import { ServerRuntime, uuidv7 } from "@earendil-works/p4/v1/server";
import { RestoreCarryOvers, restoreCarryOver } from "@earendil-works/p4/v1/server/backup";
import { FileVaultKind } from "./contract.ts";
import { EncryptedValueStore } from "./encrypted-value-store.ts";
import { fileVaultOf } from "./file-vault.ts";
import { secretsPlugin } from "./plugin.ts";
import { withVaultKey } from "./secret-encryption.ts";
import { STAGED_KEY_FILE, stagedKeyIn } from "./staged-recovery-key.ts";
import { type VaultBackendLookup, vaultBackendLookup } from "./vault-backends.ts";
import { type RegisteredVault, usesVault } from "./vault-selection.ts";

/**
 * The vault's carry-over, served so the restore's other half finds this restore's attempt: `attempt` answers the id the
 * last export gave its record (a fresh one each restore; `null` before any, also after a reload), which the restore's
 * decision on the old key carries (`Secrets.stageRecoveryKey`): after the restart a decision counts only for the record
 * of the same attempt, so a keyless retry of the same backup never takes a decision a cut-off attempt left.
 */
export const VaultCarryOver = secretsPlugin.local("vault-carry-over", {
	version: 1,
	params: {},
	members: { attempt: method(obj({}), union([str(), nul()])) },
});

/** The vault's carried record: the new Pi's primary vault and the restore attempt that exported it. */
const CarriedVault = obj({ vault: ThingId, fingerprint: str({ pattern: "^[a-f0-9]{64}$" }), attempt: str({ min: 1 }) });

/** The vault's carried record. */
type CarriedVault = Static<typeof CarriedVault>;

/** Serves `VaultCarryOver` on `host`, which contributes the vault's carry-over. */
export function serveVaultCarryOver(host: FacetHost<P4Principal>): void {
	host.serve(VaultCarryOver, (_params, self) => {
		const values = self.get(EncryptedValueStore, {});
		const backends = vaultBackendLookup(self);
		const runtime = self.registry(ServerRuntime);
		// The attempt the last export started: one restore at a time.
		let attempt: string | null = null;
		// Whether this restore attempt, `carried`'s, was given the key of restored vault `primary` (`STAGED_KEY_FILE`): a
		// key file, or a decision, another attempt left is no decision of this one.
		const given = async (primary: RegisteredVault, carried: CarriedVault): Promise<boolean> => {
			const decision = await stagedKeyIn(runtime.value.dataDir);
			return (
				decision?.vault === primary.vault &&
				decision.fingerprint === primary.fingerprint &&
				decision.attempt === carried.attempt
			);
		};
		self.contribute(RestoreCarryOvers, [
			restoreCarryOver(CarriedVault, {
				name: secretsPlugin.id("vault"),
				stage: "vault",
				exported: async (ctx) => {
					const { primaryVault } = await values.vaultSelection({}, ctx);
					if (primaryVault === null) return null;
					attempt = uuidv7();
					return { vault: primaryVault.vault, fingerprint: primaryVault.fingerprint, attempt };
				},
				apply: async (carried, ctx) => {
					const { primaryVault, activeMigration } = await values.vaultSelection({}, ctx);
					if (primaryVault !== null) {
						const backend = await backends.forKey(primaryVault.vault, ctx);
						const file = backend.kind === FileVaultKind.name;
						// A file vault is kept only for the key this attempt was given (also of the carried vault's own
						// lineage: checked before anything else); a vault keeping its own key whenever it is readable.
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
						// before its values, so a failed removal is tried again with the selection still naming it; never
						// the carried vault's own (a pass run again after adopting finds it).
						if (file && primaryVault.vault !== carried.vault) {
							await fileVaultOf(backend).removeKey(primaryVault.vault, ctx);
						}
					}
					// Its key must be here: a selection naming a missing key would refuse every secret just the same.
					await withVaultKey(backends.forKey(carried.vault, ctx), carried, ctx, () => {});
					// A migration source whose key is here stays beside the adopted vault, for `finish` to move.
					const source =
						activeMigration !== null &&
						"source" in activeMigration &&
						(await readable(backends, activeMigration.source, ctx))
							? activeMigration.source
							: null;
					await values.adopt({ primary: { vault: carried.vault, fingerprint: carried.fingerprint }, source }, ctx);
				},
				finish: {
					// The vault's id, no secret: what the cleanup needs once the new Pi's key may be gone.
					checkpoint: async (carried) => ({ vault: carried.vault }),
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
			}),
		]);
		return { attempt: async () => attempt };
	});
}

/** The vault's checkpoint: the carried vault's id. */
const Checkpoint = obj({ vault: ThingId });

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
