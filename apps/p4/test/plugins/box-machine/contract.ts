// A machine kind with a people tick of its own (test code): `p4-test-box-machine.box`, implementing
// `@earendil-works/p4-environments.machine`, with Edit beside the interface's Use, so a person can be let in on a box
// (Edit) while its Use is withheld there (`follow-folder.test.ts`: the option offered only where the machine is usable
// to the mover). Not `machines-probe`'s `p4-test-machines-probe.box`: that plugin brings a page root, which can't sit
// beside the move probe's. Server only: no page draws the Edit tick's label, so no facet contributes its `box-machine`
// catalog.

import { MachineV1, obj } from "@earendil-works/p4/v1";
import { boxMachinePlugin } from "./plugin.ts";

const label = (key: string) => ({ namespace: boxMachinePlugin.name, key, params: [] });

/** A box a person may edit without using it. */
export const EditBox = boxMachinePlugin.thing("box", {
	implements: MachineV1,
	version: 1,
	makers: "people",
	ticks: { edit: { label: label("edit"), for: "people" } },
	defaultTicks: { everyone: ["edit"] },
	input: obj({}),
});
