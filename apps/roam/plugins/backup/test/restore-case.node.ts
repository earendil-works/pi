// What the restore's component tests do in the test process: the backups the Pi's Radius account and folders hold, and a
// restore of this Pi that got stuck.

import { mkdir, mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import {
	FileSyncStateStore,
	FileSystemSyncRemote,
	NodeExecutionEnv,
	Things,
	uploadSession,
} from "@earendil-works/pi-roam/v1/server";
import { caseServer } from "@earendil-works/pi-roam/v1/testing";
import { storeWithWriter } from "../../../test/store-with-writer.ts";
import { BackupKind, type PiBackup } from "../contract.ts";
import { messages } from "../messages.ts";
import { holds, type StoreAtRadius } from "./radius-backups.ts";

/** Backs a Pi's server store up as `device` into `folder`, as the Pi `device` leaves it there: three commits. */
async function backedUpInto(folder: string, device: string): Promise<void> {
	const opened = await storeWithWriter();
	const state = await mkdtemp(join(tmpdir(), "pi-roam-restore-case-"));
	try {
		for (const n of [1, 2, 3]) await opened.add(n);
		const files = new NodeExecutionEnv({ cwd: folder });
		await uploadSession({
			sessionId: `server-${device}`,
			device,
			source: opened.store,
			store: new FileSystemSyncRemote(files, folder),
			state: new FileSyncStateStore(files, state),
			context,
		});
	} finally {
		await opened.close();
		await rm(state, { recursive: true, force: true });
	}
}

/** Has the Pi's Radius account hold these backups: what a listing of it says of each. */
export async function radiusHolds(backups: readonly PiBackup[]): Promise<void> {
	const stores = new Map<string, StoreAtRadius>();
	for (const { device, name, backedUpAt, sessions } of backups) {
		const from = { device, ...(backedUpAt === null ? {} : { at: backedUpAt }) };
		stores.set(`server-${device}`, { head: 3, ...from, ...(name === null ? {} : { name }) });
		for (let at = 0; at < sessions; at++) stores.set(`${device}-s${at}`, { head: 1, ...from });
	}
	holds(stores);
}

/**
 * Has the account hold the backup of the Pi `device`, its server store whole, with `total` sessions, all but the first
 * `answered` of which are never answered: a restore of it stops at those.
 */
export async function radiusHoldsBack(device: string, answered: number, total: number): Promise<void> {
	const folder = await mkdtemp(join(tmpdir(), "pi-roam-restore-case-"));
	try {
		await backedUpInto(folder, device);
		const remote = new FileSystemSyncRemote(new NodeExecutionEnv({ cwd: folder }), folder);
		const name = `server-${device}`;
		const { batches } = await remote.list(name, context);
		const slots = [];
		for (const { after, to } of batches) {
			const chunks: Uint8Array[] = [];
			for await (const chunk of (await remote.getBatch(name, after, context))!) chunks.push(chunk);
			slots.push({ after, to, body: Buffer.concat(chunks) });
		}
		const stores = new Map<string, StoreAtRadius>([[name, { head: 3, name: "laptop", device, slots }]]);
		for (let at = 0; at < total; at++) stores.set(`${device}-s${at}`, { head: 1, device, held: at >= answered });
		holds(stores);
	} finally {
		await rm(folder, { recursive: true, force: true });
	}
}

/** Makes folder `name` in This device's home, holding the backup of the Pi `device`: its path. */
export async function folderHolds(name: string, device: string): Promise<string> {
	const folder = join(await realpath(caseServer().home), name);
	await mkdir(folder);
	await backedUpInto(folder, device);
	return folder;
}

/** A restore of this Pi whose mark couldn't be removed, with `details`: the Pi is held until its restart. */
export async function restoreStuck(details: string): Promise<void> {
	const things = await caseServer().host.get(Things, {}, context);
	const { restore } = await things.beginRestore({ kind: BackupKind.name }, context);
	await things.markRestoreStuck({ restore, problem: { message: messages.message("restoreStuck"), details } }, context);
}
