// The crate plugin's kind (a test copies `crate/` into a server's user root as plugin `thing-as-crate`): a crate
// implementing the gauge's first version only.

import { plugin } from "@earendil-works/p4/v1";
import { GaugeV1 } from "./interface.ts";

/** The crate plugin's names (its plugin name, `thing-as-crate`). */
const cratePlugin = plugin("thing-as-crate");

/** A crate: a gauge at version 1. */
export const Crate = cratePlugin.thing("crate", {
	make: { atLeast: "editor" },
	implements: GaugeV1,
	version: 1,
	ticks: {},
});
