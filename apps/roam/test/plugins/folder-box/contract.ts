// The folder picker's other machines: a box with a home of its own, and one that refuses to connect.
import { obj } from "@earendil-works/pi-roam/v1";
import { Machine } from "@earendil-works/pi-roam/v1/environments";
import { folderBoxPlugin } from "./plugin.ts";

const box = {
	make: { atLeast: "editor", for: "people" },
	implements: Machine,
	version: 1,
	ticks: {},
	input: obj({}),
} as const;

/** A second machine, its home the test server's home followed by `box`. */
export const FolderBox = folderBoxPlugin.thing("box", box);

/** A machine the keeper marks unavailable at its first connection. */
export const OfflineBox = folderBoxPlugin.thing("offline", box);
