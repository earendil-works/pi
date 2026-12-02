// The backup plugin's contracts. Each store (the server's, and one per session) uploads its outbox to a backup target.
//
// Who uses which contract:
// - the owner: `Backups` (whether sessions are backed up by default, where backups go, and an overview) and
//   `BackupsList` (the sessions in one state);
// - a session's worker: `SessionBackup` (whether to back up its store, and where its backup stands).
//
// What is stored: a session's row keeps only its state (`BackupState`) and changes only when that state changes.
// Everything that changes on every upload stays in the server's memory: whether an upload is running, the last
// commit uploaded, and the server store's own status. Why: the server's store is backed up too, so every write to it
// starts another upload.

import {
	bool,
	bytes,
	int,
	listOf,
	lit,
	method,
	nul,
	num,
	obj,
	oneOf,
	opt,
	remote,
	Server,
	type Static,
	str,
	union,
	unknown,
} from "@earendil-works/p3/v1";

/**
 * Where a store's backup stands. A session's row stores it as `store.ts`'s own frozen copy (`StoredState`), so a change
 * here (a new reason) also needs a new version there; the type check at the store's door says so.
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
	at: num(),
});

/** What an uploader reports. */
export type BackupStatus = Static<typeof BackupStatus>;

/** The kind of a state a session's row stores: every `BackupState` kind. */
export const StateKind = oneOf("synced", "retrying", "paused", "stopped");

/** The kind of a state a session's row stores. */
export type StateKind = Static<typeof StateKind>;

/** How many sessions are in each state, stored as `store.ts`'s own frozen copy (`StoredCounts`), as `BackupState`. */
export const Counts = obj({ synced: num(), retrying: num(), paused: num(), stopped: num() });

/** How many sessions are in each state. */
export type Counts = Static<typeof Counts>;

/** One row of the owner's list: the session, its state, and since when. */
export const SessionBackupRow = obj({ session: str(), state: BackupState, since: num() });

/** One row of the owner's list. */
export type SessionBackupRow = Static<typeof SessionBackupRow>;

/**
 * Where backups go, as the owner chose it: a target type (`BackupTargets` in `targets.ts`: `folder`, `radius`, …)
 * and its settings, of that type's schema.
 */
export const TargetChoice = obj({ type: str({ min: 1, max: 100 }), settings: unknown() });

/** Where backups go, as the owner chose it. */
export type TargetChoice = Static<typeof TargetChoice>;

/**
 * The chosen target with its id: made when the owner chooses a target, kept while they edit its settings (the same
 * target type), new for another target type. A session's upload bookmark is kept per target id, so an edited target
 * resumes where its sessions were and another target starts from a full copy.
 */
export const ChosenTarget = obj({ id: str(), type: str(), settings: unknown() });

/** The chosen target with its id. */
export type ChosenTarget = Static<typeof ChosenTarget>;

/**
 * The owner's overview: whether sessions are backed up by default, where backups go (`null` until chosen), the server
 * store's status (`null` until it first reports), and how many sessions are in each state.
 *
 * The default applies to every session that has no choice of its own. A session's own choice (on or off) stays when the
 * default changes.
 */
export const Backups = remote("backup.backups", {
	// Version 2: where backups go (`target`, `setTarget`). Version 3: `target` carries its id.
	version: 3,
	params: {},
	hostAddress: () => Server(),
	// The owners' only: admitted by the things plugin's `admitOwner`.
	admission: obj({}),
	state: {
		defaultEnabled: bool(),
		target: union([ChosenTarget, nul()]),
		server: union([BackupStatus, nul()]),
		counts: Counts,
	},
	methods: {
		/** Sets whether sessions without a choice of their own are backed up. */
		setDefault: method(bool()),
		/** Sets session `session`'s own choice: on, off, or `null` to follow the default again. */
		setSession: method(obj({ session: str(), enabled: union([bool(), nul()]) })),
		/**
		 * Sets where backups go, or `null` for nowhere. A choice is checked against its target type's settings and opened
		 * once: one that does not open now is refused with why (the folder not there, the machine not reachable).
		 */
		setTarget: method(union([TargetChoice, nul()])),
	},
});

/**
 * The sessions in state `state`, the longest in it first. One list per screen and state (`view` is the screen's id).
 * `more` loads the next page. The owner's only.
 */
export const BackupsList = remote("backup.list", {
	// Version 2: `stopped`'s `catch_up_failed`.
	version: 2,
	params: { view: str(), state: StateKind },
	hostAddress: () => Server(),
	admission: obj({}),
	state: { list: listOf(SessionBackupRow) },
	methods: { more: method() },
});

/** At most this much of a slot's body crosses in one `append`. */
export const CHUNK_BYTES = 1024 * 1024;

/** What creating a slot answered (Chord's `PutBatchResult`). */
export const PutResult = union([
	obj({ type: lit("created") }),
	obj({ type: lit("exists"), to: int(), device: str() }),
	obj({ type: lit("not_head"), head: int() }),
	obj({ type: lit("refused"), reason: oneOf("content_mismatch", "next_id_regression", "protocol_too_old") }),
]);

/** `begin`'s answer: an upload to send the body to, or the slot's result when the target wants no body. */
export const Begun = union([
	obj({ kind: lit("upload"), upload: str() }),
	obj({ kind: lit("result"), result: PutResult }),
]);

/** `begin`'s answer. */
export type Begun = Static<typeof Begun>;

/**
 * Why an upload did not begin, as a `PluginError`'s code (its details hold `{ message }`, what the owner reads): no
 * target chosen; the target not reachable now (retried by itself); the target unusable until the owner changes it.
 */
/**
 * A copy's id: a session continued on two Pis diverges, and the one finding the target's history is not its own uploads
 * its whole store as a copy, under the name `<session>.<copy>` (`copyName`), like a conflicted copy.
 */
export const CopyId = str({ pattern: "^[0-9a-f]{8}$" });

/** Where a copy came from, as the target keeps it in the copy's metadata. */
export const CopyMeta = obj({ copyOf: str(), reason: oneOf("diverged"), from: str(), at: str() });

/** What the target keeps of a copy. */
export type CopyMeta = Static<typeof CopyMeta>;

/** The name at the target of session `session`'s store, or of its copy `copy`. */
export function copyName(session: string, copy: string | undefined): string {
	return copy === undefined ? session : `${session}.${copy}`;
}

export const NO_TARGET = "backup.noTarget";
export const UNREACHABLE = "backup.unreachable";
export const INVALID_TARGET = "backup.invalidTarget";

/**
 * For a session's worker, about its own session (the session comes from the worker's identity, not from params).
 * `enabled` says whether to back up the store: the session's own choice, else the default. The worker turns the store's
 * outbox on or off to match. `device` is this Pi server's device id, the one its slots carry (`device.ts`); `target` the
 * chosen target's id, `null` while none is chosen: the worker keeps its upload bookmark per target id. `report` tells
 * the server where the backup stands, with the target an uploader's status is for (missing when none uploads): a
 * session `synced` with the current target is caught up (`catch-up.ts`).
 *
 * Uploads (version 2): a slot's body streams through the server to the target as it arrives. `begin` opens the target
 * (checked again at every upload) and asks for the slot: the result when the target wants no body, else an upload;
 * refused with `NO_TARGET`, `UNREACHABLE` or `INVALID_TARGET`. `append` sends the body's chunks in order, each taken by
 * the target before it answers; `finish` ends the body and answers the result; `abort` drops the upload. One upload at
 * a time per session; one a worker stops sending to is dropped.
 *
 * Copies (version 4): `begin`'s `copy` uploads to the session's copy instead (`copyName`); `describe` writes the copy's
 * metadata at the target, what it is a copy of and from which Pi server filled in by the server, never the worker.
 */
export const SessionBackup = remote("backup.session", {
	// Version 3: `device` and `target`, what the worker's uploader names its slots and bookmarks by. Version 4: copies.
	// Version 5: `report`'s `target`; `stopped`'s `catch_up_failed`.
	version: 5,
	params: {},
	hostAddress: () => Server(),
	state: { enabled: bool(), device: str(), target: union([str(), nul()]) },
	methods: {
		report: method(obj({ status: BackupStatus, target: opt(str()) })),
		begin: method(obj({ after: int(), to: int(), archive: opt(bool()), copy: opt(CopyId) }), Begun),
		describe: method(obj({ copy: CopyId, at: str() })),
		append: method(obj({ upload: str(), bytes: bytes({ max: CHUNK_BYTES }) })),
		finish: method(obj({ upload: str() }), PutResult),
		abort: method(obj({ upload: str() })),
	},
});
