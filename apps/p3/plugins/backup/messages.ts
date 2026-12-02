// The backup plugin's texts people see: its refusals the owner can cause, and why a target does not open.

import { defineMessages } from "@earendil-works/p3/v1";

/** The backup plugin's messages, by key. */
export const messages = defineMessages("backup", {
	en: {
		noSession: "This session does not exist any more.",
		folder: "A folder",
		noTargetType: (type: string) => `There is no backup target of type ${type} here.`,
		badTargetSettings: (reason: string) => `These settings do not fit the backup target: ${reason}`,
		machineUnavailable: "The machine of this folder is not reachable now.",
		folderMissing: (path: string) => `The folder ${path} is not there now (a drive or share not connected?).`,
		notAFolder: (path: string) => `${path} is not a folder.`,
		noAccess: (path: string) => `Pi may not write in ${path}.`,
		notAbsolute: (path: string) => `${path} is not a full path: start it at the top of the machine's file system.`,
		insidePiData: "A backup may not go inside Pi's own data folder.",
		noTarget: "Choose where backups go first.",
	},
});
