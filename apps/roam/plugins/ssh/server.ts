// The ssh plugin on the server: the SSH host kind over its store, its writer, connector, drafts, workers' targets
// and its part of a restore's carry-over (`restore-carry-over.ts`).

import { contribute, defineFacet } from "@earendil-works/pi-roam/v1";
import { MachineHosts } from "@earendil-works/pi-roam/v1/server/environments";
import { SshAccess, serveAccess } from "./access.ts";
import { serveConfigHosts } from "./config-hosts.ts";
import { sshConnector } from "./connector.ts";
import { serveDraft } from "./draft.ts";
import { sshPlugin } from "./plugin.ts";
import { contributeCarryOver } from "./restore-carry-over.ts";
import { serveSshHost } from "./ssh-host.ts";
import { serveStore } from "./store.ts";
import { serveTargets } from "./targets.ts";

export default defineFacet((host) => {
	serveStore(host);
	serveAccess(host);
	serveSshHost(host);
	serveDraft(host);
	serveConfigHosts(host);
	serveTargets(host);
	contributeCarryOver(host);
	contribute(host, sshPlugin.id("connector"), (self) => {
		self.contribute(MachineHosts, sshConnector(self.get(SshAccess, {})));
	});
});
