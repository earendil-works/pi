// The secrets plugin's part of a restore's carry-over (`RestoreCarryOvers`, stage `vault`): the vault key. A restored
// Pi's vault selection names the old Pi's key, which stays on the old machine: no secret could be read or stored. The
// new Pi's key lives outside its data directory and survives the restore, so the new Pi's selection is carried. A
// restored Pi whose own key is here (restored on the machine it ran on, or its key copied over first) keeps its own,
// and its secrets with it. One whose key is missing waits for the owner's choice (`VaultRestore`, asked on Home through
// `VaultRecovery`): the recovery key typed back, the restored vault is kept; "I don't have it", the carried vault is
// adopted. A backup taken during a migration also needs its source vault's key: asked for too, and without it the
// restored vault is kept with the source's values locked. The records after it wait with it; the owner's browser
// sign-in, at the stage before, is back already, so the owner can answer. Once every carried record applied, the new
// Pi's key, now unused when the restored vault was kept, is removed (`finish`).

import { createHash } from "node:crypto";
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
 * while a carried vault record waits for it, also while a typed key is checked (the form stays); `partly` once the
 * restored primary vault's key is back but a migration's source vault's is still missing. `restoreKey` with a recovery
 * key the owner typed (checked against the fingerprint of each vault whose key is missing, then written; the ask stays
 * while another is missing), or `withoutKey` (the carried vault adopted, or, `partly`, the restored one kept with the
 * source's values locked). Both are refused while nothing asks, and while the other is under way: the first one taken
 * is the choice.
 */
export const VaultRestore = secretsPlugin.local("vault-restore", {
	version: 1,
	params: {},
	members: {
		asking: bool(),
		partly: bool(),
		restoreKey: method(obj({ key: str({ max: 200 }) })),
		withoutKey: method(obj({})),
	},
});

/** What the carry-over asks for: the restored primary vault, and the vaults (it, a migration's source) whose key is missing. */
type Asked = { readonly primary: RegisteredVault; readonly missing: readonly RegisteredVault[] };

/**
 * Where the owner's choice stands: nothing asks; the carry-over asks; a choice under way (a typed key being checked and
 * written), what was asked kept to ask again if it fails; the choice made, for the carry-over to take.
 */
type ChoiceState =
	| { readonly kind: "idle" }
	| ({ readonly kind: "asking" } & Asked)
	| ({ readonly kind: "choosing" } & Asked)
	| { readonly kind: "chosen"; readonly choice: "kept" | "adopted" };

const IDLE: ChoiceState = { kind: "idle" };

/** Whether `asked`'s primary vault's key is back (only a migration's source is missing). */
function primaryHere({ primary, missing }: Asked): boolean {
	return !missing.some((vault) => vault.vault === primary.vault);
}

/** Serves `VaultRestore` on `host`, untraced (a call carries the recovery key), which contributes the vault's carry-over. */
export function serveVaultRestore(host: FacetHost<P4Principal>): void {
	host.serve(
		VaultRestore,
		(_params, self) => {
			const values = self.get(EncryptedValueStore, {});
			const backends = vaultBackendLookup(self);
			const state = self.writable<ChoiceState>(IDLE);
			// Asks the owner for `asked`, then waits for the choice: the backup's carry-over waits with it. Each pass asks
			// anew: a choice an earlier pass took is spent, also when that pass failed after it.
			const ask = async (asked: Asked, context: Context): Promise<"kept" | "adopted"> => {
				if (state.value.kind !== "choosing") state.set({ kind: "asking", ...asked });
				try {
					const now = await until(state, (each) => each.kind === "chosen", context);
					if (now.kind !== "chosen") throw new Error("secrets: the restore's ask ended without a choice");
					return now.choice;
				} finally {
					// A choice under way finishes on its own; any other state ends with the pass.
					if (state.value.kind !== "choosing") state.set(IDLE);
				}
			};
			// What the carry-over asks for, the choice now under way; refused unless it asks.
			const claim = (): Asked => {
				const now = state.value;
				if (now.kind !== "asking") throw secretError("not-asked");
				const asked = { primary: now.primary, missing: now.missing };
				state.set({ kind: "choosing", ...asked });
				return asked;
			};
			self.contribute(RestoreCarryOvers, [
				{
					name: secretsPlugin.id("vault"),
					stage: "vault",
					exported: async (ctx) => (await values.vaultSelection({}, ctx)).primaryVault,
					apply: async (record, ctx) => {
						const carried = carriedVault(record);
						const { primaryVault, activeMigration } = await values.vaultSelection({}, ctx);
						const missing: RegisteredVault[] = [];
						// A backup taken during a migration holds values in its source vault too.
						const source =
							activeMigration !== null && "source" in activeMigration ? activeMigration.source : null;
						for (const vault of [primaryVault, source]) {
							if (vault !== null && !(await readable(backends, vault, ctx))) missing.push(vault);
						}
						if (primaryVault !== null && missing.length === 0) return;
						// Its key must be here: a selection naming a missing key would refuse every secret just the same.
						await withVaultKey(backends.forKey(carried.vault, ctx), carried, ctx, () => {});
						if (primaryVault === null || (await ask({ primary: primaryVault, missing }, ctx)) === "adopted") {
							await values.adopt(carried, ctx);
							return;
						}
						// Kept: its key was typed back, or was here. Gone again meanwhile, this throws, and the next pass asks
						// again.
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
				asking: self.derive([state], ([now]) => now.kind === "asking" || now.kind === "choosing"),
				partly: self.derive(
					[state],
					([now]) => (now.kind === "asking" || now.kind === "choosing") && primaryHere(now),
				),
				restoreKey: async ({ key }, ctx) => {
					const asked = claim();
					let left: readonly RegisteredVault[];
					try {
						const bytes = recoveryKeyBytes(key);
						if (bytes === undefined) throw secretError("recovery-key-wrong");
						try {
							const fingerprint = createHash("sha256").update(bytes).digest("hex");
							const vault = asked.missing.find((each) => each.fingerprint === fingerprint);
							if (vault === undefined) throw secretError("recovery-key-wrong");
							await fileVaultOf(await backends.forKey(vault.vault, ctx)).restoreKey(
								vault.vault,
								vault.fingerprint,
								bytes,
								ctx,
							);
							left = asked.missing.filter((each) => each !== vault);
						} finally {
							bytes.fill(0);
						}
					} catch (error) {
						// Nothing chosen: the carry-over asks again, for another try or the other choice.
						state.set({ kind: "asking", ...asked });
						throw error;
					}
					// Another vault's key still missing (a migration's source): asked for too.
					state.set(
						left.length > 0
							? { kind: "asking", primary: asked.primary, missing: left }
							: { kind: "chosen", choice: "kept" },
					);
					return null;
				},
				withoutKey: async () => {
					const asked = claim();
					state.set({ kind: "chosen", choice: primaryHere(asked) ? "kept" : "adopted" });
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
