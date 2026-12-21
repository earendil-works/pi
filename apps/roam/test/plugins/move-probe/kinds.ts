// The move probe's workspace kinds (`move-dialog.test.ts`): a desk and a room, two containers of kinds of their own.
// Registered by the probe's server facet.

import { obj } from "@earendil-works/pi-roam/v1";
import { moveProbePlugin } from "./plugin.ts";

/** A container kind: a desk. */
export const Desk = moveProbePlugin.workspace("desk", {
	make: { atLeast: "editor", for: "people" },
	leaf: false,
	input: obj({}),
});

/** A container kind: a room. */
export const Room = moveProbePlugin.workspace("room", {
	make: { atLeast: "editor", for: "people" },
	leaf: false,
	input: obj({}),
});
