// The rail's things switch (target §20, "The rail"): whether the tree shows each level's things too (off at first).
// Kept per person on this device, in a stored page slot.

import { bool, obj } from "@earendil-works/p4/v1";
import { usePageSlot } from "@earendil-works/p4/v1/web";
import type { RailSwitches } from "./rail-model.ts";
import { codingWeb } from "./web-plugin.ts";

/** The person's switch on this device. */
const Switches = codingWeb.pageSlot<RailSwitches>("sidebar", {
	initial: { showThings: false },
	stored: { version: 1, schema: obj({ showThings: bool() }) },
});

/** The person's switch on this device, and its change. */
export function useRailSwitches(): readonly [RailSwitches, (switches: RailSwitches) => void] {
	return usePageSlot(Switches);
}
