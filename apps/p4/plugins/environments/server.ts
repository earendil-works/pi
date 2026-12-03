// The environments plugin on the server: the machine interface's owner (its history, `thingInterface`), This device's
// object (here while its plugin is: `status` always `ready`; the things layer makes its one thing in Pi), and the
// machine picker's projection (`Machines`, `machines.ts`).

import { constant, defineFacet } from "@earendil-works/p4/v1";
import { thingInterface, thingServer } from "@earendil-works/p4/v1/server";
import { MachineV1, ThisDevice } from "./contract.ts";
import { serveMachines } from "./machines.ts";

export default defineFacet((host) => {
	thingInterface(host, MachineV1);
	thingServer(host, ThisDevice, { implement: () => ({ status: constant("ready" as const) }) });
	serveMachines(host);
});
