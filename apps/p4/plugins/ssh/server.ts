// The ssh plugin on the server: the SSH host kind (`ssh-host.ts`) over its store (`store.ts`), its one writer and what
// its connections need prepared on this machine (`access.ts`: trusted keys, Pi's private ssh-agent, master connections
// for password hosts, staged secrets, Test connection), its connector for the keeper (`MachineHosts`, `connector.ts`),
// each person's drafts for its forms (`draft.ts`), the owners' ssh aliases (`config-hosts.ts`) and its workers' way to
// their SSH hosts (`targets.ts`), and the hosts' part of a restore's carry-over (`restore-carry-over.ts`).

import { contribute, defineFacet } from "@earendil-works/p4/v1";
import { MachineHosts } from "@earendil-works/p4/v1/server/environments";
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
