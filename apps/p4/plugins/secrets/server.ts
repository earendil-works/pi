// The secrets plugin's server facet: VaultV1's owner, encrypted-value storage, live vault-kind contribution and the
// built-in file vault's key custody.

import { contribute, defineFacet, local, method, obj, str } from "@earendil-works/p4/v1";
import { SecretVaultKinds, ServerRuntime, thingInterface, thingServer } from "@earendil-works/p4/v1/server";
import { FileVaultKind, VaultV1 } from "./contract.ts";
import { serveEncryptedValueStore } from "./encrypted-value-store.ts";
import { fileVaultBackend, provisionFileVaultKey } from "./file-vault.ts";
import { serveVaultBackends, VaultBackends } from "./vault-backends.ts";

const FileVaultProvisioner = local("secrets.file.provisioner", {
	version: 1,
	params: {},
	members: { provision: method(obj({ vault: str() })) },
});

export default defineFacet((host) => {
	serveVaultBackends(host);
	serveEncryptedValueStore(host);
	thingInterface(host, VaultV1);
	thingServer(host, FileVaultKind, {
		implement: () => ({}),
		making: async ({ thing }, ctx) => {
			await (await ctx.get(FileVaultProvisioner, {})).provision({ vault: thing }, ctx);
		},
	});
	host.serve(FileVaultProvisioner, (_params, self) => {
		const runtime = self.registry(ServerRuntime);
		self.contribute(VaultBackends, [fileVaultBackend(() => runtime.value.dataDir)]);
		return {
			provision: async ({ vault }) => {
				await provisionFileVaultKey(runtime.value.dataDir, vault);
				return null;
			},
		};
	});
	contribute(host, "secrets.vault-kinds", (self) => {
		const backends = self.registry(VaultBackends);
		self.contribute(SecretVaultKinds, () => backends.value.keys());
	});
});
