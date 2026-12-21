// The vault's restore carry-over. It carries the new Pi's file vault, whose key survives the store replacement.
// A restored file vault stays only when this restore was given its key (`Secrets.stageRecoveryKey`); an external
// vault stays when its key is readable. Otherwise the new Pi's vault takes over, dropping values whose keys are
// absent. A Keychain lookup on macOS cannot prove absence, so the carry-over waits without dropping those values.
// After all carry-overs apply, cleanup removes the staged decision and the new Pi's key if no longer used.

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
	type PiRoamPrincipal,
	PluginError,
	type Static,
	str,
	ThingId,
	union,
} from "@earendil-works/pi-roam/v1";
import { ServerRuntime, Things, uuidv7 } from "@earendil-works/pi-roam/v1/server";
import { RestoreCarryOvers, restoreCarryOver } from "@earendil-works/pi-roam/v1/server/backup";
import { FileVaultKind } from "./contract.ts";
import { EncryptedValueStore } from "./encrypted-value-store.ts";
import { fileVaultOf } from "./file-vault.ts";
import { MacKeychainKind } from "./keychain-kind.ts";
import { messages } from "./messages.ts";
import { secretsPlugin } from "./plugin.ts";
import { withVaultKey } from "./secret-encryption.ts";
import { STAGED_KEY_FILE, stagedKeyIn } from "./staged-recovery-key.ts";
import { type VaultBackend, vaultBackendLookup } from "./vault-backends.ts";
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
export function serveVaultCarryOver(host: FacetHost<PiRoamPrincipal>, hasKeychain: boolean): void {
	host.serve(VaultCarryOver, (_params, self) => {
		const values = self.get(EncryptedValueStore, {});
		const things = self.get(Things, {});
		const backends = vaultBackendLookup(self);
		const runtime = self.registry(ServerRuntime);
		const restoredBackend = async (vault: ThingId, ctx: Context) => {
			const kind = await things.kindOf({ thing: vault }, ctx);
			// On a server without Keychain, these keys are unavailable, not temporarily locked.
			if (kind === MacKeychainKind.name && !hasKeychain) return undefined;
			return backends.byKind(kind ?? FileVaultKind.name);
		};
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
					const { primaryVault, activeMigration } = await values.vaultSelection({}, ctx);
					if (primaryVault === null) return null;
					// The carried vault loses its Thing when the stores are replaced; only file keys can be
					// located by vault id alone. An unfinished migration can still switch the sealing key.
					if (
						activeMigration !== null ||
						(await backends.forKey(primaryVault.vault, ctx)).kind !== FileVaultKind.name
					) {
						throw new PluginError(
							secretsPlugin.id("restore-needs-file-vault"),
							"Finish any vault change and switch this Pi to File vault before restoring a backup.",
							{ message: messages.message("restoreNeedsFileVault") },
						);
					}
					attempt = uuidv7();
					return { vault: primaryVault.vault, fingerprint: primaryVault.fingerprint, attempt };
				},
				apply: async (carried, ctx) => {
					const { primaryVault, activeMigration } = await values.vaultSelection({}, ctx);
					if (primaryVault !== null) {
						const backend = await restoredBackend(primaryVault.vault, ctx);
						const file = backend?.kind === FileVaultKind.name;
						// A file vault is kept only for the key this attempt was given (also of the carried vault's own
						// lineage: checked before anything else); a vault keeping its own key whenever it is readable.
						if (file ? await given(primaryVault, carried) : await readable(backend, primaryVault, ctx)) {
							// Given, the file key must be here; otherwise the record waits without dropping its values.
							if (file) await withVaultKey(backend, primaryVault, ctx, () => {});
							// A backup taken during a migration: its source's values stay only if that key is here too.
							if (
								activeMigration !== null &&
								"source" in activeMigration &&
								!(await readable(
									await restoredBackend(activeMigration.source.vault, ctx),
									activeMigration.source,
									ctx,
								))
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
						(await readable(
							await restoredBackend(activeMigration.source.vault, ctx),
							activeMigration.source,
							ctx,
						))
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

/** Whether the key is here. Only a definitive absence permits dropping any ciphertext. */
async function readable(backend: VaultBackend | undefined, vault: RegisteredVault, context: Context): Promise<boolean> {
	if (backend === undefined) return false;
	try {
		await withVaultKey(backend, vault, context, () => {});
		return true;
	} catch (error) {
		// `security` can report not found when its search failed. Keep the restore pending rather than lose values.
		if (
			backend.kind !== MacKeychainKind.name &&
			error instanceof PluginError &&
			error.code === secretsPlugin.id("key-missing")
		)
			return false;
		throw error;
	}
}
