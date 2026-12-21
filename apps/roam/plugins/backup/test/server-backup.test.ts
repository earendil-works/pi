// The server's own store backed up (`server-backup.ts`), plugin tier with a folder target: its outbox off until the Pi
// is backed up, then on; its slots at the target as `server-<device id>`, its status in memory (the owner's
// `server`); its upload writes nothing to the store it uploads; and the index first: a session's slot begins
// only once the server store's pending commits went up.

import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { eventually } from "../../../test/until.ts";
import { BackupDevice } from "../device.ts";
import { SessionBackup } from "../own.ts";
import {
	asOwner,
	type BackupWorld,
	folderChoice,
	newSession,
	setEnabled,
	setTarget,
	targetOf,
	withBackup,
} from "./backup-world.ts";

/** The server's store. */
async function serverStore({ t }: BackupWorld) {
	return (await t.host.registry(ServerRuntime, context)).value.store;
}

/** Turns the Pi's backup on, as the owner. */
const backUp = (world: BackupWorld) => setEnabled(world, true);

/** The server store's name at the target: `server-<device id>`. */
async function serverName({ t }: BackupWorld) {
	return `server-${await t.root(async (ctx) => (await ctx.get(BackupDevice, {})).device.value, context)}`;
}

/** The server store's status, as the owner sees it. */
function statusOf(world: BackupWorld) {
	return asOwner(world, async (backup, ctx) => {
		// Followed only while watched (`whileFollowed`): read as a page showing it does.
		const watch = await backup.server.watch(ctx);
		try {
			return watch.value;
		} finally {
			await watch.stop();
		}
	});
}

/** The commit the server store's bookmark for target `target` says went up, `0` before any. */
async function syncedHead({ dataDir }: BackupWorld, target: string, name: string) {
	try {
		return JSON.parse(await readFile(join(dataDir, "backup", target, `${name}.json`), "utf8")).syncedHead as number;
	} catch {
		return 0;
	}
}

describe("the server store's backup", () => {
	it("turns its outbox on once the Pi is backed up", async () => {
		await withBackup(async (world) => {
			const store = await serverStore(world);
			assert.equal(store.outbox, undefined);
			await backUp(world);
			await eventually(
				() => store.outbox !== undefined,
				(on) => on,
			);
		});
	});

	it("uploads it to the target as server-<device id>, its status synced, without a commit of its own", async () => {
		await withBackup(async (world) => {
			await setTarget(world, folderChoice(world));
			await backUp(world);
			const name = await serverName(world);
			const slots = await eventually(
				() => readdir(join(world.folder, name, "slots")).catch(() => [] as string[]),
				(names) => names.some((slot) => slot.endsWith(".json")),
			);
			assert.ok(slots.length > 0);
			await eventually(
				() => statusOf(world),
				(status) => status?.kind === "synced",
			);
			// The upload committed nothing to the store it uploads: else every upload would make another.
			const store = await serverStore(world);
			const target = (await targetOf(world))!.target;
			assert.equal(await syncedHead(world, target, name), store.lastSeq);
		});
	});

	it("goes first: a session's slot begins once the server store's pending commits went up", async () => {
		await withBackup(async (world) => {
			await setTarget(world, folderChoice(world));
			await backUp(world);
			const name = await serverName(world);
			await eventually(
				() => statusOf(world),
				(status) => status?.kind === "synced",
			);
			const store = await serverStore(world);
			const target = (await targetOf(world))!.target;
			// A commit of the index (a new session's row), then at once a session's slot: the index's next upload
			// would come seconds later on its own.
			const s1 = await newSession(world, "one");
			const pending = store.lastSeq;
			assert.ok((await syncedHead(world, target, name)) < pending);
			await world.t.root(
				async (ctx) => (await ctx.get(SessionBackup, {})).begin({ after: 0, to: 1 }, ctx),
				context,
				{ principal: { kind: "worker", session: s1 } },
			);
			assert.ok((await syncedHead(world, target, name)) >= pending);
		});
	});
});
