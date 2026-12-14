// Restoring a new Pi from a backup through the backup thing (`onboarding.ts`):
// - plugin tier, a folder on this device: a Pi is new until it has a session (anywhere, archived too), a workspace
//   of another kind leaving it new; the backups in a folder are listed by device; a restore on a Pi that is not new is refused, nothing staged; one of a device the folder holds none of is refused, nothing staged, and a
//   restore after it goes through; a restore writes the restored Pi into the staging folder, marked complete, the
//   running Pi's own data untouched, then asks for the restart; a second restore is refused once one is staged; a
//   server no supervisor runs is refused before anything is staged (its restart would only stop it);
// - end to end on p4's real server: a Pi backs up a session to a folder; a fresh Pi restores it through its backup
//   thing, and once restarted (the base's `takeStaged`) it is that Pi, the session there; what the fresh Pi set up
//   before the restore is carried over and applied once (`carry-over.ts`), and the restored Pi, its own vault key on
//   another machine and the owner going on without it, keeps secrets with the fresh Pi's.

import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readdir, readFile, realpath, rm } from "node:fs/promises";
import { hostname, tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, type P4Principal, sessionOf, until, withTicks } from "@earendil-works/p4/v1";
import { ThisDevice } from "@earendil-works/p4/v1/environments";
import { FileVaultKind, VaultRecovery } from "@earendil-works/p4/v1/secrets";
import {
	FileSyncStateStore,
	FileSystemSyncRemote,
	makeWorkspace,
	NodeExecutionEnv,
	OneThing,
	ServerRuntime,
	stagedDir,
	Things,
	uploadSession,
} from "@earendil-works/p4/v1/server";
import { Secrets, withSecret } from "@earendil-works/p4/v1/server/secrets";
import { SessionWorkspace } from "@earendil-works/p4/v1/sessions";
import {
	ids,
	owner as machineOwner,
	refused,
	type TestServer,
	testServer,
	thingsStore,
	within,
} from "@earendil-works/p4/v1/testing";
import { BackupProbe, CarryProbe } from "../../../test/plugins/backup-probe/contract.ts";
import { storeWithWriter } from "../../../test/store-with-writer.ts";
import { BY } from "../../../test/things/kind-server.ts";
import { SPACES, TestArea } from "../../../test/things/kinds.ts";
import { eventually } from "../../../test/until.ts";
import { CARRY_OVER_FILE } from "../carry-over.ts";
import type { TargetChoice } from "../contract.ts";
import { BackupKind } from "../contract.ts";
import { BackupDevice } from "../device.ts";
import {
	archive,
	asOwner,
	type BackupWorld,
	folderChoice,
	type Managed,
	newSession,
	oneOf,
	withBackup,
} from "./backup-world.ts";

/**
 * Backs up a Pi's server store as device `device` into the world's folder: a store of three commits, uploaded as
 * `server-<device>` (what a Pi's backup leaves there, here with no sessions).
 */
async function backedUp(world: BackupWorld, device: string): Promise<void> {
	const opened = await storeWithWriter();
	const state = await mkdtemp(join(tmpdir(), "p4-onboarding-state-"));
	try {
		for (const n of [1, 2, 3]) await opened.add(n);
		const files = new NodeExecutionEnv({ cwd: world.folder });
		await uploadSession({
			sessionId: `server-${device}`,
			device,
			source: opened.store,
			store: new FileSystemSyncRemote(files, world.folder),
			state: new FileSyncStateStore(files, state),
			context,
		});
	} finally {
		await opened.close();
		await rm(state, { recursive: true, force: true });
	}
}

/** Restores device `device`'s backup from the world's folder, as the owner, on a server a supervisor runs. */
async function restore(world: BackupWorld, device: string): Promise<null> {
	await supervise(world.t.host);
	return asOwner(world, (backup, ctx) => backup.restore({ target: folderChoice(world), device }, ctx));
}

/**
 * Has `host`'s server runtime say a supervisor runs it (`p4 start`): the plugin tier's and the test server's say none.
 * Undone after each case.
 */
async function supervise(host: TestServer["host"]): Promise<void> {
	// The runtime is a plain object the test servers made; `supervised` is read-only to plugins, not to its maker.
	const runtime = (await host.registry(ServerRuntime, context)).value as { supervised: boolean };
	if (runtime.supervised) return;
	runtime.supervised = true;
	undo.push(() => {
		runtime.supervised = false;
	});
}

/** What `supervise` undoes after each case. */
const undo: (() => void)[] = [];

afterEach(() => {
	for (const each of undo.splice(0)) each();
});

/** Whether anything is staged in the world's data directory. */
const staged = (world: BackupWorld) => existsSync(stagedDir(world.dataDir));

describe("whether a Pi is new", () => {
	it("is new with what its first start made", async () => {
		await withBackup(async (world) => {
			assert.equal(await isNew(world), true, "a fresh Pi is new");
		});
	});

	it("is not new with a session, archived too", async () => {
		await withBackup(async (world) => {
			const session = await newSession(world, "one");
			assert.equal(await isNew(world), false, "a session makes it used");
			await archive(world, session);
			assert.equal(await isNew(world), false, "an archived session still makes it used");
		});
	});

	it("is new with a workspace of another kind and no session", async () => {
		await withBackup(
			async (world) => {
				const store = await thingsStore(world.t.host, context);
				const args = { kind: TestArea.name, workspace: world.pi, name: "Family", input: {}, by: BY };
				await store.makeWorkspace(args, context);
				assert.equal(await isNew(world), true, "only a session makes it used");
			},
			// The things store's test area: a workspace kind that is no session.
			[SPACES],
		);
	});
});

/** Whether the world's Pi is new, as its owner asks. */
const isNew = (world: BackupWorld) => asOwner(world, (backup, ctx) => backup.isNew({}, ctx));

describe("the backups in a folder", () => {
	it("are listed by device, with no name where their store gave none, each with when it last backed up", async () => {
		await withBackup(async (world) => {
			await backedUp(world, "a");
			await backedUp(world, "b");
			const found = await asOwner(world, (backup, ctx) => backup.backupsIn(folderChoice(world), ctx));
			assert.deepEqual(
				[...found]
					.sort((x, y) => x.device.localeCompare(y.device))
					.map(({ device, name, sessions }) => ({ device, name, sessions })),
				[
					{ device: "a", name: null, sessions: 0 },
					{ device: "b", name: null, sessions: 0 },
				],
			);
			assert.ok(
				found.every(({ backedUpAt }) => typeof backedUpAt === "number"),
				"the time of each one's slot",
			);
		});
	});
});

describe("a restore", () => {
	it("is refused on a Pi that is not new, nothing staged", async () => {
		await withBackup(async (world) => {
			await backedUp(world, "a");
			await newSession(world, "one");
			await refused(restore(world, "a"), "invalid", "notNewPi");
			assert.equal(staged(world), false, "a refused restore stages nothing");
		});
	});

	it("of a device the folder holds no backup of is refused, nothing staged, and one after it goes through", async () => {
		await withBackup(async (world) => {
			await backedUp(world, "a");
			await refused(restore(world, "z"), "invalid", "noBackupThere");
			assert.equal(staged(world), false, "a refused restore stages nothing");
			await restore(world, "a");
			assert.equal(staged(world), true, "the restore after a refused one is staged");
		});
	});

	it("writes the restored Pi into the staging folder, marked complete, the running Pi's data untouched, then restarts", async (t) => {
		await withBackup(async (world) => {
			await backedUp(world, "a");
			const runtime = (await world.t.host.registry(ServerRuntime, context)).value;
			const restart = t.mock.method(runtime, "restart", () => {});
			const entries = async () => (await readdir(world.dataDir)).filter((name) => name !== "staged").sort();
			const before = await entries();
			await restore(world, "a");
			const there = await readdir(stagedDir(world.dataDir));
			assert.ok(there.includes(".complete"), "the staged Pi is marked complete");
			assert.ok(existsSync(join(stagedDir(world.dataDir), "server", "store.sqlite")), "its server store is staged");
			assert.deepEqual(await entries(), before, "the running Pi's own data is untouched");
			await eventually(
				() => restart.mock.callCount(),
				(calls) => calls === 1,
			);
		});
	});

	it("is refused on a server no supervisor runs, nothing staged: its restart would only stop it", async () => {
		await withBackup(async (world) => {
			// Page audit round 2: a foreground `p4 server` staged the restore and stopped, the page waiting for it forever.
			await backedUp(world, "a");
			await refused(
				asOwner(world, (backup, ctx) => backup.restore({ target: folderChoice(world), device: "a" }, ctx)),
				"invalid",
				"notSupervised",
			);
			assert.equal(staged(world), false, "nothing staged");
		});
	});

	it("is refused while one is staged: the staging folder is one", async () => {
		await withBackup(async (world) => {
			await backedUp(world, "a");
			await restore(world, "a");
			await refused(restore(world, "a"), "invalid", "restoring");
		});
	});
});

/** The probe plugin: a session worker's writer. */
const PROBE = fileURLToPath(new URL("../../../test/plugins/backup-probe/", import.meta.url));

/** Who makes the end-to-end case's session. */
const PROBE_BY = { kind: "plugin", plugin: ids.plugin("p4-test-backup-probe") } as const;

/** Runs `fn` with the backup thing held by `t`'s owner, through a client of theirs. */
async function heldByOwner<T>(t: TestServer, fn: (backup: Managed) => Promise<T>): Promise<T> {
	const { person, name } = await machineOwner(t, context);
	const owner: P4Principal = { kind: "person", person, name };
	const client = await t.client(owner, context);
	try {
		const pi = await (await t.host.get(Things, {}, context)).pi({}, context);
		const thing = await oneOf(t, BackupKind.name);
		const backup = withTicks(await client.get(BackupKind.contract, { workspace: pi, thing }, context), "manage");
		if (backup === undefined) throw new Error("onboarding test: the owner holds the backup thing without Manage");
		return await fn(backup);
	} finally {
		await client.close(context);
	}
}

/** This device's folder `path` on `t`, as a folder target's choice. */
async function folderOn(t: TestServer, path: string): Promise<TargetChoice> {
	return { type: "folder", settings: { machine: await oneOf(t, ThisDevice.name), path } };
}

describe("a new Pi restored and restarted", () => {
	it("is the backed-up Pi, its session there", async () => {
		const dir = await realpath(await mkdtemp(join(tmpdir(), "p4-onboarding-")));
		const folder = join(dir, "backups");
		await mkdir(folder);
		// Workers stay up past their first flush (the test server's 300 ms would stop them first).
		const old = await testServer({ plugins: [PROBE], idleMs: 30_000 }, context);
		let fresh: TestServer | undefined;
		try {
			const choice = await folderOn(old, folder);
			await heldByOwner(old, async (backup) => {
				await backup.setTarget(choice, context);
				await backup.setEnabled(true, context);
			});
			const session = await old.host.root(async (ctx) => {
				const things = await ctx.get(Things, {});
				const input = { model: null, location: null };
				const args = { workspace: await things.pi({}, ctx), name: "kept", input, by: PROBE_BY };
				return sessionOf((await makeWorkspace(things, SessionWorkspace, args, ctx)).workspace);
			}, context);
			await old.host.root(async (ctx) => (await ctx.get(BackupProbe, { session })).write(1, ctx), context);
			// The server store up to date, the session's row in it: its bookmark at its latest commit.
			const device = (await old.host.get(BackupDevice, {}, context)).device.value;
			const store = (await old.host.registry(ServerRuntime, context)).value.store;
			const targetId = (await heldByOwner(old, async (backup) => backup.target.value))!.target;
			const bookmark = join(old.dataDir, "backup", targetId, `server-${device}.json`);
			await eventually(
				async () => JSON.parse(await readFile(bookmark, "utf8").catch(() => "{}")).syncedHead,
				(head) => head === store.lastSeq,
			);
			// The session's own slot at the target too, which its worker uploads.
			await eventually(
				() => readdir(join(folder, session, "slots")).catch(() => [] as string[]),
				(slots) => slots.length > 0,
			);
			await old.close(context);

			fresh = await testServer({ plugins: [PROBE] }, context);
			// Its vault made, as the server starts: the restore seals what it carries with its key first.
			const vault = await fresh.host.get(OneThing, { kind: FileVaultKind.name }, context);
			await until(vault.thing, (thing) => thing !== "", within("the fresh Pi's vault", context));
			// What the fresh Pi's first start set up, before the restore.
			await fresh.host.root(async (ctx) => (await ctx.get(CarryProbe, {})).set("first start", ctx), context);
			const target = await folderOn(fresh, folder);
			await heldByOwner(fresh, async (backup) => {
				assert.equal(await backup.isNew({}, context), true, "a fresh Pi is new");
				const found = await backup.backupsIn(target, context);
				assert.deepEqual(
					found.map(({ device, name }) => ({ device, name })),
					[{ device, name: hostname().replace(/\.local$/, "") }],
					"the folder holds the old Pi's backup, named by the machine it ran on",
				);
				assert.equal(typeof found[0]?.backedUpAt, "number", "with when it last backed up");
				assert.equal(found[0]?.sessions, 1, "and its session");
				await supervise(fresh!.host);
				await backup.restore({ target, device }, context);
			});
			fresh = await fresh.restart(context);
			const things = await fresh.host.get(Things, {}, context);
			const found = await things.archivedOf({ workspaces: [session] }, context);
			assert.deepEqual(
				found.map(({ workspace, archived }) => `${workspace} ${archived}`),
				[`${session} false`],
				"the restarted Pi has the old Pi's session",
			);
			assert.equal(existsSync(stagedDir(fresh.dataDir)), false, "the staged data was taken");
			const restored = fresh;
			// The restored Pi's own vault key is on another machine: the carry-over waits for the owner's choice, here
			// "I don't have it" (the fresh Pi's vault adopted), before anything after the vault applies.
			const owner = await machineOwner(restored, context);
			await restored.host.root(
				async (ctx) => {
					const recovery = await ctx.get(VaultRecovery, {});
					await until(recovery.asking, (asking) => asking, within("the ask for the recovery key", ctx));
					await recovery.withoutKey({}, ctx);
				},
				context,
				{ principal: owner },
			);
			assert.equal(
				await eventually(
					() => restored.host.root(async (ctx) => (await ctx.get(CarryProbe, {})).applied({}, ctx), context),
					(applied) => applied !== null,
				),
				"first start",
				"what the fresh Pi set up is applied on the restored Pi",
			);
			await eventually(
				() => existsSync(join(restored.dataDir, CARRY_OVER_FILE)),
				(left) => !left,
			);
			const value = await restored.host.root(async (ctx) => {
				const secrets = await ctx.get(Secrets, {});
				const thing = await oneOf(restored, BackupKind.name);
				const token = await secrets.put({ thing, value: Uint8Array.of(7, 8, 9) }, ctx);
				return withSecret(secrets, { thing, token }, (bytes) => [...bytes], ctx);
			}, context);
			assert.deepEqual(value, [7, 8, 9], "the restored Pi keeps secrets with the fresh Pi's vault key");
		} finally {
			await (fresh ?? old).close(context).catch(() => {});
			await rm(dir, { recursive: true, force: true });
		}
	});
});
