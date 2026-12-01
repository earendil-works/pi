// The crate plugin's kind (a test copies `crate/` into a server's user root as plugin `thing-as-crate`): a crate
// implementing the gauge's first version only.

import { defineThing } from "@earendil-works/p4/v1";
import { GaugeV1 } from "./interface.ts";

/** A crate: a gauge at version 1. */
export const Crate = defineThing("thing-as-probe.crate", {
	implements: GaugeV1,
	version: 1,
	makers: "anyone",
	ticks: {},
});
