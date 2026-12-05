// The coding app's page tests' second machine kind (test code): `coding-box.box`, implementing
// `environments.machine`, made by people, so a project's machine can be picked and then go away.

import { defineThing, MachineV1, obj } from "@earendil-works/p4/v1";

/** A box: a machine kind of this test plugin. */
export const CodingBox = defineThing("coding-box.box", {
	implements: MachineV1,
	version: 1,
	makers: "people",
	ticks: {},
	input: obj({}),
});
