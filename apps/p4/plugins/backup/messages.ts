// The backup plugin's texts people see: the kind's title and its tick, the Settings part's texts, its refusals the
// owner can cause (a restore's among them), and why a target does not open.

import { formatTime } from "@earendil-works/p4/v1";
import { backupPlugin } from "./plugin.ts";

/** How a time shows (a state's start, a backup's last one): one options object, so one formatter per language. */
const WHEN: Intl.DateTimeFormatOptions = { dateStyle: "medium", timeStyle: "short" };

/** How the time of day shows, today and yesterday. */
const CLOCK: Intl.DateTimeFormatOptions = { timeStyle: "short" };

/** The backup plugin's messages, by key. */
export const messages = backupPlugin.messages({
	en: {
		plugin: "Backup",
		kindTitle: "Backup",
		tickManage: "Manage",
		enabled: "Back up this Pi",
		where: "Where backups go",
		newPlace: "Another folder or machine is a new backup: every session is uploaded there whole.",
		chooseTarget: "Choose",
		otherTarget: (type: string) => `A target of type ${type}`,
		clear: "Clear",
		serverStore: "This Pi's own data",
		notYet: "Not backed up yet",
		sessions: "Sessions",
		synced: "Backed up",
		retrying: "Retrying",
		paused: "Paused",
		stopped: "Stopped",
		uploading: "Uploading",
		retryingWhy: (error: string) => `Retrying: ${error}`,
		pausedOff: "Paused: backup is off",
		pausedNoTarget: "Paused: no place chosen",
		stoppedWhy: (error: string) => `Stopped: ${error}`,
		since: (at: number) => `Since ${formatTime(at, WHEN)}`,
		more: "More sessions",
		aSession: "A session",
		noSession: "This session does not exist any more.",
		folder: "A folder",
		radius: "Your Radius account",
		useRadius: "Back up to your Radius account",
		restoreTitle: "Restore a Pi",
		restoreWhy: "Bring back one of your Pis from its backup.",
		restoreFolder: "A folder",
		restoreWhose: "Whose backup?",
		restoreNone: "There is no Pi's backup there.",
		/** A backup to restore: its machine, when it last backed up (`days` before today, in the reader's zone) and its sessions. */
		restoreBackup: (name: string, at: number | null, days: number, sessions: number) =>
			`${name} · ${
				at === null
					? "last backup not known"
					: days <= 0
						? `last backed up today ${formatTime(at, CLOCK)}`
						: days === 1
							? `last backed up yesterday ${formatTime(at, CLOCK)}`
							: `last backed up ${formatTime(at, WHEN)}`
			} · ${sessions === 1 ? "1 session" : `${sessions} sessions`}`,
		restoreUnnamed: "A Pi",
		restoreBack: "Back",
		restoreDone: "Restoring your Pi… This page reloads once it's ready.",
		radiusSignedOut: "This Pi is not signed in to Radius now.",
		radiusOtherOrganization: "This Pi is signed in to another Radius organization than the one its backups are in.",
		noTargetType: (type: string) => `There is no backup target of type ${type} here.`,
		badTargetSettings: (reason: string) => `These settings do not fit the backup target: ${reason}`,
		machineUnavailable: "The machine of this folder is not reachable now.",
		folderMissing: (path: string) => `The folder ${path} is not there now (a drive or share not connected?).`,
		notAFolder: (path: string) => `${path} is not a folder.`,
		noAccess: (path: string) => `Pi may not write in ${path}.`,
		notAbsolute: (path: string) => `${path} is not a full path: start it at the top of the machine's file system.`,
		insidePiData: "A backup may not go inside Pi's own data folder.",
		noTarget: "Choose where backups go first.",
		notNewPi: "This Pi is not new: a restore would replace what is in it.",
		noBackupThere: (device: string) => `There is no backup of ${device} here.`,
		restoring: "A restore is already under way.",
	},
});
