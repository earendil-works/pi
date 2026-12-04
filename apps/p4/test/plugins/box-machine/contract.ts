// A machine kind with a people tick of its own (test code): `box-machine.box`, implementing `environments.machine`,
// with Edit beside the interface's Use, so a person can be let in on a box (Edit) while its Use is withheld there.

import { defineThing, MachineV1, obj } from "@earendil-works/p4/v1";

const label = (key: string) => ({ namespace: "box-machine", key, params: [] });

/** A box a person may edit without using it. */
export const EditBox = defineThing("box-machine.box", {
	implements: MachineV1,
	version: 1,
	makers: "people",
	ticks: { edit: { label: label("edit"), for: "people" } },
	defaultTicks: { everyone: ["edit"] },
	input: obj({}),
});
