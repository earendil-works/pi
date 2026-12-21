// The coding box on the server (test code): its kind, always ready, reached through a stand-in connection that places
// a folder as it is asked (a location on a box is placed at its write).

import { constant, contribute, defineFacet } from "@earendil-works/pi-roam/v1";
import { thingServer } from "@earendil-works/pi-roam/v1/server";
import { MachineHosts } from "@earendil-works/pi-roam/v1/server/environments";
import { STAND_IN_CONNECTION } from "../stand-in-host.ts";
import { CodingBox } from "./contract.ts";
import { codingBoxPlugin } from "./plugin.ts";

export default defineFacet((host) => {
	thingServer(host, CodingBox, { implement: () => ({ status: constant("ready" as const) }) });
	contribute(host, codingBoxPlugin.id("hosts"), (self) => {
		self.contribute(MachineHosts, self.writable({ kind: CodingBox.name, connect: async () => STAND_IN_CONNECTION }));
	});
});
