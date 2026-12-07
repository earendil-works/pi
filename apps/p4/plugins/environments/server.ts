// The environments plugin on the server: the machine interface's owner (its history, `thingInterface`), This device's
// object (here while its plugin is: `status` always `ready`; the things layer makes its one thing in Pi), and the
// machine picker's projection (`Machines`, `machines.ts`), the machine kinds' hosts (`MachineHosts`, `hosts.ts`) with
// This device's: the server's own file system, Pi's data directory hidden.

import { constant, contribute, defineFacet } from "@earendil-works/p4/v1";
import {
	MachineHosts,
	NodeExecutionEnv,
	ServerRuntime,
	thingInterface,
	thingServer,
} from "@earendil-works/p4/v1/server";
import { MachineV1, ThisDevice } from "./contract.ts";
import { serveHosts } from "./hosts.ts";
import { serveMachines } from "./machines.ts";
import { environmentsPlugin } from "./plugin.ts";

export default defineFacet((host) => {
	thingInterface(host, MachineV1);
	thingServer(host, ThisDevice, { implement: () => ({ status: constant("ready" as const) }) });
	serveMachines(host);
	serveHosts(host);
	contribute(host, environmentsPlugin.id("this-device-host"), (self) => {
		const runtime = self.registry(ServerRuntime);
		// One host for every connect: the server's file system needs no connection.
		const env = new NodeExecutionEnv({ cwd: "/" });
		self.contribute(MachineHosts, {
			kind: ThisDevice.name,
			connect: async () => ({ env, hidden: [runtime.value.dataDir] }),
		});
	});
});
