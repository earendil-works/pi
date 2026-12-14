// The secrets plugin's part of a restore's carry-over (`RestoreCarryOvers`, stage `vault`): the vault key. A restored
// Pi's vault selection names the old Pi's key, which stays on the old machine: no secret could be read or stored. The
// new Pi's key lives outside its data directory and survives the restore, so the new Pi's selection is carried. A
// restored Pi whose own key is here (restored on the machine it ran on, or its key copied over first) keeps its own,
// and its secrets with it. One whose key is missing waits for the owner's choice (`VaultRestore`, asked on Home through
// `VaultRecovery`): the recovery key typed back, the restored vault is kept; "I don't have it", the carried vault is
// adopted. The records after it wait with it; the owner's browser sign-in, at the stage before, is back already, so the
// owner can answer. Once every carried record applied, the new Pi's key, now unused when the restored vault was kept, is
// removed (`finish`).

import {
	bool,
	type Context,
	checkValue,
	type FacetHost,
	invalid,
	method,
	obj,
	type P4Principal,
	PluginError,
	str,
	ThingId,
	until,
} from "@earendil-works/p4/v1";
import { RestoreCarryOvers } from "@earendil-works/p4/v1/server/backup";
import { EncryptedValueStore } from "./encrypted-value-store.ts";
import { fileVaultOf } from "./file-vault.ts";
import { secretsPlugin } from "./plugin.ts";
import { recoveryKeyBytes } from "./recovery-key.ts";
import { withVaultKey } from "./secret-encryption.ts";
import { secretError, type VaultBackendLookup, vaultBackendLookup } from "./vault-backends.ts";
import { RegisteredVault } from "./vault-selection.ts";

/**
 * The vault's carry-over and the owner's choice it waits for, in memory (a restart or a reload asks again): `asking`
 * while a carried vault record waits for it; `restoreKey` with the recovery key the owner typed (checked against the
 * restored vault's fingerprint, then written), or `withoutKey`. Both are refused while nothing asks, and while the other
 * is under way: the first one taken is the choice.
 */
export const VaultRestore = secretsPlugin.local("vault-restore", {
	version: 1,
	params: {},
	members: {
		asking: bool(),
		restoreKey: method(obj({ key: str({ max: 200 }) })),
		withoutKey: method(obj({})),
	},
});

/**
 * Where the owner's choice stands: nothing asks; the carry-over asks, for restored vault `vault`; a choice under way (a
 * typed key being checked and written); the choice made, for the carry-over to take.
 */
type ChoiceState =
	| { readonly kind: "idle" }
	| { readonly kind: "asking"; readonly vault: RegisteredVault }
	| { readonly kind: "choosing" }
	| { readonly kind: "chosen"; readonly choice: "kept" | "adopted" };

const IDLE: ChoiceState = { kind: "idle" };

/** Serves `VaultRestore` on `host`, untraced (a call carries the recovery key), which contributes the vault's carry-over. */
export function serveVaultRestore(host: FacetHost<P4Principal>): void {
	host.serve(
		VaultRestore,
		(_params, self) => {
			const values = self.get(EncryptedValueStore, {});
			const backends = vaultBackendLookup(self);
			const state = self.writable<ChoiceState>(IDLE);
			// Asks the owner about `vault`, then waits for the choice: the backup's carry-over waits with it. Each pass asks
			// anew: a choice an earlier pass took is spent, also when that pass failed after it.
			const ask = async (vault: RegisteredVault, context: Context): Promise<"kept" | "adopted"> => {
				if (state.value.kind !== "choosing") state.set({ kind: "asking", vault });
				try {
					const chosen = await until(state, (now) => now.kind === "chosen", context);
					// `until` answers a value its test passed: a choice.
					return (chosen as Extract<ChoiceState, { kind: "chosen" }>).choice;
				} finally {
					// A choice under way finishes on its own; any other state ends with the pass.
					if (state.value.kind !== "choosing") state.set(IDLE);
				}
			};
			// The asked-for vault, the choice now under way; refused unless the carry-over asks.
			const claim = (): RegisteredVault => {
				const now = state.value;
				if (now.kind !== "asking") throw secretError("not-asked");
				state.set({ kind: "choosing" });
				return now.vault;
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
						if (primaryVault === null || (await ask(primaryVault, ctx)) === "adopted") {
							await values.adopt(carried, ctx);
							return;
						}
						// Kept: the typed key was written. Gone again meanwhile, this throws, and the next pass asks again.
						await withVaultKey(backends.forKey(primaryVault.vault, ctx), primaryVault, ctx, () => {});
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
							const { primaryVault, activeMigration } = await values.vaultSelection({}, ctx);
							const used =
								primaryVault?.vault === vault ||
								(activeMigration !== null &&
									("source" in activeMigration ? activeMigration.source : activeMigration.target).vault ===
										vault);
							// The new Pi's built-in vault: no thing here records it (the restored store replaced its own).
							if (used || (await backends.forVault(vault, ctx)) !== undefined) return;
							await fileVaultOf(await backends.forKey(vault, ctx)).removeKey(vault, ctx);
						},
					},
				},
			]);
			return {
				asking: self.derive([state], ([now]) => now.kind === "asking"),
				restoreKey: async ({ key }, ctx) => {
					const vault = claim();
					try {
						const backend = fileVaultOf(await backends.forKey(vault.vault, ctx));
						const bytes = recoveryKeyBytes(key);
						if (bytes === undefined) throw secretError("recovery-key-wrong");
						try {
							await backend.restoreKey(vault.vault, vault.fingerprint, bytes, ctx);
						} finally {
							bytes.fill(0);
						}
					} catch (error) {
						// Nothing chosen: the carry-over asks again, for another try or the other choice.
						state.set({ kind: "asking", vault });
						throw error;
					}
					state.set({ kind: "chosen", choice: "kept" });
					return null;
				},
				withoutKey: async () => {
					claim();
					state.set({ kind: "chosen", choice: "adopted" });
					return null;
				},
			};
		},
		{ untraced: true },
	);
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
