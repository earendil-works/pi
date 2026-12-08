// The coding app's page tests' second machine kind (test code): `p4-test-coding-box.box`, implementing
// `p4.environments.machine`, made by people, so a project's machine can be picked and then go away.

import { MachineV1, obj } from "@earendil-works/p4/v1";
import { codingBoxPlugin } from "./plugin.ts";

/** A box: a machine kind of this test plugin. */
export const CodingBox = codingBoxPlugin.thing("box", {
	make: { atLeast: "editor", for: "people" },
	implements: MachineV1,
	version: 1,
	ticks: {},
	input: obj({}),
});
