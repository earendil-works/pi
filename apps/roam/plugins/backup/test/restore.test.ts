// The restore of a Pi (`restore.ts`, Cristina's d79d7329b). A backup folder is one Pi's; where a case has several Pis'
// backups in one folder, the folder stands in for a target several Pis share (an account):
// - end to end: a Pi on Pi Roam's real server backs up two sessions and a third it then deletes to a folder, beside a
//   session another Pi backs up there; the restore writes it into a new data directory, and a server started there has
//   the two sessions (the deleted one stays gone, the other Pi's is not taken), each with its sync state where its
//   uploads look, so a new commit goes up in the same history (no copy);
// - which backup: a folder with two Pis' backups is refused without a device named, naming both, and with a device it
//   does not hold; `backupsAt` lists each, newest first: by the name its store's description gives, when its newest
//   slot ending a history was created, and the sessions its slots end (a copy none; read from a session's slots where
//   the listing names nobody); a backup the target kept no time for has none, listed last; a time out of a date's range
//   or a name of another shape is none; a server store with nothing published (a first backup cut off), or a copy of
//   one, is none;
// - what a restore takes: a session by the slot at its history's head, whatever the listing's order; a failing pull
//   hands out no more sessions and joins the started ones before the restore rejects;
// - a data directory that holds anything is refused: a restore writes a new Pi only.

import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readdir, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { encodeSnapshot } from "@earendil-works/chord/sync";
import {
	BACKGROUND_CONTEXT as context,
	type PiRoamPrincipal,
	type SessionId,
	sessionOf,
	type WithTicks,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import {
	FileSystemSyncRemote,
	makeWorkspace,
	NodeExecutionEnv,
	type RemoteListing,
	ServerRuntime,
	type SessionSyncStore,
	Things,
} from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	ids,
	owner as machineOwner,
	type TestServer,
	testServer,
	thingsStore,
} from "@earendil-works/pi-roam/v1/testing";
import { BackupProbe } from "../../../test/plugins/backup-probe/contract.ts";
import { storeWithWriter } from "../../../test/store-with-writer.ts";
import { eventually } from "../../../test/until.ts";
import { BackupKind } from "../contract.ts";
import { BackupDevice } from "../device.ts";
import { backupsAt, RestoreRefused, restorePi } from "../restore.ts";
import { oneOf } from "./backup-world.ts";

/** The probe plugin: a session worker's writer. */
const PROBE = fileURLToPath(new URL("../../../test/plugins/backup-probe/", import.meta.url));

/** Who makes the tests' sessions. */
const BY = { kind: "plugin", plugin: ids.plugin("roam-test-backup-probe") } as const;

/** A finished slot's names in the folder's store `name`. */
async function slotsOf(folder: string, name: string): Promise<string[]> {
	return (await readdir(join(folder, name, "slots")).catch(() => [] as string[])).filter((slot) =>
		slot.endsWith(".json"),
	);
}

/** Runs `fn` with the backup thing held by `t`'s owner (Manage: every member). */
async function asOwner<T>(
	t: TestServer,
	fn: (backup: WithTicks<typeof BackupKind.contract, ["manage"]>) => Promise<T>,
): Promise<T> {
	const { person, name } = await machineOwner(t, context);
	const owner: PiRoamPrincipal = { kind: "person", person: person, name };
	const client = await t.client(owner, context);
	try {
		const pi = await (await t.host.get(Things, {}, context)).pi({}, context);
		const ref = await client.get(
			BackupKind.contract,
			{ workspace: pi, thing: await oneOf(t, BackupKind.name) },
			context,
		);
		const manage = withTicks(ref, "manage");
		if (manage === undefined) throw new Error("restore test: the owner holds the backup thing without Manage");
		return await fn(manage);
	} finally {
		await client.close(context);
	}
}

/** Makes session `name` in Pi, as the test's own server code; its id. */
async function newSession(t: TestServer, name: string): Promise<SessionId> {
	return t.host.root(async (ctx) => {
		const things = await ctx.get(Things, {});
		const pi = await things.pi({}, ctx);
		const input = { model: null, location: null };
		const made = await makeWorkspace(things, SessionWorkspace, { workspace: pi, name, input, by: BY }, ctx);
		return sessionOf(made.workspace);
	}, context);
}

/** Commits row `n` to session `session`'s store, through its worker (started for it). */
async function write(t: TestServer, session: SessionId, n: number): Promise<void> {
	await t.host.root(async (ctx) => (await ctx.get(BackupProbe, { session })).write(n, ctx), context);
}

/** A day, in milliseconds: the descriptions' times. */
const DAY = 86_400_000;

/** A target whose listing is `stores` and whose slots, read one session at a time, are `slots` (by session). */
function listedRemote(stores: Listed, slots: Record<string, RemoteListing["batches"]> = {}): SessionSyncStore {
	const unused = () => Promise.reject(new Error("restore test: not used"));
	return {
		sessions: async () => ({ sessions: stores, cursor: "", more: false }),
		list: async (session) => ({ batches: slots[session] ?? [], snapshots: [] }),
		putBatch: unused,
		getBatch: unused,
		getSnapshot: unused,
		putMeta: unused,
		getMeta: unused,
	};
}

/** A listing's stores. */
type Listed = Awaited<ReturnType<SessionSyncStore["sessions"]>>["sessions"];

describe("a Pi restored", () => {
	it("has its sessions back, a deleted one gone, and goes on uploading the same history", async () => {
		const dir = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-restore-")));
		const folder = join(dir, "backups");
		await mkdir(folder);
		// Workers stay up past their first flush (the test server's 300 ms would stop them first).
		const first = await testServer({ plugins: [PROBE], idleMs: 30_000 }, context);
		let second: TestServer | undefined;
		try {
			const machine = await oneOf(first, ThisDevice.name);
			await asOwner(first, async (backup) => {
				await backup.setTarget({ type: "folder", settings: { machine, path: folder } }, context);
				await backup.setEnabled(true, context);
			});
			const sessions: SessionId[] = [];
			for (const name of ["one", "two", "gone"]) {
				const session = await newSession(first, name);
				await write(first, session, 1);
				await eventually(
					() => slotsOf(folder, session),
					(slots) => slots.length > 0,
				);
				sessions.push(session);
			}
			const [one, two, gone] = sessions as [SessionId, SessionId, SessionId];
			await (await thingsStore(first.host, context)).removeWorkspace({ workspace: gone }, context);
			await eventually(
				() => existsSync(join(folder, gone)),
				(there) => !there,
			);
			// The server store up to date, its deletion of "gone" included: its bookmark at its latest commit.
			const serverStore = (await first.host.registry(ServerRuntime, context)).value.store;
			const ours = (await first.host.get(BackupDevice, {}, context)).device.value;
			const targetId = (await asOwner(first, async (backup) => backup.target.value))!.target;
			const bookmark = join(first.dataDir, "backup", targetId, `server-${ours}.json`);
			await eventually(
				async () => JSON.parse(await readFile(bookmark, "utf8").catch(() => "{}")).syncedHead,
				(head) => head === serverStore.lastSeq,
			);
			const before = await slotsOf(folder, one);
			await first.close(context);
			// A session another Pi backs up to the same folder (standing in for a shared account): its latest slot is that
			// Pi's, so it is not restored.
			const elsewhere = new FileSystemSyncRemote(new NodeExecutionEnv({ cwd: folder }), folder);
			const slot = (async function* () {
				yield new TextEncoder().encode("{}\n");
			})();
			await elsewhere.putBatch("another-pis-session", 0, 1, "another-device", slot, context);

			const restored = join(dir, "restored");
			const remote = new FileSystemSyncRemote(new NodeExecutionEnv({ cwd: folder }), folder);
			const done = await restorePi(restored, remote, new NodeExecutionEnv({ cwd: dir }), context);
			assert.deepEqual([...done.sessions].sort(), [one, two].sort());
			second = await testServer({ plugins: [PROBE], dataDir: restored, idleMs: 30_000 }, context);
			// The restored Pi has its sessions' workspaces (live), and not the removed one's.
			const things = await second.host.get(Things, {}, context);
			const found = await things.archivedOf({ workspaces: [one, two, gone] }, context);
			assert.deepEqual(
				found.map(({ workspace, archived }) => `${workspace} ${archived}`).sort(),
				[`${one} false`, `${two} false`].sort(),
			);
			// Each session's sync state where its uploads look: a new commit goes up after what it had, no copy made.
			await write(second, one, 2);
			await eventually(
				() => slotsOf(folder, one),
				(slots) => slots.length > before.length,
			);
			assert.deepEqual(
				(await readdir(folder)).filter((name) => name.startsWith(`${one}.`)),
				[],
			);
		} finally {
			await (second ?? first).close(context).catch(() => {});
			await rm(dir, { recursive: true, force: true });
		}
	});
});

/** A store's whole state as a slot's body (an archive), for a folder's stores in these tests. */
async function archived(world: Awaited<ReturnType<typeof storeWithWriter>>) {
	return encodeSnapshot(world.store.export(context));
}

describe("which backup", () => {
	it("is refused without a device when the folder holds several Pis', and with one it does not hold", async () => {
		const dir = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-restore-choose-")));
		const writer = await storeWithWriter();
		try {
			const folder = join(dir, "backups");
			const files = new NodeExecutionEnv({ cwd: folder });
			await mkdir(folder);
			const remote = new FileSystemSyncRemote(files, folder);
			await writer.add(1);
			// Two Pis' server stores, each with a published history.
			for (const device of ["a", "b"]) {
				const body = await archived(writer);
				await remote.putBatch(`server-${device}`, 0, writer.store.lastSeq, device, body, context, {
					archive: true,
				});
			}
			const target = join(dir, "restored");
			await mkdir(target);
			const refused = async (device?: string) => {
				try {
					await restorePi(target, remote, new NodeExecutionEnv({ cwd: target }), context, device);
					return undefined;
				} catch (error) {
					return error instanceof RestoreRefused ? [...error.devices].sort() : error;
				}
			};
			assert.deepEqual(await refused(), ["a", "b"]);
			assert.deepEqual(await refused("c"), ["a", "b"]);
		} finally {
			await writer.close();
			await rm(dir, { recursive: true, force: true });
		}
	});

	it("lists each Pi's backup newest first, by its newest head slot and the sessions its slots end", async () => {
		const listed = listedRemote([
			{ id: "server-a", head: 3, meta: { name: "Laptop" }, headDevice: "a", headAt: 2 * DAY },
			{ id: "server-b", head: 3, meta: undefined, headDevice: "b", headAt: DAY },
			{ id: "s1", head: 1, meta: undefined, headDevice: "a", headAt: 3 * DAY },
			// Continued by b since a backed it up: b's.
			{ id: "s2", head: 2, meta: undefined, headDevice: "b", headAt: 5 * DAY },
			// A copy, another Pi's version of s1: no session of a's.
			{ id: "s1.0a1b2c3d", head: 1, meta: undefined, headDevice: "a", headAt: 9 * DAY },
		]);
		assert.deepEqual(await backupsAt(listed, context), [
			{ device: "b", name: null, backedUpAt: 5 * DAY, sessions: 1 },
			{ device: "a", name: "Laptop", backedUpAt: 3 * DAY, sessions: 1 },
		]);
	});

	it("has no time for a backup whose slots the target kept none for, and lists it last", async () => {
		const listed = listedRemote([
			{ id: "server-a", head: 3, meta: undefined, headDevice: "a" },
			{ id: "server-b", head: 3, meta: undefined, headDevice: "b", headAt: DAY },
		]);
		assert.deepEqual(await backupsAt(listed, context), [
			{ device: "b", name: null, backedUpAt: DAY, sessions: 0 },
			{ device: "a", name: null, backedUpAt: null, sessions: 0 },
		]);
	});

	it("takes a time past a date's range, or a name of another shape, as none", async () => {
		const listed = listedRemote([
			{ id: "server-a", head: 3, meta: { name: 7 }, headDevice: "a", headAt: Number.MAX_SAFE_INTEGER },
		]);
		assert.deepEqual(await backupsAt(listed, context), [{ device: "a", name: null, backedUpAt: null, sessions: 0 }]);
	});

	it("offers no copy of a server store as a Pi", async () => {
		const listed = listedRemote([
			{ id: "server-a", head: 3, meta: undefined, headDevice: "a" },
			// Another Pi's version of a's server store, uploaded as a copy when the two diverged.
			{ id: "server-a.0a1b2c3d", head: 3, meta: undefined, headDevice: "a" },
		]);
		assert.deepEqual(
			(await backupsAt(listed, context)).map(({ device }) => device),
			["a"],
		);
	});

	it("reads who backed a session up last from its slots where the listing names nobody", async () => {
		const listed = listedRemote(
			[
				{ id: "server-a", head: 3, meta: undefined },
				{ id: "s1", head: 2, meta: undefined },
			],
			{
				s1: [
					{ after: 1, to: 2, device: "a" },
					{ after: 0, to: 1, device: "b" },
				],
			},
		);
		assert.deepEqual(await backupsAt(listed, context), [{ device: "a", name: null, backedUpAt: null, sessions: 1 }]);
	});

	it("is none for a first server backup cut off before its first slot: nothing offered, refused", async () => {
		// Reviewers' reproduction (Astra, ERNDL-1269, recheck): an interrupted first backup left a store with no slot,
		// which was offered and "restored" as an empty Pi.
		const dir = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-restore-empty-")));
		try {
			const folder = join(dir, "backups");
			await mkdir(folder);
			const env = new NodeExecutionEnv({ cwd: dir });
			const remote = new FileSystemSyncRemote(env, folder);
			async function* cut() {
				yield Uint8Array.of(1);
				throw new Error("device lost during the first backup");
			}
			await assert.rejects(remote.putBatch("server-device", 0, 1, "device", cut(), context));
			assert.deepEqual(await backupsAt(remote, context), []);
			await assert.rejects(restorePi(join(dir, "restored"), remote, env, context), RestoreRefused);
		} finally {
			await rm(dir, { recursive: true, force: true });
		}
	});

	it("is refused into a data directory that holds anything: a restore writes a new Pi only", async () => {
		const dir = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-restore-full-")));
		try {
			const pi = join(dir, "pi");
			await mkdir(pi, { mode: 0o700 });
			await writeFile(join(pi, "something"), "");
			const remote = new FileSystemSyncRemote(new NodeExecutionEnv({ cwd: dir }), dir);
			await assert.rejects(restorePi(pi, remote, new NodeExecutionEnv({ cwd: dir }), context), RestoreRefused);
			assert.deepEqual(await readdir(pi), ["something"]);
		} finally {
			await rm(dir, { recursive: true, force: true });
		}
	});
});

describe("what a restore takes", () => {
	it("takes a session by the slot at its history's head, whatever order the listing has", async () => {
		// Reviewers' reproduction (Astra, ERNDL-1269, recheck; Opus S2): a folder listing its slots newest first made the
		// restore read the oldest slot's device as the owner, and leave the session out.
		const dir = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-restore-owner-")));
		const writer = await storeWithWriter();
		try {
			const folder = join(dir, "backups");
			await mkdir(folder);
			const env = new NodeExecutionEnv({ cwd: dir });
			// A file system listing `slots/` in descending order: no contract orders a listing.
			const files = new Proxy(env, {
				get: (target, key) =>
					key === "listDir"
						? async (...args: Parameters<typeof env.listDir>) => {
								const listed = await target.listDir(...args);
								if (listed.ok && args[0].endsWith("slots"))
									listed.value.sort((x, y) => y.name.localeCompare(x.name));
								return listed;
							}
						: bound(target, key),
			});
			const remote = new FileSystemSyncRemote(files, folder);
			const first = await writer.add(1);
			const put = async (name: string, after: number, device: string) =>
				remote.putBatch(name, after, writer.store.lastSeq, device, await archived(writer), context, {
					archive: true,
				});
			await put("server-new", 0, "new");
			await put("session", 0, "old");
			await writer.add(2);
			await put("session", first, "new");
			const restored = await restorePi(join(dir, "restored"), remote, env, context, "new");
			assert.deepEqual(restored.sessions, ["session"]);
		} finally {
			await writer.close();
			await rm(dir, { recursive: true, force: true });
		}
	});

	it("that fails hands out no more sessions and joins the pulls started before it rejects", async () => {
		// Reviewers' reproduction (Astra, ERNDL-1269, recheck): a failed pull rejected the restore while a sibling pull
		// still wrote into the data directory the caller would clean up.
		const dir = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-restore-join-")));
		const writer = await storeWithWriter();
		try {
			const folder = join(dir, "backups");
			await mkdir(folder);
			const env = new NodeExecutionEnv({ cwd: dir });
			const store = new FileSystemSyncRemote(env, folder);
			await writer.add(1);
			for (const name of ["server-me", "session1", "session2"]) {
				await store.putBatch(name, 0, writer.store.lastSeq, "me", await archived(writer), context, {
					archive: true,
				});
			}
			const reading = Promise.withResolvers<void>();
			const release = Promise.withResolvers<void>();
			let siblingDone = false;
			// session1's read fails once session2's is under way; session2's is held until released.
			const remote = new Proxy(store, {
				get: (target, key) =>
					key === "getBatch"
						? async (...args: Parameters<typeof store.getBatch>) => {
								if (args[0] === "session1") {
									await reading.promise;
									throw new Error("device read failed");
								}
								if (args[0] === "session2") {
									reading.resolve();
									await release.promise;
									const body = await target.getBatch(...args);
									siblingDone = true;
									return body;
								}
								return target.getBatch(...args);
							}
						: bound(target, key),
			});
			const restoring = restorePi(join(dir, "restored"), remote, env, context);
			await reading.promise;
			// The sibling still reads: the restore must not have rejected yet. Released, it finishes, then the restore
			// rejects with the first failure.
			const doneAtRejection = restoring.then(
				() => undefined,
				(error: unknown) => ({ error, siblingDone }),
			);
			release.resolve();
			const outcome = await doneAtRejection;
			assert.match(String(outcome?.error), /device read failed/);
			assert.equal(outcome?.siblingDone, true);
		} finally {
			await writer.close();
			await rm(dir, { recursive: true, force: true });
		}
	});
});

/** `target`'s member `key`, a method bound to `target` (a proxy forwarding it keeps the class's private fields). */
function bound(target: object, key: string | symbol): unknown {
	const value: unknown = Reflect.get(target, key, target);
	return typeof value === "function" ? value.bind(target) : value;
}
