// The move probe's server facet: stored choices for a move's report (`ThingReferences`), two naming each lost thing,
// so the dialog's tests see the report's choices drawn in the reader's language; its workspace kinds (`kinds.ts`).

import { defineFacet } from "@earendil-works/pi-roam/v1";
import { serveThingReferences, workspaceServer } from "@earendil-works/pi-roam/v1/server";
import { Desk, Room } from "./kinds.ts";
import { messages } from "./messages.ts";

export default defineFacet((host) => {
	serveThingReferences(host, {
		name: "move-probe.choices",
		references: async (things) => things.map((thing) => ({ thing, what: messages.message("probeChoice"), count: 2 })),
	});
	workspaceServer(host, Desk, {});
	workspaceServer(host, Room, {});
});
