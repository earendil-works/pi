// The ssh plugin on the server: the SSH host kind (`ssh-host.ts`) over its store (`store.ts`), what its connections
// need prepared on this machine (`access.ts`: trusted keys, Pi's private ssh-agent), its connector for the keeper
// (`MachineHosts`, `connector.ts`), the host-key scan for its forms (`host-keys.ts`) and its workers' way to their SSH
// hosts (`targets.ts`).

import { contribute, defineFacet } from "@earendil-works/p4/v1";
import { MachineHosts } from "@earendil-works/p4/v1/server";
import { SshAccess, serveAccess } from "./access.ts";
import { sshConnector } from "./connector.ts";
import { serveHostKeys } from "./host-keys.ts";
import { sshPlugin } from "./plugin.ts";
import { serveSshHost } from "./ssh-host.ts";
import { serveStore } from "./store.ts";
import { serveTargets } from "./targets.ts";

export default defineFacet((host) => {
	serveStore(host);
	serveAccess(host);
	serveSshHost(host);
	serveHostKeys(host);
	serveTargets(host);
	contribute(host, sshPlugin.id("connector"), (self) => {
		self.contribute(MachineHosts, sshConnector(self.get(SshAccess, {})));
	});
});
