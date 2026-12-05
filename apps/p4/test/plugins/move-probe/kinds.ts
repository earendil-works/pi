// The move probe's workspace kinds (`move-dialog.test.ts`'s destination rule): a desk, made only in a plain workspace
// (`madeIn`), and a room, a container of another kind it may not go into. Registered by the probe's server facet.

import { defineWorkspace, obj, Plain } from "@earendil-works/p4/v1";

/** A workspace kind made only in a plain workspace. */
export const Desk = defineWorkspace("move-probe.desk", {
	leaf: false,
	makers: "people",
	madeIn: [Plain.name],
	input: obj({}),
});

/** A container kind a desk's `madeIn` doesn't name. */
export const Room = defineWorkspace("move-probe.room", { leaf: false, makers: "people", input: obj({}) });
