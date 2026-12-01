// The probe's kind (`test/plugins/thing-as-probe/`): a box implementing the gauge, version 1 then version 2.

import { defineThing } from "@earendil-works/p4/v1";
import { GaugeV1, GaugeV2 } from "./crate/interface.ts";

/** A box: the gauge's version 1 at its own version 1, version 2 at its 2. */
export const Box = defineThing("thing-as-probe.box", {
	implements: GaugeV1,
	version: 1,
	makers: "anyone",
	ticks: {},
}).evolve((e) => e, { implements: GaugeV2 });
