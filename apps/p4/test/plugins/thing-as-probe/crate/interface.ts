// The probe's interface (`test/plugins/thing-as-probe/`): a gauge with a reading (Use, for everyone), whose version 2
// adds a unit. Here, inside the crate plugin's files, because a test copies that plugin into a server's user root
// (whose plugins import nothing outside themselves) and the probe imports the same definitions: two builds of one
// interface, alike.

import { evolveInterface, plugin, str } from "@earendil-works/p4/v1";

/** The probe's names (the interface is its), made here: the crate's files import nothing outside themselves. */
const probePlugin = plugin("p4-test-thing-as-probe");

/** A message of the probe (labels only: the tests read `data-` hooks). */
export const label = (key: string) => ({ namespace: probePlugin.name, key, params: [] });

/** The gauge's first version: a reading. */
export const GaugeV1 = probePlugin.interface("gauge", {
	version: 1,
	state: { reading: str() },
	ticks: { use: { label: label("use"), for: "people" } },
	defaultTicks: { everyone: ["use"] },
});

/** Its second: a unit beside the reading. */
export const GaugeV2 = evolveInterface(GaugeV1, (e) => e.addState("unit", str()));
