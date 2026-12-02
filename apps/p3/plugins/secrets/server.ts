// The Secrets server facet: the sealed file backend and the owner-bound token store.

import { contribute, defineFacet } from "@earendil-works/p3/v1";
import { ServerRuntime } from "@earendil-works/p3/v1/server";
import { fileVault, serveFileVault } from "./file-vault.ts";
import { serveSecrets } from "./store.ts";
import { SecretVaultBackends, serveSecretVaultBackends } from "./vaults.ts";

export default defineFacet((host) => {
	serveSecretVaultBackends(host);
	serveFileVault(host);
	contribute(host, "secrets.backends", (self) => {
		self.contribute(SecretVaultBackends, [fileVault(self.registry(ServerRuntime))]);
	});
	serveSecrets(host);
});
