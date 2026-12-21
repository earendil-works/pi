// The backup plugin end to end, on Pi Roam's real server: whether the Pi is backed up and where backups go are stored,
// so they survive a restart and a reload of the plugin while the owner holds the backup thing; after the reload a
// folder target still opens. A session's worker (a process) backs it up: what its store commits (here through the probe
// plugin's writer, until the transcript lands: ERNDL-1267) reaches the chosen folder through the server, the owner's
// list shows the session synced, and a restore from the folder holds what the session committed. The catch-up uploads
// sessions nobody opens once backup is on, and goes on after a restart in the middle. A Pi whose stored backup is on
// to a folder starts under device policy locking backup off: while the lock is applied nothing uploads (the server's
// store, the sessions the catch-up would walk), and once it is in force backup is off with the folder still empty; a
// lock from pi.json is kept through a reload of the plugin while the owner holds the backup thing.
// roam-test: heavy (launches a copy of Pi Roam or applies with builds: a few at once, scripts/test-plan.ts)

import assert from "node:assert/strict";
import { mkdir, mkdtemp, readdir, readFile, realpath, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { openNodeSqliteDatabase } from "@earendil-works/chord/sqlite/node";
import { FileSyncStateStore, pullSession } from "@earendil-works/chord/sync";
import {
	type Context,
	BACKGROUND_CONTEXT as context,
	type Host,
	isChordError,
	type PiRoamPrincipal,
	type SessionId,
	sessionOf,
	sqliteBackend,
	until,
	type WithTicks,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import {
	FileSystemSyncRemote,
	makeWorkspace,
	NodeExecutionEnv,
	ServerRuntime,
	Things,
} from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { ids, owner as machineOwner, type TestServer, testServer, within } from "@earendil-works/pi-roam/v1/testing";
import { BackupProbe } from "../../../test/plugins/backup-probe/contract.ts";
import { onlyBuiltIns } from "../../../test/support.ts";
import { kindE2E, restarted } from "../../../test/things/kind-e2e.ts";
import { lockedAnewOn, lockedOn, lockRegistration } from "../../../test/things/kind-server.ts";
import { eventually } from "../../../test/until.ts";
import { warmWorkers } from "../../../test/worker-cache.ts";
import { CATCH_UP_WALKS } from "../catch-up.ts";
import { BackupKind, type TargetChoice } from "../contract.ts";
import { BackupsList } from "../own.ts";
import { backupOf, oneOf } from "./backup-world.ts";

/**
 * The guard of a case whose work is builds, CPU-bound: its reload builds and applies the plugin: 41-117 s in the gates
 * (median 74) (ERNDL-1516; ERNDL-1515 would cut the work). A hang still fails it.
 */
const BUILDS = { timeout: 600_000 };

/** The probe plugin: a session worker's writer. */
const PROBE = fileURLToPath(new URL("../../../test/plugins/backup-probe/", import.meta.url));

/** The other target's registry: even a Pi backing up to a folder loads the Radius target. */
const RADIUS_ACCESS = fileURLToPath(new URL("../../../test/plugins/radius-access/", import.meta.url));

/** Who makes the tests' sessions. */
const BY = { kind: "plugin", plugin: ids.plugin("roam-test-backup-probe") } as const;

/** The folder target uses This device. Only the cases with sessions need the runner and the probe's worker. */
const folderServer = { leaveOut: onlyBuiltIns("backup", "environments"), bases: "installed" } as const;
const sessionServer = {
	// Sessions contributes to files (`PlaceFolders`): a real Pi always has files with sessions.
	leaveOut: onlyBuiltIns("backup", "environments", "sessions", "files", "runner", "harness", "mentions"),
	bases: "installed",
	plugins: [PROBE, RADIUS_ACCESS],
} as const;

describe("whether the Pi is backed up", () => {
	it("is kept across a restart", async () => {
		const first = await testServer({ ...folderServer, plugins: [RADIUS_ACCESS] }, context);
		const dir = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-backup-restart-")));
		let t = first;
		try {
			await asOwner(t, (backup, ctx) => backup.setEnabled(true, ctx));
			const target = await folderTarget(t, join(dir, "backups"));
			await asOwner(t, (backup, ctx) => backup.setTarget(target, ctx));
			const chosen = await asOwner(t, async (backup) => backup.target.value);
			t = await first.restart(context);
			assert.equal(await asOwner(t, async (backup) => backup.enabled.value), true);
			// The target and its id: sessions keep their upload bookmarks by it.
			assert.deepEqual(await asOwner(t, async (backup) => backup.target.value), chosen);
			assert.deepEqual(chosen, { target: chosen?.target, ...target });
		} finally {
			await t.close(context);
			await rm(dir, { recursive: true, force: true });
		}
	});

	it("is kept through a reload of the plugin while the owner holds it", BUILDS, async () => {
		const e = await kindE2E(["backup"], context, [RADIUS_ACCESS], folderServer);
		const { t } = e;
		try {
			const client = await t.client(await machineOwner(t, context), context);
			const backup = await held(t, client);
			await backup.setEnabled(true, context);
			const target = await folderTarget(t, join(t.home, "backups"));
			await backup.setTarget(target, context);
			const chosen = backup.target.value;
			const applied = await e.reload("backup");
			assert.deepEqual(restarted(applied, BackupKind.name), { changed: ["backup"], restarted: 1 });
			await until(backup.state, (state) => state.kind === "live", within("the backup live again", context));
			assert.equal(backup.enabled.value, true);
			assert.deepEqual(backup.target.value, chosen);
			// It still works after the reload: the folder target type is there again.
			await backup.setEnabled(false, context);
			assert.equal(backup.enabled.value, false);
			await backup.setTarget(target, context);
			assert.deepEqual(t.errors, []);
		} finally {
			await e.close();
		}
	});
});

describe("a lock from pi.json on backup", () => {
	it(
		"is kept through a reload of the plugin while the owner holds it: in force again, the owner's on refused",
		BUILDS,
		async () => {
			const e = await kindE2E(["backup"], context, [RADIUS_ACCESS], folderServer);
			const { t } = e;
			try {
				const kinds = { [BackupKind.name]: { value: { enabled: false }, lock: true } };
				await writeFile(join(t.dataDir, "pi.json"), JSON.stringify({ kinds }), { mode: 0o600 });
				await lockedOn(t.host, BackupKind.name, "in force");
				const before = await lockRegistration(t.host, BackupKind.name);
				const client = await t.client(await machineOwner(t, context), context);
				const backup = await held(t, client);
				const applied = await e.reload("backup");
				assert.deepEqual(restarted(applied, BackupKind.name), { changed: ["backup"], restarted: 1 });
				await lockedAnewOn(t.host, BackupKind.name, before, "in force again for the new registration");
				await until(backup.state, (state) => state.kind === "live", within("the backup live again", context));
				assert.equal(backup.enabled.value, false);
				const turned = await backup.setEnabled(true, context).then(
					() => "turned on",
					(error: unknown) => (isChordError(error) ? error.code : String(error)),
				);
				assert.equal(turned, "forbidden", "the owner's on refused by the lock");
				assert.deepEqual(t.errors, []);
			} finally {
				await e.close();
			}
		},
	);
});

describe("a session's backup", () => {
	it("reaches the folder once the session's store commits; the owner sees it synced; a restore holds it", async () => {
		const dir = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-backup-session-")));
		// A worker in use stays up for minutes; the test server's default 300 ms would stop it before its first flush (5
		// s after a commit that is not urgent), and its commit would wait for the catch-up.
		const t = await testServer({ ...sessionServer, idleMs: 30_000 }, context);
		try {
			await warmWorkers((await t.host.registry(ServerRuntime, context)).value.cacheDir);
			const target = join(dir, "target");
			const choice = await folderTarget(t, target);
			await asOwner(t, (backup, ctx) => backup.setTarget(choice, ctx));
			await asOwner(t, (backup, ctx) => backup.setEnabled(true, ctx));
			const session = await newSession(t, "backed up");
			await write(t, session, 1);
			// The whole path, not its speed: urgency is pinned in the worker's test (a server starting under load is
			// slow).
			const slots = await eventually(
				() => readdir(join(target, session, "slots")).catch(() => []),
				(names) => names.length > 0,
			);
			assert.ok(slots.length > 0);
			const owner = await t.client(await machineOwner(t, context), context);
			const pi = await (await t.host.get(Things, {}, context)).pi({}, context);
			const backup = backupOf(await oneOf(t, BackupKind.name));
			const synced = await owner.root(async (ctx) => {
				const thing = withTicks(await ctx.get(BackupKind.contract, { workspace: pi, thing: backup }), "manage");
				const chosen = thing?.target.value?.target;
				assert.ok(chosen);
				const list = await ctx.get(BackupsList, {
					workspace: pi,
					backup,
					screen: "e2e",
					target: chosen,
					state: "synced",
				});
				const synced = await until(
					list.list,
					({ rows }) => rows.some((row) => row.session === session),
					within("the session synced", ctx),
				);
				return synced.rows.map((row) => row.session);
			}, context);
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
		const dir = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-backup-catch-up-")));
		const first = await testServer({ ...sessionServer, recording: "recorded" }, context);
		let t = first;
		try {
			await warmWorkers((await t.host.registry(ServerRuntime, context)).value.cacheDir);
			const sessions: SessionId[] = [];
			for (const name of ["one", "two", "three"]) sessions.push(await newSession(t, name));
			await Promise.all(sessions.map((session) => write(t, session, 1)));
			// A restart: no worker runs, as for sessions nobody opened since.
			t = await first.restart(context);
			const target = join(dir, "target");
			const choice = await folderTarget(t, target);
			await asOwner(t, (backup, ctx) => backup.setTarget(choice, ctx));
			await asOwner(t, (backup, ctx) => backup.setEnabled(true, ctx));
			// Finished slots only: one being written is a `.tmp` file until it is complete.
			const slotsOf = async (session: SessionId) =>
				(await readdir(join(target, session, "slots")).catch(() => [] as string[])).filter((name) =>
					name.endsWith(".json"),
				);
			const caughtUp = async () => (await Promise.all(sessions.map(slotsOf))).filter((slots) => slots.length > 0);
			await eventually(caughtUp, (done) => done.length > 0);
			assert.ok(t.count(CATCH_UP_WALKS) > 0, "the catch-up walked");
			const before = await Promise.all(sessions.map(slotsOf));
			// Another restart, the catch-up under way: it goes on with the sessions left.
			t = await t.restart(context);
			await eventually(caughtUp, (done) => done.length === sessions.length);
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

describe("a stored backup on, started under device policy's off", () => {
	it("uploads nothing while the lock is applied, and is off once it is in force", async () => {
		const dir = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-backup-locked-")));
		const admin = join(dir, "admin");
		await mkdir(admin, { mode: 0o700 });
		const first = await testServer({ ...sessionServer, admin: { folder: admin } }, context);
		let second: TestServer | undefined;
		try {
			await warmWorkers((await first.host.registry(ServerRuntime, context)).value.cacheDir);
			const sessions: SessionId[] = [];
			for (const name of ["one", "two"]) sessions.push(await newSession(first, name));
			await Promise.all(sessions.map((session) => write(first, session, 1)));
			// On, to a folder that can't be reached meanwhile: stored on/A with nothing uploaded.
			const target = join(dir, "target");
			const choice = await folderTarget(first, target);
			await asOwner(first, (backup, ctx) => backup.setTarget(choice, ctx));
			await rename(target, `${target}-away`);
			await asOwner(first, (backup, ctx) => backup.setEnabled(true, ctx));
			await first.stop(context);
			// The folder back, and device policy locking backup off, before the next start.
			await rename(`${target}-away`, target);
			const kinds = { [BackupKind.name]: { value: { enabled: false }, lock: true } };
			await writeFile(join(admin, "pi.json"), JSON.stringify({ kinds }), { mode: 0o600 });
			second = await testServer(
				{ ...sessionServer, admin: { folder: admin }, dataDir: first.dataDir, recording: "recorded" },
				context,
			);
			await lockedOn(second.host, BackupKind.name, "device policy's off in force");
			assert.equal(await asOwner(second, async (backup) => backup.enabled.value), false);
			assert.deepEqual(await readdir(target), [], "nothing uploaded: no server store, no session");
			assert.equal(second.count(CATCH_UP_WALKS), 0, "no catch-up walk");
			assert.deepEqual(second.errors, []);
		} finally {
			await second?.close(context);
			await first.close(context);
			await rm(dir, { recursive: true, force: true });
		}
	});
});

/** The backup thing as its Manage holder holds it: every member. */
type Managed = WithTicks<typeof BackupKind.contract, ["manage"]>;

/** The backup thing, held through `client` (a page's link) as its principal, the owner. */
async function held(t: TestServer, client: Host<PiRoamPrincipal>): Promise<Managed> {
	const pi = await (await t.host.get(Things, {}, context)).pi({}, context);
	const ref = await client.get(
		BackupKind.contract,
		{ workspace: pi, thing: await oneOf(t, BackupKind.name) },
		context,
	);
	const managed = withTicks(ref, "manage");
	if (managed === undefined) throw new Error("e2e: the owner holds the backup thing without Manage");
	return managed;
}

/** Runs `fn` with the backup thing held by the owner through a client of their own. */
async function asOwner<T>(t: TestServer, fn: (backup: Managed, context: Context) => Promise<T>): Promise<T> {
	const client = await t.client(await machineOwner(t, context), context);
	try {
		return await fn(await held(t, client), context);
	} finally {
		await client.close(context);
	}
}

/** A folder target on this device: the folder `path`, made here. */
async function folderTarget(t: TestServer, path: string): Promise<TargetChoice> {
	await mkdir(path, { recursive: true });
	return { type: "folder", settings: { machine: await oneOf(t, ThisDevice.name), path } };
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
