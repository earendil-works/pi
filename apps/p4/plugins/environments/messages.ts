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
		notHere: "This machine is not available here.",
		noUse: "You may not use this machine here.",
		noWork: "Agents may not work on this machine here.",
		machinesLine: "The machines the sessions here may work on.",
		/** A folder that can't be placed on its machine (a location, a program's folder). */
		folderUnreachable: "The machine can't be reached now, so the folder can't be checked.",
		folderMissing: (path: string) => `There is no folder ${path} on this machine.`,
		notAFolder: (path: string) => `${path} is a file, not a folder.`,
		folderUnreadable: (path: string, why: string) => `The folder ${path} can't be read: ${why}`,
		scratchUnmade: (path: string, why: string) => `The scratch folder ${path} can't be made: ${why}`,
		/** A machine's terminal profiles (its shells) that can't be listed. */
		profilesUnreachable: "The machine can't be reached now, so its shells can't be listed.",
		noProfiles: "This machine can't list its shells: its pi-env is too old, or it has none.",
		/** A machine's Settings: the shell its agents' commands run in. */
		profilesHeading: "Shell for commands",
		profilesNote: "Where the agents' commands run on this machine, in every session.",
		/** A machine's Settings: the shell its terminals open in when none is named. */
		terminalShellHeading: "Shell for terminals",
		terminalShellNote: "What a new terminal on this machine opens, also the agents' terminals.",
		profilesRefresh: "Look again",
		profileDefault: "The machine's default",
		profileDefaultIs: (name: string) => `The machine's default (${name})`,
		profileMissing: "Not found on the machine now",
		noSuchShell: "This machine has no such shell now. Look again, then pick one it lists.",
	},
});
