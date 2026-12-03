// The backup plugin end to end, on p3's real server: whether the Pi is backed up and where backups go are stored, so
// they survive a restart and a reload of the plugin while the owner holds `Backups`; after the reload a folder target
// still opens. A session's worker (a process) backs it up: a person's message reaches the chosen folder through the
// server, the owner's list shows the session synced, and a restore from the folder holds what the session committed.
// The catch-up uploads sessions nobody opens once backup is on, and goes on after a restart in the middle.

import assert from "node:assert/strict";
import { cp, mkdir, mkdtemp, readdir, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { openNodeSqliteDatabase } from "@earendil-works/chord/sqlite/node";
import { FileSyncStateStore, pullSession } from "@earendil-works/chord/sync";
import {
	BACKGROUND_CONTEXT as context,
	sqliteBackend,
	ThisDevice,
	Transcript,
	until,
	withGranted,
} from "@earendil-works/p3/v1";
import { FileSystemSyncRemote, NodeExecutionEnv } from "@earendil-works/p3/v1/server";
import { testServer } from "@earendil-works/p3/v1/testing";
import { newSession, scriptFaux } from "../../../test/support.ts";
import { eventually, within } from "../../../test/until.ts";
import { Backups, BackupsList } from "../contract.ts";

/** The tests' faux login, a plugin under test of a root of its own. */
const FAUX = fileURLToPath(new URL("../../../test/plugins/faux-login/", import.meta.url));

describe("whether the Pi is backed up", () => {
	it("is kept across a restart", async () => {
		const first = await testServer({}, context);
		const dir = await mkdtemp(join(tmpdir(), "p3-backup-restart-"));
		let t = first;
		try {
			const backups = async () => (await t.client(context)).get(Backups, {}, context);
			await (await backups()).setEnabled(true, context);
			const target = await folderTarget(t, join(dir, "backups"));
			await (await backups()).setTarget(target, context);
			const chosen = (await backups()).target.value;
			t = await first.restart(context);
			assert.equal((await backups()).enabled.value, true);
			// The target and its id: sessions keep their upload bookmarks by it.
			assert.deepEqual((await backups()).target.value, chosen);
			assert.deepEqual(chosen, { id: chosen?.id, ...target });
		} finally {
			await t.close(context);
			await rm(dir, { recursive: true, force: true });
		}
	});

	it("is kept through a reload of the plugin while the owner holds it", async () => {
		// A copy of the built-in plugins, so the test can edit the backup plugin as a person would.
		const dir = await mkdtemp(join(tmpdir(), "p3-backup-reload-"));
		const builtIn = join(dir, "built-in");
		await cp(fileURLToPath(new URL("../../", import.meta.url)), builtIn, { recursive: true });
		const t = await testServer({ builtIn }, context);
		try {
			const backups = await (await t.client(context)).get(Backups, {}, context);
			await backups.setEnabled(true, context);
			const target = await folderTarget(t, join(dir, "backups"));
			await backups.setTarget(target, context);
			const chosen = backups.target.value;
			const file = join(builtIn, "backup", "server.ts");
			await writeFile(file, `${await readFile(file, "utf8")}\n// edited\n`);
			await until(t.plugins, (marks) => marks.dirty.length > 0, within("the watcher's marks", context, 10_000));
			await t.apply(context);
			await until(backups.state, (state) => state.kind === "live", within("Backups live again", context));
			assert.equal(backups.enabled.value, true);
			assert.deepEqual(backups.target.value, chosen);
			// It still works after the reload: the folder target type is there again.
			await backups.setEnabled(false, context);
			assert.equal(backups.enabled.value, false);
			await backups.setTarget(target, context);
			assert.deepEqual(t.errors, []);
		} finally {
			await t.close(context);
			await rm(dir, { recursive: true, force: true });
		}
	});
});

describe("a session's backup", () => {
	it("reaches the folder once a person sends a message; the owner sees it synced; a restore holds it", async () => {
		const dir = await realpath(await mkdtemp(join(tmpdir(), "p3-backup-session-")));
		const t = await testServer({ plugins: [FAUX] }, context);
		try {
			const client = await t.client(context);
			const backups = await client.get(Backups, {}, context);
			const target = join(dir, "target");
			await backups.setTarget(await folderTarget(t, target), context);
			await backups.setEnabled(true, context);
			const session = await newSession(client, "backed up", context);
			await scriptFaux(t.host, session, [{ when: "hello", reply: [{ kind: "text", text: "hi" }] }], context);
			await client.root(async (ctx) => {
				const transcript = withGranted(await ctx.get(Transcript, { session }), "send")!;
				await transcript.send({ text: "hello", requestId: "hello" }, ctx);
			}, context);
			// The whole path, not its speed: urgency is pinned in the worker's test (a server starting under load is slow).
			const slots = await eventually(
				() => readdir(join(target, session, "slots")).catch(() => []),
				(names) => names.length > 0,
				30_000,
			);
			assert.ok(slots.length > 0);
			const synced = await eventually(
				() =>
					client.root(async (ctx) => {
						const list = await ctx.get(BackupsList, { view: "e2e", state: "synced" });
						return (await list.list.watch(ctx)).value.rows.map((row) => row.session);
					}, context),
				(sessions) => sessions.includes(session),
				30_000,
			);
			assert.ok(synced.includes(session));
			// A restore from the folder: the session's history as the folder holds it, into an empty store.
			const files = new NodeExecutionEnv({ cwd: dir });
			const head = JSON.parse(await readFile(join(target, session, "head.json"), "utf8")).head;
			const restored = await pullSession({
				sessionId: session,
				store: new FileSystemSyncRemote(files, target),
				local: {
					kind: "empty",
					backend: sqliteBackend(await openNodeSqliteDatabase(join(dir, "restored.sqlite"))),
				},
				state: new FileSyncStateStore(files, join(dir, "restore-state")),
				context,
			});
			try {
				assert.ok(head > 0);
				assert.equal(restored.store.lastSeq, head);
			} finally {
				await restored.store.close(context);
			}
		} finally {
			await t.close(context);
			await rm(dir, { recursive: true, force: true });
		}
	});
});

describe("the catch-up", () => {
	it("uploads sessions nobody opens once backup is on, going on after a restart in the middle", async () => {
		const dir = await realpath(await mkdtemp(join(tmpdir(), "p3-backup-catch-up-")));
		const first = await testServer({ plugins: [FAUX] }, context);
		let t = first;
		try {
			const sessions: string[] = [];
			for (const name of ["one", "two", "three"]) {
				const client = await t.client(context);
				const session = await newSession(client, name, context);
				await scriptFaux(t.host, session, [{ when: "hello", reply: [{ kind: "text", text: "hi" }] }], context);
				await client.root(async (ctx) => {
					const transcript = withGranted(await ctx.get(Transcript, { session }), "send")!;
					await transcript.send({ text: "hello", requestId: "hello" }, ctx);
				}, context);
				sessions.push(session);
			}
			// A restart: no worker runs, as for sessions nobody opened since.
			t = await first.restart(context);
			const target = join(dir, "target");
			const backups = async () => (await t.client(context)).get(Backups, {}, context);
			await (await backups()).setTarget(await folderTarget(t, target), context);
			await (await backups()).setEnabled(true, context);
			// Finished slots only: one being written is a `.tmp` file until it is complete.
			const slotsOf = async (session: string) =>
				(await readdir(join(target, session, "slots")).catch(() => [] as string[])).filter((name) =>
					name.endsWith(".json"),
				);
			const caughtUp = async () => (await Promise.all(sessions.map(slotsOf))).filter((slots) => slots.length > 0);
			await eventually(caughtUp, (done) => done.length > 0, 30_000);
			const before = await Promise.all(sessions.map(slotsOf));
			// Another restart, the catch-up under way: it goes on with the sessions left.
			t = await t.restart(context);
			await eventually(caughtUp, (done) => done.length === sessions.length, 60_000);
			// A session caught up before the restart got nothing more: no commit since.
			for (const [i, slots] of before.entries()) {
				if (slots.length > 0) assert.deepEqual((await slotsOf(sessions[i]!)).sort(), [...slots].sort());
			}
		} finally {
			await t.close(context);
			await rm(dir, { recursive: true, force: true });
		}
	});
});

/** A folder target on this device: the folder `path`, made here. */
async function folderTarget(t: Awaited<ReturnType<typeof testServer>>, path: string) {
	await mkdir(path, { recursive: true });
	const device = await (await t.client(context)).get(ThisDevice, {}, context);
	const machine = await until(device.machine, (id) => id !== "", within("this device's machine", context));
	return { type: "folder", settings: { machine, path } };
}
