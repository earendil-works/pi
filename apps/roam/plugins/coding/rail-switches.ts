// The rail's things switch (target §20, "The rail"): which things the tree shows, none, each level's content or all of
// them (content at first). Kept per person on this device, in a stored page slot.

import { obj, oneOf } from "@earendil-works/pi-roam/v1";
import { usePageSlot } from "@earendil-works/pi-roam/v1/web";
import type { RailSwitches } from "./rail-model.ts";
import { codingWeb } from "./web-plugin.ts";

/** The person's switch on this device; a version 1 record (on or off) isn't read: the first value shows. */
const Switches = codingWeb.pageSlot<RailSwitches>("sidebar", {
	initial: { things: "content" },
	stored: { version: 2, schema: obj({ things: oneOf("none", "content", "all") }) },
});

/** The person's switch on this device, and its change. */
export function useRailSwitches(): readonly [RailSwitches, (switches: RailSwitches) => void] {
	return usePageSlot(Switches);
}
