// The restore of a Pi (ERNDL-1160), whoever asks for it (`restorePi`: the onboarding step, a restore through a hand to
// another device, later a command): a whole Pi restored from a backup into an empty data directory, before its server
// ever starts there. The server never restores itself: its own store is open while it runs, and a session's worker may
// start with it (the waker). So whatever restores (the onboarding step of a new Pi, another Pi through a hand to the
// device that will run the new one) runs it on the machine the Pi will run on, then starts the Pi.
//
// What it restores, read from the target alone: the server store a device left (`server-<device>`, the backup's session
// index and the rest of that Pi's data), then every session whose latest slot that device wrote: a session deleted
// there is gone from the target too, one another Pi continued since is that Pi's now, and a diverged copy
// (`<session>.<id>`) is another Pi's version. Each store is pulled whole with Chord's `pullSession`; each session's
// sync state is written where its worker's uploads look for it (`backup/<target id>/`, the target's id read from the
// restored store), so its uploads go on with the same history. The server store's is not: the restored Pi gets a device
// of its own, and its server store uploads anew under that name. Logins ask to sign in again: their key stayed in the
// old machine's vault.

import { chmod, mkdir, open, readdir } from "node:fs/promises";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { type Context, sqliteBackend } from "@earendil-works/p3/v1";
import {
	FileSyncStateStore,
	openNodeSqliteDatabase,
	pullSession,
	type SessionSyncStore,
	type SyncFileSystem,
} from "@earendil-works/p3/v1/server";
import { bookmarksOf } from "./uploader.ts";

/**
 * The Pis' backups at `remote`, by device: what a restore offers to choose from (the onboarding's "which backup?", or
 * `--device`).
 */
export async function backupsAt(remote: SessionSyncStore, context: Context): Promise<string[]> {
	return devicesIn(await storesAt(remote, context));
}

/** What a restore restored: the device whose backup it was, and the sessions. */
export type Restored = { readonly device: string; readonly sessions: readonly string[] };

/** Why a restore did not start: the data directory not empty, or the backups at the target to choose from (or none). */
export class RestoreRefused extends Error {
	readonly devices: readonly string[];

	constructor(message: string, devices: readonly string[]) {
		super(message);
		this.name = "RestoreRefused";
		this.devices = devices;
	}
}

/**
 * Restores the Pi device `device` backed up to `remote` (any, when the target holds one Pi's backup only) into the
 * data directory `dataDir`, missing or empty, with `files` for its sync state. Refused (`RestoreRefused`) when the data
 * directory holds anything, when the target holds no Pi's backup, or several and `device` names none of them.
 */
export async function restorePi(
	dataDir: string,
	remote: SessionSyncStore,
	files: SyncFileSystem,
	context: Context,
	device?: string,
): Promise<Restored> {
	// A restore writes a new Pi only, never over one: the data directory is missing or empty.
	const there = await readdir(dataDir).catch((error: NodeJS.ErrnoException) => {
		if (error.code === "ENOENT") return [];
		throw error;
	});
	if (there.length > 0) throw new RestoreRefused(`p3: ${dataDir} is not empty: a restore writes a new Pi only`, []);
	const stores = await storesAt(remote, context);
	const from = chosen(stores, device);
	// The server store first: the sessions' sync state goes under the target's id, which it holds.
	await privateDirectory(join(dataDir, "server"));
	const serverStore = join(dataDir, "server", "store.sqlite");
	await pull(
		`${SERVER}${from}`,
		remote,
		serverStore,
		new FileSyncStateStore(files, join(dataDir, "restore")),
		context,
	);
	const target = targetIdIn(serverStore);
	const sessions = await sessionsOf(stores, from, remote, context);
	await inTurns(sessions, async (session) => {
		const dir = join(dataDir, "workers", session);
		await privateDirectory(dir);
		// Without a target chosen at backup time there is no bookmark to keep: the first upload sends each store whole.
		const state = join(...(target === undefined ? [dataDir, "restore"] : [bookmarksOf(dir, target)]));
		await pull(session, remote, join(dir, "store.sqlite"), new FileSyncStateStore(files, state), context);
	});
	return { device: from, sessions };
}

/** A Pi's server store at a target is `server-<device>`. */
const SERVER = "server-";

/** Every store at the target, by name. */
async function storesAt(remote: SessionSyncStore, context: Context): Promise<string[]> {
	const names: string[] = [];
	let cursor: string | undefined;
	for (;;) {
		const changes = await remote.sessions(cursor, context);
		for (const { id } of changes.sessions) names.push(id);
		if (!changes.more) return [...new Set(names)];
		cursor = changes.cursor;
	}
}

/** The device whose backup is restored: `device` when given, else the only Pi's at the target. */
function chosen(stores: readonly string[], device: string | undefined): string {
	const devices = devicesIn(stores);
	if (device !== undefined) {
		if (devices.includes(device)) return device;
		throw new RestoreRefused(`p3: no backup of device ${device} here`, devices);
	}
	if (devices.length === 1) return devices[0]!;
	throw new RestoreRefused(
		devices.length === 0 ? "p3: no Pi's backup here" : "p3: several Pis' backups here: choose one with --device",
		devices,
	);
}

/** The devices whose server store is among `stores`. */
function devicesIn(stores: readonly string[]): string[] {
	return stores.filter((name) => name.startsWith(SERVER)).map((name) => name.slice(SERVER.length));
}

/** The sessions device `device` backed up last: whose latest slot it wrote, copies and server stores left out. */
async function sessionsOf(
	stores: readonly string[],
	device: string,
	remote: SessionSyncStore,
	context: Context,
): Promise<string[]> {
	const sessions: string[] = [];
	for (const name of stores) {
		// A server store, or a copy (`<session>.<id>`): another Pi's version of a session.
		if (name.startsWith(SERVER) || name.includes(".")) continue;
		const { batches } = await remote.list(name, context);
		if (batches.at(-1)?.device === device) sessions.push(name);
	}
	return sessions;
}

/** Pulls store `name` from `remote` into a new private store file at `path`, its sync state in `state`. */
async function pull(
	name: string,
	remote: SessionSyncStore,
	path: string,
	state: FileSyncStateStore,
	context: Context,
): Promise<void> {
	// Private from the start, as the server opens its stores (`openPrivateStore`): SQLite's journal takes its mode.
	await (await open(path, "wx", 0o600)).close();
	const backend = sqliteBackend(await openNodeSqliteDatabase(path));
	const { store } = await pullSession({
		sessionId: name,
		store: remote,
		local: { kind: "empty", backend },
		state,
		context,
	});
	await store.close(context);
}

/**
 * The backup target's id in the restored server store: the one row of the backup plugin's `backup.target` (its plain
 * column `target`, version 2 on); `undefined` when no target was chosen.
 */
function targetIdIn(serverStore: string): string | undefined {
	const database = new DatabaseSync(serverStore, { readOnly: true });
	try {
		const row = database.prepare(`SELECT target FROM "backup.store:backup.target" WHERE id = 'pi'`).get();
		return typeof row?.target === "string" ? row.target : undefined;
	} catch {
		// No such table: the backed-up Pi never had the backup plugin's store at version 2 or later.
		return undefined;
	} finally {
		database.close();
	}
}

/** Makes `dir` (and missing parents) private (0700), as the server makes its own directories. */
async function privateDirectory(dir: string): Promise<void> {
	await mkdir(dir, { recursive: true, mode: 0o700 });
	await chmod(dir, 0o700);
}

/** How many sessions are pulled at once. */
const AT_ONCE = 4;

/** Runs `each` for every one of `items`, at most `AT_ONCE` at a time. */
async function inTurns(items: readonly string[], each: (item: string) => Promise<void>): Promise<void> {
	let next = 0;
	const turn = async (): Promise<void> => {
		while (next < items.length) await each(items[next++]!);
	};
	await Promise.all(Array.from({ length: Math.min(AT_ONCE, items.length) }, turn));
}
