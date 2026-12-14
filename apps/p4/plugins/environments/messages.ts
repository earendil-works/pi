// The environments plugin's texts people see (decision 65): the machine interface's ticks' labels, the add dialog's
// heading of the machines' group, This device's title, and what a refused machine says. Imported by the contract and by
// every facet that renders.

import { environmentsPlugin } from "./plugin.ts";

/** The environments plugin's texts, by key. */
export const messages = environmentsPlugin.messages({
	en: {
		// The plugin's title (its `pluginTitle`: the Plugins page, the add sheet's rows).
		plugin: "Machines",
		tickRead: "See",
		tickUse: "Use",
		tickWork: "Work here",
		machines: "Machines",
		thisDevice: "This device",
		notHere: "This machine is not available here.",
		noUse: "You may not use this machine here.",
		noWork: "Agents may not work on this machine here.",
		machinesLine: "The machines the sessions here may work on.",
		/** A folder that can't be placed on its machine (a location, a program's folder). */
		folderUnreachable: "The machine can't be reached now, so the folder can't be checked.",
		folderMissing: (path: string) => `There is no folder ${path} on this machine.`,
		notAFolder: (path: string) => `${path} is a file, not a folder.`,
		folderUnreadable: (path: string, why: string) => `The folder ${path} can't be read: ${why}`,
	},
});
