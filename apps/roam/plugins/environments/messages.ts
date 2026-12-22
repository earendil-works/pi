// The environments plugin's texts people see.

import { environmentsPlugin } from "./plugin.ts";

/** The environments plugin's texts, by key. */
export const messages = environmentsPlugin.messages({
	en: {
		tickRead: "See",
		tickUse: "Use",
		tickWork: "Work here",
		machines: "Machines",
		thisDevice: "This device",
		notHere: "This machine isn't available here.",
		noUse: "You may not use this machine here.",
		noWork: "Agents may not work on this machine here.",
		/** A folder that can't be placed on its machine (a location, a program's folder). */
		folderUnreachable: "The machine can't be reached now, so the folder can't be checked.",
		folderMissing: (path: string) => `There is no folder ${path} on this machine.`,
		notAFolder: (path: string) => `${path} is a file, not a folder.`,
		folderUnreadable: (path: string, why: string) => `The folder ${path} can't be read: ${why}`,
		scratchUnmade: (path: string, why: string) => `Couldn't create the scratch folder ${path}: ${why}`,
	},
});
