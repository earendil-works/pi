// The coding app's page tests' second machine kind (test code): `roam-test-coding-box.box`, implementing
// `pi.environments.machine`, made by people, so a project's machine can be picked and then go away.

import { obj } from "@earendil-works/pi-roam/v1";
import { MachineV1 } from "@earendil-works/pi-roam/v1/environments";
import { codingBoxPlugin } from "./plugin.ts";

/** A box: a machine kind of this test plugin. */
export const CodingBox = codingBoxPlugin.thing("box", {
	make: { atLeast: "editor", for: "people" },
	implements: MachineV1,
	version: 1,
	ticks: {},
	input: obj({}),
});
