// The guard probe's kind (test code, `plugins/things/test/settings-place-at-least.test.tsx`): a guard, for which its
// kind asks Admin at a place to hide, show, move or remove one there (`placeAtLeast`, target §3).

import { admin, viewer } from "@earendil-works/pi-roam/v1";
import { guardProbePlugin } from "./plugin.ts";

/** A guard: Use, for everyone. */
export const GuardKind = guardProbePlugin.thing("guard", {
	version: 1,
	placeAtLeast: admin,
	ticks: { use: { label: { namespace: guardProbePlugin.name, key: "use", params: [] }, atLeast: viewer } },
});
