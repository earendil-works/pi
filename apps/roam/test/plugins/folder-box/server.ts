// A second local environment for tests of real searches on another machine. The test makes the folders in it.
// A refused connection makes an offline machine through the keeper; neither connector keeps any state.
// roam-test: keeps no state

import { appendedPath, contribute, defineFacet, type FolderPath } from "@earendil-works/pi-roam/v1";
import { plainFetch } from "@earendil-works/pi-roam/v1/environments";
import { NodeExecutionEnv, ServerRuntime, thingServer } from "@earendil-works/pi-roam/v1/server";
import { MachineHosts, machineGone, machineStatus } from "@earendil-works/pi-roam/v1/server/environments";
import { FolderBox, OfflineBox } from "./contract.ts";
import { folderBoxPlugin } from "./plugin.ts";

export default defineFacet((host) => {
	thingServer(host, FolderBox, {
		implement: ({ thing, self }) => ({ status: machineStatus(self, thing) }),
		deleted: machineGone,
	});
	thingServer(host, OfflineBox, {
		implement: ({ thing, self }) => ({ status: machineStatus(self, thing) }),
		deleted: machineGone,
	});
	contribute(host, folderBoxPlugin.id("box-host"), (self) => {
		const runtime = self.registry(ServerRuntime);
		self.contribute(MachineHosts, {
			kind: FolderBox.name,
			connect: async () => {
				// A real directory made directly under the test server's resolved home, not a link.
				const home = appendedPath(runtime.value.home, "box") as FolderPath;
				return {
					host: {
						home,
						env: new NodeExecutionEnv({ cwd: home }),
						hidden: [],
						platform: process.platform === "win32" ? "windows" : "posix",
						uploads: appendedPath(home, "uploads")!,
						fetch: plainFetch,
					},
					close: () => {},
				};
			},
		});
	});
	contribute(host, folderBoxPlugin.id("offline-host"), (self) => {
		self.contribute(MachineHosts, {
			kind: OfflineBox.name,
			connect: async () => {
				throw new Error("box offline");
			},
		});
	});
});
