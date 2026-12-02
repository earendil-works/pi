// The Secrets server facet: the file key vault and the owner-bound encrypted store.

import { contribute, defineFacet } from "@earendil-works/p3/v1";
import { ServerRuntime } from "@earendil-works/p3/v1/server";
import { fileVault } from "./file-vault.ts";
import { serveSecrets } from "./store.ts";
import { SecretVaultBackends, serveSecretVaultBackends } from "./vaults.ts";

export default defineFacet((host) => {
	serveSecretVaultBackends(host);
	contribute(host, "secrets.backends", (self) => {
		const runtime = self.registry(ServerRuntime);
		self.contribute(SecretVaultBackends, [fileVault(() => runtime.value.dataDir)]);
	});
	serveSecrets(host);
});
