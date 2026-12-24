// A machine the device policy can close to everyone's hands (test code): `roam-test-locked-machine.vault`, seeded in Pi
// and implementing `pi.environments.machine`, whose lock withholds Use and Read, an owner's too. See, a tick of its own,
// stays, so a person still sees the machine: the only way an owner sees one they may not use.

import { obj } from "@earendil-works/pi-roam/v1";
import { Machine } from "@earendil-works/pi-roam/v1/environments";
import { lockedMachinePlugin } from "./plugin.ts";

/** The machine. */
export const Vault = lockedMachinePlugin.thing("vault", {
	implements: Machine,
	version: 1,
	ticks: {
		see: {
			label: { namespace: lockedMachinePlugin.name, key: "see", params: [] },
			for: "people",
			atLeast: "viewer",
		},
	},
	input: obj({}),
	seed: { name: "Vault", input: {} },
});
