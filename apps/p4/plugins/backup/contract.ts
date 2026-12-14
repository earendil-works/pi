// The backup plugin's contract (`@earendil-works/p4/v1/backup`, target §19): the one backup thing in Pi (`BackupKind`:
// whether the Pi is backed up, where backups go, an overview; its Settings part embeds in any app's settings screen:
// `<ThingPart workspace={pi} thing={backup} part="Settings" />`), its state and the targets it offers. Each store (the
// server's, one per session) uploads its outbox to the backup target. A session's row keeps only its state
// (`BackupState`) and changes only when that state changes: what changes on every upload stays in the server's memory,
// since the server's store is backed up too and every write to it would start another upload. The session stores'
// backup object and the uploads' wire shapes are the plugin's own (`own.ts`).

import {
	arr,
	type Brand,
	bool,
	EpochMs,
	type IdOf,
	int,
	lit,
	method,
	nul,
	num,
	obj,
	oneOf,
	opt,
	Problem,
	type Static,
	str,
	union,
	unknown,
	whileFollowed,
} from "@earendil-works/p4/v1";
import { messages } from "./messages.ts";
import { backupPlugin } from "./plugin.ts";

// The plugin's message catalog, for translations (`translations-de`).
export { messages } from "./messages.ts";

/** A backup target's own id: made when the owner chooses a target of another place (`store.ts`'s `setTarget`). */
export type BackupTargetId = Brand<string, "pi.backup.target">;
export const BackupTargetId = str<BackupTargetId>();

/**
 * Where a store's backup stands, version 2 (version 1 said why as an English sentence; `store.ts` migrates it). A
 * session's row stores it in a `json` column of this schema (`store.ts`), so a change here (a new reason) is a new
 * version of that column. Why it retries or stopped is a problem: the plugin's message, translated on the page, and
 * what the target, the network or the store said as details.
 * - `synced`: everything is uploaded.
 * - `retrying`: the last upload failed; it is retried by itself.
 * - `paused`: nothing broke, uploads wait. `off`: backup is off; the outbox keeps the commits, so turning it on again
 *   uploads only those. `no_target`: the owner has not chosen where backups go.
 * - `stopped`: uploads stopped and need the owner. `diverged`: another Pi continued the session first. `behind`: the
 *   store lost commits that were already uploaded. `refused`: the target refused an upload for good. `invalid_target`:
 *   the target cannot work until the owner changes it (a file where the folder was, no access). `catch_up_failed`: the
 *   server could not catch the session up for 7 days (`catch-up.ts`): its worker did not start, settle or upload;
 *   opening the session tries again.
 */
export const BackupState = union([
	obj({ kind: lit("synced") }),
	obj({ kind: lit("retrying"), problem: Problem }),
	obj({ kind: lit("paused"), reason: oneOf("off", "no_target") }),
	obj({
		kind: lit("stopped"),
		reason: oneOf("diverged", "behind", "refused", "invalid_target", "catch_up_failed"),
		problem: Problem,
	}),
]);

/** Where a store's backup stands. */
export type BackupState = Static<typeof BackupState>;

/** Where a store's backup stands now: its state, or `uploading` while an upload runs. */
export const BackupNow = union([BackupState, obj({ kind: lit("uploading") })]);

/** Where a store's backup stands now. */
export type BackupNow = Static<typeof BackupNow>;

/**
 * What an uploader reports: the state, or `uploading` while an upload runs; the last commit uploaded (missing before
 * the first upload); and the time.
 *
 * `uploading` is added here and not to `BackupState` so it can never be stored: it would mean a write on every upload.
 */
export const BackupStatus = obj({ state: BackupNow, syncedHead: opt(num()), reportedAt: EpochMs });

/** What an uploader reports. */
export type BackupStatus = Static<typeof BackupStatus>;

/**
 * What an uploader reported in version 1 of the backup thing: why it retries or stopped as an English sentence
 * (`error`), which reached the owner untranslated and without the target's own reason.
 */
const BackupStatusV1 = obj({
	state: union([
		obj({ kind: lit("synced") }),
		obj({ kind: lit("retrying"), error: str() }),
		obj({ kind: lit("paused"), reason: oneOf("off", "no_target") }),
		obj({
			kind: lit("stopped"),
			reason: oneOf("diverged", "behind", "refused", "invalid_target", "catch_up_failed"),
			error: str(),
		}),
		obj({ kind: lit("uploading") }),
	]),
	syncedHead: opt(num()),
	reportedAt: EpochMs,
});

/** How many sessions are in each state (`store.ts` keeps it in a document of this schema). */
export const Counts = obj({ synced: num(), retrying: num(), paused: num(), stopped: num() });

/** How many sessions are in each state. */
export type Counts = Static<typeof Counts>;

/**
 * Where backups go, as the owner chose it: a target type (`BackupTargets` in `targets.ts`: `folder`, `radius`, …)
 * and its settings, of that type's schema.
 */
export const TargetChoice = obj({ type: str({ min: 1, max: 100 }), settings: unknown() });

/** Where backups go, as the owner chose it. */
export type TargetChoice = Static<typeof TargetChoice>;

/**
 * A Pi's backup at a target, as its owner tells it from the others: the name of the machine it ran on (`null` when it
 * gave none), when it last backed up (`null` when the target kept no time for it: slots from before it did), how many
 * sessions a restore of it takes, and its device, which a restore names.
 */
export const PiBackup = obj({
	device: str(),
	name: union([str(), nul()]),
	backedUpAt: union([EpochMs, nul()]),
	sessions: int({ min: 0 }),
});

/** A Pi's backup at a target. */
export type PiBackup = Static<typeof PiBackup>;

/** A Pi's backup at a target as version 1 of the backup thing answered it: its device and its machine's name. */
const PiBackupV1 = obj({ device: str(), name: union([str(), nul()]) });

/**
 * The chosen target with its id: made when the owner chooses a target, kept only when a new choice is the same place
 * (the same target type, and its type's `samePlace` says the settings name the same place), new for any other place,
 * also of the same type (another folder). A session's upload bookmark and its state are kept per target id, so the
 * same place saved again resumes where its sessions were and another place starts from a full copy.
 */
export const ChosenTarget = obj({ target: BackupTargetId, type: str(), settings: unknown() });

/** The chosen target with its id. */
export type ChosenTarget = Static<typeof ChosenTarget>;

/**
 * The backup, version 1: the one thing of its kind in Pi (made by the plugin, fixed there: nobody deletes or moves it): the
 * overview and choices of the Pi's backup. Whether the Pi is backed up (every session and the server's own store: whole
 * or not at all), where backups go (`null` until chosen), the server store's status (`null` until it first reports),
 * and how many sessions are in each state. Manage gives all of it, to people only, at Admin: the owner holds it (their
 * Admin row at Pi) until they give someone Admin on it in Share. The data is the plugin's, Pi-wide, not the thing's.
 */
const BackupKindV1 = backupPlugin.thing("backup", {
	version: 1,
	seed: { name: "Backup", input: {} },
	input: obj({}),
	state: {
		enabled: bool(),
		target: union([ChosenTarget, nul()]),
		server: union([BackupStatusV1, nul()]),
		counts: Counts,
	},
	methods: {
		/** Turns the Pi's backup on or off. */
		setEnabled: method(bool()),
		/**
		 * Sets where backups go, or `null` for nowhere. A choice is checked against its target type's settings and
		 * opened once: one that does not open now is refused with why (the folder not there, the machine not
		 * reachable).
		 */
		setTarget: method(union([TargetChoice, nul()])),
		/** Whether this Pi is new: no session anywhere. Only a new Pi is restored. */
		isNew: method(obj({}), bool()),
		/** The Pis' backups in the target `choice` (a folder the owner names), by device: what a restore offers. */
		backupsIn: method(TargetChoice, arr(PiBackupV1)),
		/**
		 * Makes this new Pi device `device`'s Pi from its backup in the target `target`: refused when this Pi is not
		 * new, when a restore is under way, or when the target holds no backup of that device or does not open.
		 * Answered once the restore is staged; the server then restarts into it.
		 */
		restore: method(obj({ target: TargetChoice, device: str() })),
	},
	ticks: {
		manage: {
			label: messages.message("tickManage"),
			for: "people",
			gives: ["enabled", "target", "server", "counts", "setEnabled", "setTarget", "isNew", "backupsIn", "restore"],
		},
	},
});

/**
 * The backup thing (see version 1 above), version 2: `backupsIn` tells each Pi's backup by when it last backed up and
 * how many sessions it held (`PiBackup`), newest first. Version 1's holders are refused (a page from before reloads).
 */
const BackupKindV2 = BackupKindV1.evolve((e) => e.result("backupsIn", arr(PiBackup)));

/**
 * The backup thing (see versions 1 and 2 above), version 3: `server` is only where the server store's backup stands
 * (`BackupNow`, `null` until it first reports for the chosen target), not each upload's bookkeeping (its last commit
 * and time), and is followed only while a reader watches it (`whileFollowed`): a holder that reads none of it, as
 * Home's restore card, gets no frame per upload. A state says why it retries or stopped as a problem (`BackupState`
 * version 2). Version 2's holders are refused (a page from before reloads).
 */
const BackupKindV3 = BackupKindV2.evolve((e) => e.state("server", whileFollowed(union([BackupNow, nul()]))));

/**
 * How a restore of this Pi stands (`BackupKind.restoring`): none under way (`idle`); pulling the backup, with how many
 * of the sessions the target holds were looked at (`total` is 0 until its server store is in); staged, the server
 * restarting into it; failed (or stopped), with why, the Pi still new; or stuck: it failed once its mark may have been
 * written and the mark couldn't be removed, so the Pi stays held and its next start may become the restored Pi (kept
 * with the things layer's gate, `Things.stuckRestore`, so it shows after a reload of the plugin too). Nothing else runs
 * meanwhile: the things layer takes no change from the restore's start to its restart or its end
 * (`Things.beginRestore`).
 */
export const RestoreProgress = union([
	obj({ kind: lit("idle") }),
	obj({ kind: lit("pulling"), done: int({ min: 0 }), total: int({ min: 0 }) }),
	obj({ kind: lit("staged") }),
	obj({ kind: lit("failed"), problem: Problem }),
	obj({ kind: lit("stuck"), problem: Problem }),
]);

/** How a restore of this Pi stands (see `RestoreProgress`). */
export type RestoreProgress = Static<typeof RestoreProgress>;

/**
 * The backup thing (see versions 1 to 3 above), version 4: how a restore stands (`restoring`, followed only while
 * read), and its cancel (`cancelRestore`: a restore still pulling stops, drops what it staged and lets the Pi take
 * changes again; refused once staged, the restart under way). Version 3's holders are refused (a page from before
 * reloads).
 */
const BackupKindV4 = BackupKindV3.evolve((e) =>
	e
		.addState("restoring", whileFollowed(RestoreProgress))
		.addMethod("cancelRestore", obj({}), nul())
		.changeTick("manage", {
			gives: [
				"enabled",
				"target",
				"server",
				"counts",
				"restoring",
				"setEnabled",
				"setTarget",
				"isNew",
				"backupsIn",
				"restore",
				"cancelRestore",
			],
		}),
);

/**
 * The backup thing (see versions 1 to 4 above), version 5: `restore` takes the old Pi's recovery key (`key`, optional),
 * which the restore checks against the backup's values and writes beside the data directory before the restart (the
 * secrets plugin's `stageRecoveryKey`): the restored Pi keeps its logins; a key that opens none refuses the restore,
 * nothing staged. Version 4's holders are refused (a page from before reloads).
 */
export const BackupKind = BackupKindV4.evolve((e) =>
	e.args("restore", obj({ target: TargetChoice, device: str(), key: opt(str({ max: 200 })) })),
);

/** The backup's id: the one thing of `BackupKind` in Pi. */
export type BackupId = IdOf<typeof BackupKind>;
export const BackupId = str<BackupId>();
