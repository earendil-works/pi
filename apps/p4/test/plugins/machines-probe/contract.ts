// The machine picker's probe's own machine kind (test code): `p4-test-machines-probe.box`, implementing
// `p4.environments.machine`, so `useMachines` has machines of several names to answer.

import { MachineV1, obj } from "@earendil-works/p4/v1";
import { machinesProbePlugin } from "./plugin.ts";

/** A box: a machine kind of the probe plugin. */
export const ProbeBox = machinesProbePlugin.thing("box", {
	make: { atLeast: "editor", for: "people" },
	implements: MachineV1,
	version: 1,
	ticks: {},
	input: obj({}),
});
