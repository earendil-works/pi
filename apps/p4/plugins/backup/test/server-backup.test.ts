// The server's own store backed up (`server-backup.ts`), plugin tier with a folder target: its outbox off until the Pi
// is backed up, then on; its slots at the target as `server-<device id>`, its status in memory (the owner's
// `server`); its upload writes nothing to the store it uploads; and the index first: a session's slot begins
// only once the server store's pending commits went up. Its description at the target, what a restore tells the
// backup by: the machine, when the Pi last backed up and how many sessions it held, written at the first slot of a
// run and moved by a session's slot once a minute passed since it was written, not before; a new count written at
// the next slot, within the minute too; another target described at its first slot, within the minute too; written
// again at the next slot after a failed write, and at once after the clock was set back.

import assert from "node:assert/strict";
import { mkdir, mkdtemp, readdir, readFile, realpath, rm } from "node:fs/promises";
import { hostname, tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type SessionId } from "@earendil-works/p4/v1";
import { ServerRuntime } from "@earendil-works/p4/v1/server";
import { ids } from "@earendil-works/p4/v1/testing";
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
	return asOwner(world, async (backup) => backup.server.value);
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
				(status) => status?.state.kind === "synced",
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
				(status) => status?.state.kind === "synced",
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

/** An hour, in milliseconds. */
const HOUR = 3_600_000;

/** The server store's description in folder `folder` (the world's own by default), `undefined` before one is written. */
async function descriptionOf(world: BackupWorld, folder = world.folder): Promise<Record<string, unknown> | undefined> {
	const file = join(folder, await serverName(world), "meta.json");
	return readFile(file, "utf8").then(
		(text) => JSON.parse(text) as Record<string, unknown>,
		() => undefined,
	);
}

/** Session `session`'s slot after `after`, uploaded as its worker does: begun, one byte sent, finished. */
async function sessionSlot(world: BackupWorld, session: SessionId, after: number): Promise<void> {
	await world.t.root(
		async (ctx) => {
			const backup = await ctx.get(SessionBackup, {});
			const begun = await backup.begin({ after, to: after + 1 }, ctx);
			assert.ok(begun.kind === "upload");
			await backup.append({ upload: begun.upload, bytes: new Uint8Array([after]) }, ctx);
			assert.deepEqual(await backup.finish({ upload: begun.upload }, ctx), { type: "created" });
		},
		context,
		{ principal: { kind: "worker", session } },
	);
}

/** Waits until the server store's bookmark holds every commit of the store: nothing of it left to upload. */
async function serverSynced(world: BackupWorld): Promise<void> {
	const store = await serverStore(world);
	const target = (await targetOf(world))!.target;
	const name = await serverName(world);
	await eventually(
		async () => (await syncedHead(world, target, name)) === store.lastSeq,
		(done) => done,
	);
}

describe("the server store's description", () => {
	it("names the machine, when the Pi last backed up and its sessions, from the first slot of a run", async () => {
		await withBackup(async (world) => {
			await setTarget(world, folderChoice(world));
			const before = Date.now();
			await backUp(world);
			const described = await eventually(
				() => descriptionOf(world),
				(meta) => meta?.backedUpAt !== undefined,
			);
			const counts = await asOwner(world, async (backup) => backup.counts.value);
			assert.deepEqual(Object.keys(described!).sort(), ["backedUpAt", "name", "sessions"]);
			assert.equal(described!.name, hostname().replace(/\.local$/, ""));
			const at = described!.backedUpAt as number;
			assert.ok(at >= before && at <= Date.now(), "the time of the slot that went up");
			assert.equal(described!.sessions, counts.synced + counts.retrying + counts.paused + counts.stopped);
		});
	});

	it("counts a session once it reports: the slot of its row writes the new count within the minute", async () => {
		await withBackup(async (world) => {
			await setTarget(world, folderChoice(world));
			await backUp(world);
			await eventually(
				() => descriptionOf(world),
				(meta) => meta?.sessions === 0,
			);
			const s1 = await newSession(world, "one");
			await serverSynced(world);
			await world.t.root(
				async (ctx) =>
					(await ctx.get(SessionBackup, {})).report(
						{ status: { state: { kind: "synced" }, reportedAt: ids.epochMs(1) } },
						ctx,
					),
				context,
				{ principal: { kind: "worker", session: s1 } },
			);
			await eventually(
				() => descriptionOf(world),
				(meta) => meta?.sessions === 1,
			);
		});
	});

	it("describes another target at its first slot, within the minute of the last target's write", async () => {
		await withBackup(async (world) => {
			await setTarget(world, folderChoice(world));
			await backUp(world);
			await eventually(
				() => descriptionOf(world),
				(meta) => meta?.backedUpAt !== undefined,
			);
			const other = await realpath(await mkdtemp(join(tmpdir(), "p4-backup-other-")));
			try {
				await setTarget(world, folderChoice(world, other));
				await eventually(
					() => descriptionOf(world, other),
					(meta) => meta?.backedUpAt !== undefined,
				);
			} finally {
				await rm(other, { recursive: true, force: true });
			}
		});
	});

	it("is written again at the next slot after a write that failed, within the minute", async () => {
		await withBackup(async (world) => {
			await setTarget(world, folderChoice(world));
			// A folder where the description's file goes: its write fails.
			const blocked = join(world.folder, await serverName(world), "meta.json");
			await mkdir(blocked, { recursive: true });
			await backUp(world);
			await serverSynced(world);
			assert.equal(await descriptionOf(world), undefined, "the write failed");
			await rm(blocked, { recursive: true });
			const s1 = await newSession(world, "one");
			await sessionSlot(world, s1, 0);
			assert.equal(typeof (await descriptionOf(world))?.backedUpAt, "number", "the next slot wrote it");
		});
	});

	it("is written at once after the clock was set back, not only once it caught up", async (t) => {
		await withBackup(async (world) => {
			await setTarget(world, folderChoice(world));
			await backUp(world);
			const first = (await eventually(
				() => descriptionOf(world),
				(meta) => meta?.backedUpAt !== undefined,
			))!.backedUpAt as number;
			const s1 = await newSession(world, "one");
			await serverSynced(world);
			t.mock.timers.enable({ apis: ["Date"], now: first - HOUR });
			try {
				await sessionSlot(world, s1, 0);
			} finally {
				t.mock.timers.reset();
			}
			assert.equal((await descriptionOf(world))!.backedUpAt, first - HOUR, "the time the clock says now");
		});
	});

	it("moves with a session's slot once a minute passed since it was written, and not before", async (t) => {
		await withBackup(async (world) => {
			await setTarget(world, folderChoice(world));
			await backUp(world);
			const first = (await eventually(
				() => descriptionOf(world),
				(meta) => meta?.backedUpAt !== undefined,
			))!.backedUpAt as number;
			const s1 = await newSession(world, "one");
			await sessionSlot(world, s1, 0);
			assert.equal((await descriptionOf(world))!.backedUpAt, first, "within the minute: not written again");
			// Nothing of the server store left to upload, so only the session's slot can write it.
			await serverSynced(world);
			t.mock.timers.enable({ apis: ["Date"], now: first + 60_000 });
			try {
				await sessionSlot(world, s1, 1);
			} finally {
				t.mock.timers.reset();
			}
			assert.equal(
				(await descriptionOf(world))!.backedUpAt,
				first + 60_000,
				"a minute on: the session's slot's time",
			);
		});
	});
});
