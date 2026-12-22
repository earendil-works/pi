// The backup plugin's texts people see.

import { formatNumber, formatTime, type MessageData } from "@earendil-works/pi-roam/v1";
import { backupPlugin } from "./plugin.ts";

/** How a time shows (a state's start, a backup's last one): one options object, so one formatter per language. */
const WHEN: Intl.DateTimeFormatOptions = { dateStyle: "medium", timeStyle: "short" };

/** How the time of day shows, today and yesterday. */
const CLOCK: Intl.DateTimeFormatOptions = { timeStyle: "short" };

/** The backup plugin's messages, by key. */
export const messages = backupPlugin.messages({
	en: {
		kindTitle: "Backup",
		tickManage: "Manage",
		enabled: "Back up this Pi",
		// Under the switch while backups are off: they can't be turned on yet.
		enabledSoon: "Coming soon: backups can't be turned on yet.",
		where: "Where backups go",
		saveRecoveryKey: "Save your recovery key somewhere safe; you'll need it to restore your logins.",
		newPlace: "Choosing another folder or machine starts a new backup, and every session is uploaded to it in full.",
		chooseTarget: "Choose",
		otherTarget: (type: string) => `A target of type ${type}`,
		clear: "Clear",
		notYet: "Not backed up yet",
		sessions: "Sessions",
		// A state's label over the count of sessions in it, and the title of the sheet listing them (plural sessions).
		sessionsSynced: "Backed up",
		sessionsRetrying: "Retrying",
		sessionsPaused: "Paused",
		sessionsStopped: "Stopped",
		// The count beside each of those labels: a message, so it is formatted in the page's language.
		stateCount: (count: number) => formatNumber(count),
		// One session's state, under its name in that sheet.
		sessionSynced: "Backed up",
		sessionStoppedWhy: (error: string) => `Stopped: ${error}`,
		// This Pi's own state, under the backup's name.
		piSynced: "Backed up",
		piStoppedWhy: (error: string) => `Stopped: ${error}`,
		uploading: "Uploading",
		// A session's or this Pi's state (one text for either subject).
		retryingWhy: (error: string) => `Retrying: ${error}`,
		pausedOff: "Paused: backup is off",
		pausedNoTarget: "Paused until you choose where backups go",
		since: (at: number) => `Since ${formatTime(at, WHEN)}`,
		more: "More sessions",
		aSession: "A session",
		noSession: "This session doesn't exist any more.",
		// A pick of where backups go that a newer one overtook (the newer one is saved).
		targetSuperseded: "A newer choice of where backups go was saved.",
		// A backup value from the config files not pushed (`backup-policy.ts`), value-free.
		policyWaitsForTarget: "Backup stays off until its target is valid.",
		policyNameOrganization:
			"Add the organization to the Radius target. In a file, it must say whose account to back up to.",
		policyTargetFailed: "Couldn't open the backup target.",
		policyMachineByKey: 'Name the folder\'s machine by key: { "thing": "<kind>:<key>" }.',
		folder: "A folder",
		radius: "Your Radius account",
		useRadius: "Back up to your Radius account",
		radiusSetup: "Sign in under Global → Radius connection to back up here.",
		radiusOwner: "An owner must sign in under Global → Radius connection to back up here.",
		restoreWhy: "Restore a Pi from its backup",
		restoreFolder: "A folder",
		restoreOnMachine:
			"Choose the backup folder on one of this Pi's machines. If its machine isn't listed, add it first.",
		restoreOnlyThisDevice:
			"Only this device is connected. If the backup is on another computer, add it first with Add a machine.",
		restoreMachineReady: "Ready",
		restoreMachineUnavailable: "Unavailable",
		restoreAddMachine: "Add a machine",
		restoreWhose: "Which Pi do you want to restore?",
		restoreNone: "The folder or account you chose holds no Pi backups.",
		/** Below the machine: when it last backed up (`days` before today, in the reader's zone) and its sessions. */
		restoreDetails: (at: number | null, days: number, sessions: number) =>
			`${
				at === null
					? "Last backup not known"
					: days <= 0
						? `Last backed up today ${formatTime(at, CLOCK)}`
						: days === 1
							? `Last backed up yesterday ${formatTime(at, CLOCK)}`
							: `Last backed up ${formatTime(at, WHEN)}`
			} · ${sessions === 1 ? "1 session" : `${formatNumber(sessions)} sessions`}`,
		restoreUnnamed: "A Pi",
		restoreKey: "Recovery key",
		restoreKeyNote:
			"Optional. Enter the old Pi's recovery key to keep its logins. Without it, you sign in to each service again.",
		restoreKeyShow: "Show",
		restoreKeyHide: "Hide",
		restoreKeyWrong:
			"That recovery key doesn't open this backup's logins. Check it, or leave it empty to restore without them. Nothing changed.",
		restoreBack: "Back",
		restoreDone: "Restoring your Pi… This page reloads once it's ready.",
		radiusSignedOut: "This Pi isn't signed in to Radius. Sign in under Global → Radius connection.",
		radiusOtherOrganization:
			"This Pi is signed in to a different Radius organization from the one its backups are in. Sign in to that organization under Global → Radius connection.",
		noTargetType: (type: string) => `This Pi has no backup target of type ${type}.`,
		badTargetSettings: (reason: string) => `These settings don't fit the backup target: ${reason}`,
		machineUnavailable: "Can't reach the machine this folder is on. Check that it's online.",
		folderMissing: (path: string) =>
			`Can't find the folder ${path}. Check that its drive or network share is connected.`,
		notAFolder: (path: string) => `${path} isn't a folder.`,
		noAccess: (path: string) => `Pi isn't allowed to write to ${path}. Choose another folder.`,
		notAbsolute: (path: string) =>
			`${path} isn't a full path. Enter one starting with / (or a drive, such as C:\\, on Windows).`,
		insidePiData: "Choose a folder outside Pi's own data folder.",
		noTarget: "Choose where backups go first.",
		notNewPi: "This Pi already has sessions. A backup can be restored only into a new Pi.",
		noBackupThere: (device: string) => `There is no backup of ${device} here.`,
		restoring: "A restore is already under way.",
		uploadFailed: "The upload failed.",
		stoppedDiverged: "Another Pi changed this session first, so its backup no longer matches this session.",
		stoppedBehind: "The backup has changes this session no longer has.",
		stoppedRefused: "The backup target refused an upload.",
		invalidTarget: "The backup target can't be used until you change it.",
		catchUpFailed: "This session couldn't be backed up for 7 days. Open it to try again.",
		restoreCancelled: "The restore was canceled. Nothing changed.",
		restoreFailed: "The restore failed. Nothing changed. Try again.",
		restoreStaged: "The restore is done. Pi is restarting…",
		restoreReloaded: "The restore stopped because the backup plugin was reloaded. Nothing changed. Try again.",
		restoreStuck:
			"The restore failed partway and couldn't be undone. Pi takes no changes until it restarts, and it may start again as the restored Pi.",
		restorePulling: (done: number, total: number) =>
			total === 0
				? "Restoring your Pi…"
				: `Restoring your Pi… ${formatNumber(done)} of ${formatNumber(total)} sessions`,
		restoreElsewhere: "Changes made elsewhere during the restore aren't kept.",
		restoreCancel: "Cancel",
		notSupervised:
			"Pi runs in the foreground (pi-roam server), so nothing would start it again after the restore. Start it with pi-roam start, then restore.",
	},
});

/**
 * The backup's own message an error carries, if it carries one (`details.message`, as the onboarding, the targets and
 * the relay throw them with `invalid` or a `PluginError`): what the owner reads of a refusal.
 */
export function ownMessage(error: unknown): MessageData | undefined {
	// Our own errors: `details.message` is the `MessageData` they were thrown with.
	const message = (error as { details?: { message?: MessageData } } | null)?.details?.message;
	return message?.namespace === messages.namespace ? message : undefined;
}

/** The message of a stop for `reason`, when the target gave none of its own. */
export function stoppedMessage(reason: "diverged" | "behind" | "refused" | "invalid_target" | "catch_up_failed") {
	switch (reason) {
		case "diverged":
			return messages.message("stoppedDiverged");
		case "behind":
			return messages.message("stoppedBehind");
		case "refused":
			return messages.message("stoppedRefused");
		case "invalid_target":
			return messages.message("invalidTarget");
		case "catch_up_failed":
			return messages.message("catchUpFailed");
	}
}
