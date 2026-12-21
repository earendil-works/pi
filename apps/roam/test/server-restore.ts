// A Pi's server store restored from a sync remote into a new data directory, pulled as the backup plugin's restore
// pulls it (`plugins/backup/restore.ts`): the server store only, no key file and no session store, for a built-in
// plugin's test of what a restored store brings back (the secrets' rows without their vault's key).

import { mkdir, mkdtemp, open, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Context, sqliteBackend } from "@earendil-works/pi-roam/v1";
import {
	FileSyncStateStore,
	openNodeSqliteDatabase,
	pullSession,
	type SessionSyncStore,
	type SyncFileSystem,
} from "@earendil-works/pi-roam/v1/server";

/**
 * Pulls server store `name` (`server-<device>`) from `remote` into the new data directory `dataDir`, its sync state
 * kept with `files` in a scratch folder removed after.
 */
export async function restoreServerStore(
	dataDir: string,
	remote: SessionSyncStore,
	files: SyncFileSystem,
	name: string,
	context: Context,
): Promise<void> {
	await mkdir(join(dataDir, "server"), { recursive: true, mode: 0o700 });
	const path = join(dataDir, "server", "store.sqlite");
	// Private from the start, as the server opens its stores.
	await (await open(path, "wx", 0o600)).close();
	const scratch = await mkdtemp(join(tmpdir(), "pi-roam-restore-"));
	try {
		const { store } = await pullSession({
			sessionId: name,
			store: remote,
			local: { kind: "empty", backend: sqliteBackend(await openNodeSqliteDatabase(path)) },
			state: new FileSyncStateStore(files, scratch),
			context,
		});
		await store.close(context);
	} finally {
		await rm(scratch, { recursive: true, force: true });
	}
}
