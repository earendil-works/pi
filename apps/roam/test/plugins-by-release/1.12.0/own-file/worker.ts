// Written for 1.12.0 and never changed: as the server's, in a session's worker.
import { readFile } from "node:fs/promises";
import { pluginFile } from "@earendil-works/chord/plugins";
import { defineFacet } from "@earendil-works/pi-roam/v1";
import { ControlPlugins } from "@earendil-works/pi-roam/v1/control";
import { AtWorker } from "./contract.ts";

export default defineFacet((host) => {
	host.serve(AtWorker, () => ({
		read: async () => `${(await readFile(pluginFile("note.txt"), "utf8")).trim()}, ${ControlPlugins.version}`,
	}));
});
