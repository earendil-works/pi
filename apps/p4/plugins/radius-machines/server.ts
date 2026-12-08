// The radius-machines plugin on the server: the Radius machine kind (`machine.ts`) over its store (`store.ts`), the
// owner's machines at Radius (`machines.ts`: list, enroll, remove), every channel to a machine through the server's
// relay (`machine-channels.ts`), its connector for the keeper (`MachineHosts`, `connector.ts`), and its workers' way
// to their machines (`targets.ts`). Radius itself is the owner's access another plugin contributes (`RadiusAccess`,
// ERNDL-721's), read at each use; without it every connection and request says this Pi isn't signed in to Radius.

import { contribute, defineFacet } from "@earendil-works/p4/v1";
import { MachineHosts } from "@earendil-works/p4/v1/server";
import { radiusConnector } from "./connector.ts";
import { serveMachine } from "./machine.ts";
import { RadiusChannels, serveChannels } from "./machine-channels.ts";
import { serveMachines } from "./machines.ts";
import { radiusMachinesPlugin } from "./plugin.ts";
import { serveStore } from "./store.ts";
import { serveTargets } from "./targets.ts";

export default defineFacet((host) => {
	serveStore(host);
	serveMachines(host);
	serveMachine(host);
	serveChannels(host);
	serveTargets(host);
	contribute(host, radiusMachinesPlugin.id("connector"), (self) => {
		self.contribute(MachineHosts, radiusConnector(self.get(RadiusChannels, {})));
	});
});
