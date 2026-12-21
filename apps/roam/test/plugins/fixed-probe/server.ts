// The fixed things' page fixtures on the server: the crew and the bare workspace each name their badge as a fixed
// thing, made in their own make commit; the helpers seeded in Pi.

import { defineFacet } from "@earendil-works/pi-roam/v1";
import { thingServer, workspaceServer } from "@earendil-works/pi-roam/v1/server";
import { BadgeKind, Bare, Crew, HelpersKind } from "./contract.ts";

export default defineFacet((host) => {
	thingServer(host, BadgeKind, { implement: () => ({}) });
	thingServer(host, HelpersKind, { implement: () => ({}) });
	for (const Kind of [Crew, Bare]) {
		workspaceServer(host, Kind, {
			making: async () => ({ things: [{ kind: BadgeKind, name: "Badge", input: {}, fixed: true }] }),
		});
	}
});
