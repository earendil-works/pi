// The kept probe's kind (test code, `plugins/things/test/settings-kept.stand-ins.test.tsx`): a gauge whose Settings
// part draws who keeps it from which config file, as a kept kind's part (the mcp server's) reads `kept`.

import { keptProbePlugin } from "./plugin.ts";

/** A message of the probe. */
export const label = (key: string) => ({ namespace: keptProbePlugin.name, key, params: [] });

/** A gauge: Use, for everyone. */
export const GaugeKind = keptProbePlugin.thing("gauge", {
	version: 1,
	ticks: { use: { label: label("use"), atLeast: "viewer" } },
});
