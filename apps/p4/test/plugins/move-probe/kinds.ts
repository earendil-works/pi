// The move probe's workspace kinds (`move-dialog.test.ts`'s destination rule): a desk, made only in a plain workspace
// (`madeIn`), and a room, a container of another kind it may not go into. Registered by the probe's server facet.

import { obj, Plain } from "@earendil-works/p4/v1";
import { moveProbePlugin } from "./plugin.ts";

/** A workspace kind made only in a plain workspace. */
export const Desk = moveProbePlugin.workspace("desk", {
	leaf: false,
	makers: "people",
	madeIn: [Plain.name],
	input: obj({}),
});

/** A container kind a desk's `madeIn` doesn't name. */
export const Room = moveProbePlugin.workspace("room", { leaf: false, makers: "people", input: obj({}) });
