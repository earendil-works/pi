// The environments plugin on the server: the machine interface's owner, This device, the picker and the keeper.
// This device's mode is decided in the setup: under `PI_ROAM_LOCAL_PI_ENV=1` with no daemon it throws there, and the
// server refuses to start.

import { contribute, defineFacet } from "@earendil-works/p4/v1";
import { piEnvDaemons, ServerRuntime, thingInterface, thingServer } from "@earendil-works/p4/v1/server";
import { MachineHosts, machineGone, machineStatus } from "./contract.server.ts";
import { MachineV1, ThisDevice } from "./contract.ts";
import { serveHosts } from "./hosts.ts";
import { serveKeeper } from "./keeper.ts";
import { localMode } from "./local-mode.ts";
import { serveMachines } from "./machines.ts";
import { environmentsPlugin } from "./plugin.ts";
import { thisDeviceConnector } from "./this-device.ts";

export default defineFacet((host) => {
	const mode = localMode(piEnvDaemons().local);
	// Device policy may restrict the kinds implementing it (an admin's entry for the interface binds them all).
	thingInterface(host, MachineV1, { restrict: true });
	thingServer(host, ThisDevice, {
		implement: ({ thing, self }) => ({ status: machineStatus(self, thing) }),
		deleted: (machine, ctx) => machineGone(machine, ctx),
	});
	serveMachines(host);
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
