// The backup plugin's kind and contracts (target §19; ERNDL-1269). Each store (the server's, and one per session)
// uploads its outbox to a backup target.
//
// Who uses which:
// - the owner (and whom they give Manage): the one thing of `BackupKind` in Pi (whether the Pi is backed up, where
//   backups go, and an overview; its Settings part embeds anywhere:
//   `<ThingPart workspace={pi} thing={backup} part="Settings" />`) and `BackupsList` (the sessions in one state);
// - a session's worker: `SessionBackup` (whether to back up its store, and where its backup stands).
//
// What is stored: a session's row keeps only its state (`BackupState`) and changes only when that state changes.
// Everything that changes on every upload stays in the server's memory: whether an upload is running, the last
// commit uploaded, and the server store's own status. Why: the server's store is backed up too, so every write to it
// starts another upload. Data only: every facet imports it, and `/v1` promises `BackupKind`.

import {
	arr,
	type Brand,
	bool,
	bytes,
	EpochMs,
	type IdOf,
	int,
	listOf,
	lit,
	method,
	nul,
	num,
	obj,
	oneOf,
	opt,
	Server,
	SessionId,
	type Static,
	str,
	union,
	unknown,
	WorkspaceId,
} from "@earendil-works/p4/v1";
import { messages } from "./messages.ts";
import { backupPlugin } from "./plugin.ts";

// The plugin's message catalog, for translations (`translations-de`).
export { messages } from "./messages.ts";

/** A backup target's own id: made when the owner chooses a target of another place (`store.ts`'s `setTarget`). */
export type BackupTargetId = Brand<string, "pi.backup.target">;
export const BackupTargetId = str<BackupTargetId>();

/** A Pi server's device id, as its backup slots name it: made once per installation (`device.ts`). */
export type DeviceId = Brand<string, "pi.backup.device">;
export const DeviceId = str<DeviceId>();

/** An upload's id, a slot's body under way: made by `begin` (`uploads.ts`). */
export type UploadId = Brand<string, "pi.backup.upload">;
export const UploadId = str<UploadId>();

/**
 * Where a store's backup stands. A session's row stores it in a `json` column of this schema (`store.ts`), so a change
 * here (a new reason) changes that table.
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
	obj({ kind: lit("retrying"), error: str() }),
	obj({ kind: lit("paused"), reason: oneOf("off", "no_target") }),
	obj({
		kind: lit("stopped"),
		reason: oneOf("diverged", "behind", "refused", "invalid_target", "catch_up_failed"),
		error: str(),
	}),
]);

/** Where a store's backup stands. */
export type BackupState = Static<typeof BackupState>;

/**
 * What an uploader reports: the state, or `uploading` while an upload runs; the last commit uploaded (missing before
 * the first upload); and the time.
 *
 * `uploading` is added here and not to `BackupState` so it can never be stored: it would mean a write on every upload.
 */
export const BackupStatus = obj({
	state: union([BackupState, obj({ kind: lit("uploading") })]),
	syncedHead: opt(num()),
	reportedAt: EpochMs,
});

/** What an uploader reports. */
export type BackupStatus = Static<typeof BackupStatus>;

/** The kind of a state a session's row stores: every `BackupState` kind. */
export const StateKind = oneOf("synced", "retrying", "paused", "stopped");

/** The kind of a state a session's row stores. */
export type StateKind = Static<typeof StateKind>;

/** How many sessions are in each state (`store.ts` keeps it in a document of this schema). */
export const Counts = obj({ synced: num(), retrying: num(), paused: num(), stopped: num() });

/** How many sessions are in each state. */
export type Counts = Static<typeof Counts>;

/** One row of the owner's list: the session, its state, and since when. */
export const SessionBackupRow = obj({ session: SessionId, state: BackupState, changedAt: EpochMs });

/** One row of the owner's list. */
export type SessionBackupRow = Static<typeof SessionBackupRow>;

/**
 * Where backups go, as the owner chose it: a target type (`BackupTargets` in `targets.ts`: `folder`, `radius`, …)
 * and its settings, of that type's schema.
 */
export const TargetChoice = obj({ type: str({ min: 1, max: 100 }), settings: unknown() });

/** Where backups go, as the owner chose it. */
export type TargetChoice = Static<typeof TargetChoice>;

/** A Pi's backup at a target: its device, and the name of the machine it ran on (`null` when it gave none). */
export const PiBackup = obj({ device: str(), name: union([str(), nul()]) });

/** A Pi's backup at a target. */
export type PiBackup = Static<typeof PiBackup>;

/**
 * The chosen target with its id: made when the owner chooses a target, kept while they edit its settings (the same
 * target type), new for another target type. A session's upload bookmark is kept per target id, so an edited target
 * resumes where its sessions were and another target starts from a full copy.
 */
export const ChosenTarget = obj({ target: BackupTargetId, type: str(), settings: unknown() });

/** The chosen target with its id. */
export type ChosenTarget = Static<typeof ChosenTarget>;

/**
 * The backup, the one thing of its kind in Pi (made by the plugin, fixed there: nobody deletes or moves it): the
 * overview and choices of the Pi's backup. Whether the Pi is backed up (every session and the server's own store: whole
 * or not at all), where backups go (`null` until chosen), the server store's status (`null` until it first reports),
 * and how many sessions are in each state. Manage gives all of it, to people only, at Admin: the owner holds it (their
 * Admin row at Pi) until they give someone Admin on it in Share. The data is the plugin's, Pi-wide, not the thing's.
 */
export const BackupKind = backupPlugin.thing("backup", {
	version: 1,
	seed: { name: "Backup", input: {} },
	input: obj({}),
	state: {
		enabled: bool(),
		target: union([ChosenTarget, nul()]),
		server: union([BackupStatus, nul()]),
		counts: Counts,
	},
	methods: {
		/** Turns the Pi's backup on or off. */
		setEnabled: method(bool()),
		/**
		 * Sets where backups go, or `null` for nowhere. A choice is checked against its target type's settings and opened
		 * once: one that does not open now is refused with why (the folder not there, the machine not reachable).
		 */
		setTarget: method(union([TargetChoice, nul()])),
		/** Whether this Pi is new: no session anywhere. Only a new Pi is restored. */
		isNew: method(obj({}), bool()),
		/** The Pis' backups in the target `choice` (a folder the owner names), by device: what a restore offers. */
		backupsIn: method(TargetChoice, arr(PiBackup)),
		/**
		 * Makes this new Pi device `device`'s Pi from its backup in the target `target`: refused when this Pi is not new,
		 * when a restore is under way, or when the target holds no backup of that device or does not open. Answered once
		 * the restore is staged; the server then restarts into it.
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

/** The backup's id: the one thing of `BackupKind` in Pi. */
export type BackupId = IdOf<typeof BackupKind>;
export const BackupId = str<BackupId>();

/**
 * The sessions in state `state`, the longest in it first. One list per screen and state (`screen` is the screen's
 * id). `more` loads the next page. For a holder of Manage on the backup thing `backup` held in `workspace` (one tick
 * decides the overview and its lists).
 */
export const BackupsList = backupPlugin.remote("list", {
	version: 1,
	params: { workspace: WorkspaceId, backup: BackupId, screen: str(), state: StateKind },
	hostAddress: () => Server(),
	// Admitted while the caller's answer on the backup thing gives Manage (`server.ts`).
	admission: obj({}),
	state: { list: listOf(SessionBackupRow) },
	methods: { more: method() },
});

/** At most this much of a slot's body crosses in one `append`. */
export const CHUNK_BYTES = 1024 * 1024;

/** What creating a slot answered (Chord's `PutBatchResult`). */
export const PutResult = union([
	obj({ type: lit("created") }),
	obj({ type: lit("exists"), to: int(), device: DeviceId }),
	obj({ type: lit("not_head"), head: int() }),
	obj({ type: lit("refused"), reason: oneOf("content_mismatch", "next_id_regression", "protocol_too_old") }),
]);

/** What creating a slot answered (see `PutResult`). */
export type PutResult = Static<typeof PutResult>;

/** `begin`'s answer: an upload to send the body to, or the slot's result when the target wants no body. */
export const Begun = union([
	obj({ kind: lit("upload"), upload: UploadId }),
	obj({ kind: lit("result"), result: PutResult }),
]);

/** `begin`'s answer. */
export type Begun = Static<typeof Begun>;

/**
 * A copy's id: a session continued on two Pis diverges, and the one finding the target's history is not its own uploads
 * its whole store as a copy, under the name `<session>.<copy>` (`copyName`), like a conflicted copy.
 */
export type CopyId = Brand<string, "pi.backup.copy">;
export const CopyId = str<CopyId>({ pattern: "^[0-9a-f]{8}$" });

/** Where a copy came from, as the target keeps it in the copy's metadata. */
export const CopyMeta = obj({ copyOf: str(), reason: oneOf("diverged"), from: str(), at: str() });

/** What the target keeps of a copy. */
export type CopyMeta = Static<typeof CopyMeta>;

/** The name at the target of the store named `name` (a session's id, or the server's), or of its copy `copy`. */
export function copyName(name: string, copy: CopyId | undefined): string {
	return copy === undefined ? name : `${name}.${copy}`;
}

// Why an upload did not begin, as a `PluginError`'s code (its details hold `{ message }`, what the owner reads).

/** No target chosen. */
export const NO_TARGET = backupPlugin.id("no-target");

/** A deleted session's worker asked to upload (`begin`): its backup is deleted, and nothing may bring it back. */
export const SESSION_GONE = backupPlugin.id("session-gone");

/** The target is not reachable now (retried by itself). */
export const UNREACHABLE = backupPlugin.id("unreachable");

/** The target is unusable until the owner changes it. */
export const INVALID_TARGET = backupPlugin.id("invalid-target");

/**
 * For a session's worker, about its own session (the session comes from the worker's identity, not from params).
 * `enabled` says whether to back up the store: whether the Pi is backed up. The worker turns the store's outbox on once
 * it is. `device` is this Pi server's device id, the one its slots carry (`device.ts`); `target` the
 * chosen target's id, `null` while none is chosen: the worker keeps its upload bookmark per target id. `report` tells
 * the server where the backup stands, with the target an uploader's status is for (missing when none uploads): a
 * session `synced` with the current target is caught up (`catch-up.ts`).
 *
 * Uploads: a slot's body streams through the server to the target as it arrives. `begin` opens the target
 * (checked again at every upload) and asks for the slot: the result when the target wants no body, else an upload;
 * refused with `NO_TARGET`, `UNREACHABLE` or `INVALID_TARGET`. `append` sends the body's chunks in order, each taken by
 * the target before it answers; `finish` ends the body and answers the result; `abort` drops the upload. One upload at
 * a time per session; one a worker stops sending to is dropped.
 *
 * Copies: `begin`'s `copy` uploads to the session's copy instead (`copyName`); `describe` writes the copy's
 * metadata at the target, what it is a copy of and from which Pi server filled in by the server, never the worker.
 */
export const SessionBackup = backupPlugin.remote("session", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	// A session's worker only (`server.ts`): its admission carries the worker's session.
	admission: obj({ session: SessionId }),
	state: { enabled: bool(), device: DeviceId, target: union([BackupTargetId, nul()]) },
	methods: {
		report: method(obj({ status: BackupStatus, target: opt(BackupTargetId) })),
		begin: method(obj({ after: int(), to: int(), archive: opt(bool()), copy: opt(CopyId) }), Begun),
		describe: method(obj({ copy: CopyId, at: str() })),
		append: method(obj({ upload: UploadId, bytes: bytes({ max: CHUNK_BYTES }) })),
		finish: method(obj({ upload: UploadId }), PutResult),
		abort: method(obj({ upload: UploadId })),
	},
});
