// The environments plugin on the server: the machine interface's owner (its history, `thingInterface`), This device's
// object (here while its plugin is: its `status` the keeper's, its `deleted` ending its connection; the things layer
// makes its one thing in Pi), the machine picker's projection (`Machines`, `machines.ts`), a machine's folders for the
// folder picker (`Folders`, `folders.ts`), the machine kinds' connectors (`MachineHosts`, `hosts.ts`) with This
// device's (`this-device.ts`), and the keeper of their connections (`keeper.ts`). This device's mode is decided in the
// setup (`local-mode.ts`): under `P4_LOCAL_PI_ENV=1` with no daemon it throws there, and the server refuses to start.

import { contribute, defineFacet } from "@earendil-works/p4/v1";
import {
	MachineHosts,
	machineGone,
	machineStatus,
	piEnvDaemons,
	ServerRuntime,
	thingInterface,
	thingServer,
} from "@earendil-works/p4/v1/server";
import { MachineV1, ThisDevice } from "./contract.ts";
import { serveFolders } from "./folders.ts";
import { serveHosts } from "./hosts.ts";
import { serveKeeper } from "./keeper.ts";
import { localMode } from "./local-mode.ts";
import { serveMachines } from "./machines.ts";
import { environmentsPlugin } from "./plugin.ts";
import { thisDeviceConnector } from "./this-device.ts";

export default defineFacet((host) => {
	const mode = localMode(piEnvDaemons().local);
	thingInterface(host, MachineV1);
	thingServer(host, ThisDevice, {
		implement: ({ thing, self }) => ({ status: machineStatus(self, thing) }),
		deleted: (machine, ctx) => machineGone(machine, ctx),
	});
	serveMachines(host);
	serveFolders(host);
	serveHosts(host);
	serveKeeper(host);
	contribute(host, environmentsPlugin.id("this-device-host"), (self) => {
		const runtime = self.registry(ServerRuntime);
		self.contribute(
			MachineHosts,
			thisDeviceConnector(mode, () => runtime.value),
		);
	});
});
