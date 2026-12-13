// The restore of a Pi (ERNDL-1160; Cristina's d79d7329b), whoever asks for it (`restorePi`: the onboarding step, a
// restore through a hand to another device, later a command): a whole Pi restored from a backup into an empty data
// directory, before its server ever starts there. The server never restores itself: its own store is open while it
// runs, and a session's worker may start with it (the start pass). So whatever restores runs it on the machine the Pi
// will run on, then starts the Pi.
//
// What it restores, read from the target alone (the rules about other Pis matter for a target several Pis' backups
// share, an account; never for a folder, which is one Pi's): the server store a device left (`server-<device>`, the
// backup's session index and the rest of that Pi's data), then every session whose latest slot that device wrote: a
// session deleted there is gone from the target too, one another Pi continued since is that Pi's now, and a diverged
// copy (`<session>.<id>`) is another Pi's version. Each store is pulled whole with Chord's `pullSession`; each
// session's sync state is written where its worker's uploads look for it (`backup/<target id>/`, the target's id read
// from the restored store), so its uploads go on with the same history. The server store's is not: the restored Pi gets
// a device of its own, and its server store uploads anew under that name. The layout is the server's and the local
// runner's: `<dataDir>/server/store.sqlite`, `<dataDir>/workers/<session>/store.sqlite`. Secrets need their keys: those
// stay in the old machine's vault, so logins ask to sign in again.

import { chmod, mkdir, mkdtemp, open, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { type Context, epochOf, sqliteBackend } from "@earendil-works/p4/v1";
import {
	FileSyncStateStore,
	LOG_START,
	openNodeSqliteDatabase,
	pullSession,
	type RemoteListing,
	type SessionSyncStore,
	type SyncFileSystem,
} from "@earendil-works/p4/v1/server";
import type { BackupTargetId, PiBackup } from "./contract.ts";
import { backupPlugin } from "./plugin.ts";
import { bookmarksOf } from "./uploader.ts";

/**
 * The Pis' backups at `remote`, newest first, each as its server store's description tells it (`server-backup.ts`):
 * the machine it ran on, when it last backed up and how many sessions it held then; a field the description lacks or
 * holds malformed is `null` (a backup from before it was written), and a backup without a time comes last. What a
 * restore offers to choose from (the onboarding's "which backup?", or `--device`).
 */
export async function backupsAt(remote: SessionSyncStore, context: Context): Promise<PiBackup[]> {
	const stores = await storesAt(remote, context);
	const backups = devicesIn(stores).map((device) => {
		// The target's data (a trust boundary): each field only when the description holds it as written.
		const meta = stores.get(`${SERVER}${device}`)?.meta;
		const { name, backedUpAt, sessions } = meta ?? {};
		return {
			device,
			name: typeof name === "string" ? name : null,
			backedUpAt: isWhole(backedUpAt) && backedUpAt <= LAST_TIME ? epochOf(backedUpAt) : null,
			sessions: isWhole(sessions) ? sessions : null,
		};
	});
	return backups.sort((a, b) => (b.backedUpAt ?? -1) - (a.backedUpAt ?? -1));
}

/** The latest time a `Date` holds: a description's time past it is none (the card could not show it). */
const LAST_TIME = 8.64e15;

/** Whether `value` is a whole number, not negative: a time in milliseconds or a count, as a description holds them. */
function isWhole(value: unknown): value is number {
	return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

/** The stores at a target, each name with the head of its history (`LOG_START`: nothing published) and description. */
type Stores = ReadonlyMap<string, { readonly head: number; readonly meta: Description }>;

/** A store's description, as the target's listing gives it. */
type Description = Awaited<ReturnType<SessionSyncStore["sessions"]>>["sessions"][number]["meta"];

/** What a restore restored: the device whose backup it was, and the sessions (in id order). */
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
	if (there.length > 0) throw new RestoreRefused(`p4: ${dataDir} is not empty: a restore writes a new Pi only`, []);
	const stores = await storesAt(remote, context);
	const from = chosen(stores, device);
	// Sync state no upload reads afterwards (the server store's: the new Pi uploads under its own device; every store's
	// without a target chosen) goes outside the new Pi, gone with the restore.
	const scratch = await mkdtemp(join(tmpdir(), "p4-restore-"));
	try {
		// The server store first: the sessions' sync state goes under the target's id, which it holds.
		await privateDirectory(join(dataDir, "server"));
		const serverStore = join(dataDir, "server", "store.sqlite");
		const pulled = await pull(
			`${SERVER}${from}`,
			remote,
			serverStore,
			new FileSyncStateStore(files, scratch),
			context,
		);
		// Offered only with a published history, so an empty pull is a backup emptied meanwhile: no Pi to restore.
		if (pulled === LOG_START) {
			throw new RestoreRefused(`p4: the backup of device ${from} holds nothing`, devicesIn(stores));
		}
		const target = targetIdIn(serverStore);
		const sessions: string[] = [];
		await inTurns(candidates(stores), async (session) => {
			if (lastSlot(await remote.list(session, context))?.device !== from) return;
			const dir = join(dataDir, "workers", session);
			await privateDirectory(dir);
			// Without a target chosen at backup time no bookmark is kept: the first upload sends each store whole.
			const state = target === undefined ? scratch : bookmarksOf(dir, target);
			await pull(session, remote, join(dir, "store.sqlite"), new FileSyncStateStore(files, state), context);
			sessions.push(session);
		});
		// Pulled at once, so finished in any order: answered in id order.
		return { device: from, sessions: sessions.sort() };
	} finally {
		await rm(scratch, { recursive: true, force: true });
	}
}

/** A Pi's server store at a target is `server-<device>`. */
const SERVER = "server-";

/** Every store at the target, by name, with the head of its history as the listing told it last. */
async function storesAt(remote: SessionSyncStore, context: Context): Promise<Stores> {
	const stores = new Map<string, { readonly head: number; readonly meta: Description }>();
	let cursor: string | undefined;
	for (;;) {
		const changes = await remote.sessions(cursor, context);
		for (const { id, head, meta } of changes.sessions) stores.set(id, { head, meta });
		if (!changes.more) return stores;
		cursor = changes.cursor;
	}
}

/** The device whose backup is restored: `device` when given, else the only Pi's at the target. */
function chosen(stores: Stores, device: string | undefined): string {
	const devices = devicesIn(stores);
	if (device !== undefined) {
		if (devices.includes(device)) return device;
		throw new RestoreRefused(`p4: no backup of device ${device} here`, devices);
	}
	if (devices.length === 1) return devices[0]!;
	throw new RestoreRefused(
		devices.length === 0 ? "p4: no Pi's backup here" : "p4: several Pis' backups here: choose one with --device",
		devices,
	);
}

/**
 * The devices whose server store is among `stores` with a published history: a first backup cut off before its first
 * slot leaves a store with nothing in it, which is no Pi's backup.
 */
function devicesIn(stores: Stores): string[] {
	return [...stores]
		.filter(([name, { head }]) => name.startsWith(SERVER) && head !== LOG_START)
		.map(([name]) => name.slice(SERVER.length));
}

/**
 * The sessions among `stores` a restore may take: server stores, copies (`<session>.<id>`: another Pi's version of a
 * session) and stores with nothing published left out. Whose each is, its own listing tells (`lastSlot`).
 */
function candidates(stores: Stores): string[] {
	return [...stores]
		.filter(([name, { head }]) => !name.startsWith(SERVER) && !name.includes(".") && head !== LOG_START)
		.map(([name]) => name);
}

/**
 * The slot where `listing`'s history ends: the one with the greatest start (slots are made once per start and chain,
 * and a listing promises no order); none for an empty one. Its device is the Pi that backed the session up last.
 */
function lastSlot(listing: RemoteListing): RemoteListing["batches"][number] | undefined {
	let last: RemoteListing["batches"][number] | undefined;
	for (const slot of listing.batches) if (last === undefined || slot.after > last.after) last = slot;
	return last;
}

/**
 * Pulls store `name` from `remote` into a new private store file at `path`, its sync state in `state`; answers the
 * pulled store's last commit.
 */
async function pull(
	name: string,
	remote: SessionSyncStore,
	path: string,
	state: FileSyncStateStore,
	context: Context,
): Promise<number> {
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
	const pulled = store.lastSeq;
	await store.close(context);
	return pulled;
}

/**
 * The backup target's id in the restored server store: the one row of the backup plugin's
 * `pi.backup.target` (its plain column `target`); `undefined` when the target was cleared after the
 * last upload, or when the store has no such table (one this Pi's backup did not make: its server store goes up only
 * once a target was chosen, which writes the table). Read in SQL by Chord's naming of a plugin's tables (`<object
 * type>:<table>`), on the closed file, before any host opens it.
 */
function targetIdIn(serverStore: string): BackupTargetId | undefined {
	const database = new DatabaseSync(serverStore, { readOnly: true });
	try {
		// The table's one row, whichever version wrote it (its key column is `id` at version 1, `slot` since).
		const row = database
			.prepare(`SELECT target FROM "${backupPlugin.id("store")}:${backupPlugin.id("target")}" LIMIT 1`)
			.get();
		// A cell this plugin wrote as a target's id (a trust boundary all the same: a file read back), read back as one.
		return typeof row?.target === "string" ? (row.target as BackupTargetId) : undefined;
	} catch (error) {
		// No such table: a server store the backup plugin never wrote (not one this Pi's backup made); any other failure
		// is the file's and passes on.
		if (error instanceof Error && /^no such table/.test(error.message)) return undefined;
		throw error;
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

/**
 * Runs `each` for every one of `items`, at most `AT_ONCE` at a time. At the first failure no item is handed out any
 * more; the ones started are joined, then the first failure is thrown: a caller that cleans the data directory up after
 * a failed restore races no write.
 */
async function inTurns(items: readonly string[], each: (item: string) => Promise<void>): Promise<void> {
	let next = 0;
	let failed: { readonly error: unknown } | undefined;
	const turn = async (): Promise<void> => {
		while (next < items.length && failed === undefined) {
			try {
				await each(items[next++]!);
			} catch (error) {
				failed ??= { error };
			}
		}
	};
	await Promise.all(Array.from({ length: Math.min(AT_ONCE, items.length) }, turn));
	if (failed !== undefined) throw failed.error;
}
