// The restore of a Pi (`restore.ts`):
// - end to end: a Pi on p3's real server backs up two sessions and a third it then deletes to a folder, beside a
//   session another Pi backs up there; the restore writes it into a new data directory, and a server started there has
//   the two sessions (the deleted one stays gone, the other Pi's is not taken), each with its sync state where its
//   uploads look, so a new message goes up in the same history (no copy);
// - which backup: a folder with two Pis' backups is refused without a device named, naming both, and with a device it
//   does not hold; `backupsAt` lists both;
// - a data directory that holds anything is refused: a restore writes a new Pi only.

import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readdir, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, ThisDevice, Transcript, until, withGranted } from "@earendil-works/p3/v1";
import {
	FileSystemSyncRemote,
	NodeExecutionEnv,
	ServerRuntime,
	SessionsStore,
	ThingsStore,
} from "@earendil-works/p3/v1/server";
import { testServer } from "@earendil-works/p3/v1/testing";
import { newSession, scriptFaux } from "../../../test/support.ts";
import { eventually, within } from "../../../test/until.ts";
import { Backups } from "../contract.ts";
import { BackupDevice } from "../device.ts";
import { backupsAt, RestoreRefused, restorePi } from "../restore.ts";

/** The tests' faux login, a plugin under test of a root of its own. */
const FAUX = fileURLToPath(new URL("../../../test/plugins/faux-login/", import.meta.url));

/** A finished slot's names in the folder's store `name`. */
async function slotsOf(folder: string, name: string): Promise<string[]> {
	return (await readdir(join(folder, name, "slots")).catch(() => [] as string[])).filter((slot) =>
		slot.endsWith(".json"),
	);
}

describe("a Pi restored", () => {
	it("has its sessions back, a deleted one gone, and goes on uploading the same history", async () => {
		const dir = await realpath(await mkdtemp(join(tmpdir(), "p3-restore-")));
		const folder = join(dir, "backups");
		await mkdir(folder);
		const first = await testServer({ plugins: [FAUX] }, context);
		let second: Awaited<ReturnType<typeof testServer>> | undefined;
		try {
			const client = await first.client(context);
			const device = await client.get(ThisDevice, {}, context);
			const machine = await until(device.machine, (id) => id !== "", within("this device's machine", context));
			const backups = await client.get(Backups, {}, context);
			await backups.setTarget({ type: "folder", settings: { machine, path: folder } }, context);
			await backups.setEnabled(true, context);
			const sessions: string[] = [];
			for (const name of ["one", "two", "gone"]) {
				const session = await newSession(client, name, context);
				await scriptFaux(first.host, session, [{ when: "hello", reply: [{ kind: "text", text: "hi" }] }], context);
				await client.root(async (ctx) => {
					const transcript = withGranted(await ctx.get(Transcript, { session }), "send")!;
					await transcript.send({ text: "hello", requestId: "hello" }, ctx);
				}, context);
				await eventually(
					() => slotsOf(folder, session),
					(slots) => slots.length > 0,
				);
				sessions.push(session);
			}
			const [one, two, gone] = sessions as [string, string, string];
			await first.host.root(
				async (ctx) => (await ctx.get(ThingsStore, {})).removeWorkspace({ workspace: gone }, ctx),
				context,
			);
			await eventually(
				() => existsSync(join(folder, gone)),
				(there) => !there,
			);
			// The server store up to date, its deletion of "gone" included: its bookmark at its latest commit (a status of
			// synced may be one from before the deletion).
			const serverStore = (await first.host.registry(ServerRuntime, context)).value.store;
			const ours = await first.host.root(async (ctx) => (await ctx.get(BackupDevice, {})).device.value, context);
			const targetId = (await client.get(Backups, {}, context)).target.value!.id;
			const bookmark = join(first.dataDir, "backup", targetId, `server-${ours}.json`);
			await eventually(
				async () => JSON.parse(await readFile(bookmark, "utf8").catch(() => "{}")).syncedHead,
				(head) => head === serverStore.lastSeq,
			);
			const before = await slotsOf(folder, one);
			await first.close(context);
			// A session another Pi backs up to the same folder: its latest slot is that Pi's, so it is not restored.
			const elsewhere = new FileSystemSyncRemote(new NodeExecutionEnv({ cwd: folder }), folder);
			const slot = (async function* () {
				yield new TextEncoder().encode("{}\n");
			})();
			await elsewhere.putBatch("another-pis-session", 0, 1, "another-device", slot, context);

			const restored = join(dir, "restored");
			const remote = new FileSystemSyncRemote(new NodeExecutionEnv({ cwd: folder }), folder);
			const done = await restorePi(restored, remote, new NodeExecutionEnv({ cwd: dir }), context);
			assert.deepEqual([...done.sessions].sort(), [one, two].sort());
			second = await testServer({ plugins: [FAUX], dataDir: restored }, context);
			const all = await second.host.root(async (ctx) => (await ctx.get(SessionsStore, {})).all({}, ctx), context);
			assert.deepEqual(
				[one, two].every((session) => all.includes(session)),
				true,
			);
			assert.equal(all.includes(gone), false);
			// Each session's sync state where its uploads look: a new message goes up after what it had, no copy made.
			const again = await second.client(context);
			await scriptFaux(second.host, one, [{ when: "again", reply: [{ kind: "text", text: "back" }] }], context);
			await again.root(async (ctx) => {
				const transcript = withGranted(await ctx.get(Transcript, { session: one }), "send")!;
				await transcript.send({ text: "again", requestId: "again" }, ctx);
			}, context);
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

describe("which backup", () => {
	it("is refused without a device when the folder holds several Pis', and with one it does not hold", async () => {
		const dir = await realpath(await mkdtemp(join(tmpdir(), "p3-restore-choose-")));
		try {
			const folder = join(dir, "backups");
			const files = new NodeExecutionEnv({ cwd: folder });
			await mkdir(folder);
			const remote = new FileSystemSyncRemote(files, folder);
			for (const device of ["a", "b"]) {
				const body = (async function* () {})();
				await remote.putBatch(`server-${device}`, 0, 1, device, body, context, { archive: true }).catch(() => {});
				await mkdir(join(folder, `server-${device}`), { recursive: true });
				await writeFile(join(folder, `server-${device}`, "head.json"), "{}");
			}
			assert.deepEqual((await backupsAt(remote, context)).sort(), ["a", "b"]);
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
			await rm(dir, { recursive: true, force: true });
		}
	});

	it("is refused into a data directory that holds anything: a restore writes a new Pi only", async () => {
		const dir = await realpath(await mkdtemp(join(tmpdir(), "p3-restore-full-")));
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
