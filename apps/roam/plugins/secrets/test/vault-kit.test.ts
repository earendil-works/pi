// The built-in file vault's key custody (`fileVaultBackend`) against `VaultBackend`'s contract test kit
// (`vaultBackendCases`, `/v1/testing`): what every vault kind's backend keeps.

import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ids, vaultBackendCases } from "@earendil-works/pi-roam/v1/testing";
import { fileVaultBackend } from "../file-vault.ts";

vaultBackendCases("the file vault", async (t) => {
	// The keys live beside the data directory: a folder of the case's own holds both.
	const dir = await mkdtemp(join(tmpdir(), "pi-roam-file-vault-"));
	t.after(() => rm(dir, { recursive: true, force: true }));
	return {
		backend: fileVaultBackend(() => join(dir, "data")),
		vaults: [ids.thing("vault-a"), ids.thing("vault-b")],
	};
});
