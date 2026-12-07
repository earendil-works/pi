// The probe's kind (`test/plugins/thing-as-probe/`): a box implementing the gauge, version 1 then version 2.

import { GaugeV1, GaugeV2 } from "./crate/interface.ts";
import { thingAsProbePlugin } from "./plugin.ts";

/** A box: the gauge's version 1 at its own version 1, version 2 at its 2. */
export const Box = thingAsProbePlugin
	.thing("box", {
		make: { atLeast: "editor" },
		implements: GaugeV1,
		version: 1,
		ticks: {},
	})
	.evolve((e) => e, { implements: GaugeV2 });
