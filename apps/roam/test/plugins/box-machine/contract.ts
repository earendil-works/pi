// A machine kind with a people tick of its own (test code): `roam-test-box-machine.box`, implementing
// `pi.environments.machine`, with Edit beside the interface's Use, so a person can be let in on a box
// (Edit) while its Use is withheld there (`follow-folder.test.ts`: the option offered only where the machine is usable
// to the mover). Not `machines-probe`'s `roam-test-machines-probe.box`: that plugin brings a page root, which can't sit
// beside the move probe's. Its page facet contributes the catalog naming Edit (a page naming the box's ticks draws it).

import { obj } from "@earendil-works/pi-roam/v1";
import { MachineV1 } from "@earendil-works/pi-roam/v1/environments";
import { boxMachinePlugin } from "./plugin.ts";

const label = (key: string) => ({ namespace: boxMachinePlugin.name, key, params: [] });

/** A box a person may edit without using it. */
export const EditBox = boxMachinePlugin.thing("box", {
	make: { atLeast: "editor", for: "people" },
	implements: MachineV1,
	version: 1,
	ticks: { edit: { label: label("edit"), for: "people", atLeast: "participant" } },
	input: obj({}),
});
