// The backup plugin's own names, which its facets share: not its public API (its contract files), so no other plugin
// imports them.

import {
	type Brand,
	bool,
	bytes,
	EpochMs,
	int,
	listOf,
	lit,
	method,
	nul,
	obj,
	oneOf,
	opt,
	Server,
	SessionId,
	type Static,
	str,
	union,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { BackupId, BackupState, BackupStatus, BackupTargetId } from "./contract.ts";
import { backupPlugin } from "./plugin.ts";

/** A Pi server's device id, as its backup slots name it: made once per installation (`device.ts`). */
export type DeviceId = Brand<string, "pi.backup.device">;

export const DeviceId = str<DeviceId>();

/** An upload's id, a slot's body under way: made by `begin` (`uploads.ts`). */
export type UploadId = Brand<string, "pi.backup.upload">;

export const UploadId = str<UploadId>();

/** The kind of a state a session's row stores: every `BackupState` kind. */
export const StateKind = oneOf("synced", "retrying", "paused", "stopped");

/** The kind of a state a session's row stores. */
export type StateKind = Static<typeof StateKind>;

/** One row of the owner's list: the session, its state, and since when. */
export const SessionBackupRow = obj({ session: SessionId, state: BackupState, changedAt: EpochMs });

/** One row of the owner's list. */
export type SessionBackupRow = Static<typeof SessionBackupRow>;

/**
 * The sessions in state `state` at target `target` (the chosen one, as the backup thing's `target` names it), the
 * longest in it first. One list per screen, target and state (`screen` is the screen's id). `more` loads the next page.
 * For a holder of Manage on the backup thing `backup` held in `workspace` (one tick decides the overview and its
 * lists).
 */
export const BackupsList = backupPlugin.remote("list", {
	// 2: a target's sessions (`target`), a state's problem (`BackupState` version 2).
	version: 2,
	params: { workspace: WorkspaceId, backup: BackupId, screen: str(), target: BackupTargetId, state: StateKind },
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
 * Backup is off, a lock on it is being applied, or the target changed while the upload waited: nothing begins (the
 * worker's own switch follows soon; until then retried).
 */
export const BACKUP_PAUSED = backupPlugin.id("paused");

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
	// 2: a report's state says why as a problem (`BackupState` version 2).
	version: 2,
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
