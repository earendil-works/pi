// The shelf plugin on the server (test code): its kinds, which answer nothing, its places, its mark and its Selections.

import { defineFacet } from "@earendil-works/pi-roam/v1";
import { serveMarks, serveSelections, thingServer, workspaceServer } from "@earendil-works/pi-roam/v1/server";
import { Booth, Draft, Lent, Page, Policed, Room, SHELF_SELECTIONS, Starred, Tool } from "./contract.ts";

export default defineFacet((host) => {
	thingServer(host, Page, { implement: () => ({}) });
	thingServer(host, Draft, { implement: () => ({}) });
	thingServer(host, Lent, { implement: () => ({}) });
	thingServer(host, Policed, { implement: () => ({}), policy: { restrict: {} } });
	thingServer(host, Tool, { implement: () => ({}) });
	workspaceServer(host, Room, {});
	workspaceServer(host, Booth, {});
	serveMarks(host, [Starred]);
	serveSelections(host, SHELF_SELECTIONS);
});
