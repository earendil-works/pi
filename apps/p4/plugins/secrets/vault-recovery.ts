// Serves the owner's recovery key (`VaultRecovery`, `own.ts`): the built-in file vault's key shown as text, and a
// restored Pi's ask for it: a pasted key checked against the restored vault's fingerprint (sha256 of the key), written
// only when it matches, at the file vault's own path for the restored vault; or the owner going on without it. Either
// choice goes to the vault's carry-over (`VaultRestore`), which goes on at once.

import { createHash } from "node:crypto";
import type { Context, FacetHost, P4Principal } from "@earendil-works/p4/v1";
import { admitOwner, ServerRuntime } from "@earendil-works/p4/v1/server";
import { FileVaultKind, VaultRecovery } from "./contract.ts";
import { EncryptedValueStore } from "./encrypted-value-store.ts";
import { writeFileVaultKey } from "./file-vault.ts";
import { recoveryKeyBytes, recoveryKeyText } from "./recovery-key.ts";
import { VaultRestore } from "./restore-carry-over.ts";
import { withVaultKey } from "./secret-encryption.ts";
import { secretError, type VaultBackendLookup, vaultBackendLookup } from "./vault-backends.ts";
import type { RegisteredVault } from "./vault-selection.ts";

/** Serves `VaultRecovery` on `host`, untraced: an answer is the key. */
export function serveVaultRecovery(host: FacetHost<P4Principal>): void {
	host.serve(
		VaultRecovery,
		(_params, _principal, _admitted, self) => {
			const values = self.get(EncryptedValueStore, {});
			const restore = self.get(VaultRestore, {});
			const backends = vaultBackendLookup(self);
			const runtime = self.registry(ServerRuntime);
			const primary = async (context: Context): Promise<RegisteredVault> => {
				const { primaryVault } = await values.vaultSelection({}, context);
				if (primaryVault === null) throw secretError("key-missing");
				return primaryVault;
			};
			return {
				asking: self.derive([restore.asking], ([asking]) => asking),
				recoveryKey: async (_args, ctx) => {
					const vault = await primary(ctx);
					return withVaultKey(fileVault(backends, vault, ctx), vault, ctx, recoveryKeyText);
				},
				restoreKey: async ({ key }, ctx) => {
					const vault = await primary(ctx);
					const backend = await fileVault(backends, vault, ctx);
					const bytes = recoveryKeyBytes(key);
					if (bytes === undefined) throw secretError("recovery-key-wrong");
					try {
						// Checked before anything is written: a wrong or mistyped key leaves no file.
						if (createHash("sha256").update(bytes).digest("hex") !== vault.fingerprint) {
							throw secretError("recovery-key-wrong");
						}
						await writeFileVaultKey(runtime.value.dataDir, vault.vault, bytes);
					} finally {
						bytes.fill(0);
					}
					// The key the vault reads now: one already there and not this one refuses here.
					await withVaultKey(backend, vault, ctx, () => {});
					if (restore.asking.value) await restore.choose({ choice: "kept" }, ctx);
					return null;
				},
				withoutKey: (_args, ctx) => restore.choose({ choice: "adopted" }, ctx),
			};
		},
		{ admit: admitOwner, untraced: true },
	);
}

/** Vault `vault`'s backend when it is the built-in file vault, whose key the owner can see and paste back. */
async function fileVault(backends: VaultBackendLookup, vault: RegisteredVault, context: Context) {
	const backend = await backends.forKey(vault.vault, context);
	if (backend.kind !== FileVaultKind.name) throw secretError("no-recovery-key");
	return backend;
}
