// Written for 1.12.0 and never changed: a file of its own through Chord's `pluginFile`, beside a contract of 1.12.0.
import { readFile } from "node:fs/promises";
import { pluginFile } from "@earendil-works/chord/plugins";
import { defineFacet } from "@earendil-works/pi-roam/v1";
import { ControlPlugins } from "@earendil-works/pi-roam/v1/control";
import { AtServer } from "./contract.ts";

export default defineFacet((host) => {
	host.serve(AtServer, () => ({
		read: async () => `${(await readFile(pluginFile("note.txt"), "utf8")).trim()}, ${ControlPlugins.version}`,
	}));
});
