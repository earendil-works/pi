// Restoring a new Pi from a backup through the backup thing (`onboarding.ts`):
// - plugin tier, a folder on this device: a Pi is new until it has a session (anywhere, archived too), a workspace
//   of another kind leaving it new; the backups in a folder are listed by device; a restore on a Pi that is not new is refused, nothing staged; one of a device the folder holds none of is refused, nothing staged, and a
//   restore after it goes through; a restore writes the restored Pi into the staging folder, marked complete, the
//   running Pi's own data untouched, then asks for the restart; a second restore is refused once one is staged; a
//   server no supervisor runs is refused before anything is staged (its restart would only stop it); while a restore
//   runs the Pi takes no change (a session made meanwhile is refused), its progress is followed, a cancel drops what it
//   staged and lets changes in again, a staged one can't be cancelled, and a used Pi is refused once changes are held;
// - end to end on Pi Roam's real server: a Pi backs up a session to a folder; a fresh Pi restores it through its backup
//   thing, and once restarted (the base's `takeStaged`) it is that Pi, the session there; what the fresh Pi set up
//   before the restore is carried over and applied once (`carry-over.ts`): the owner's browser, signed in on the fresh
//   Pi, is signed in on the restored Pi. With the old Pi's recovery key typed (a wrong one first refuses the restore,
//   nothing staged, the Pi still new; the right one with the mark's flush failing leaves no key file), its secrets are
//   kept; without one they are dropped; new secrets are kept either
//   way; nothing asks after the restart, no error reported.

import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import {
	chmod,
	type FileHandle,
	mkdir,
	mkdtemp,
	open,
	readdir,
	readFile,
	realpath,
	rm,
	writeFile,
} from "node:fs/promises";
import { hostname, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, it, type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import {
	type Context,
	BACKGROUND_CONTEXT as context,
	contribute,
	defineFacet,
	obj,
	type PiRoamPrincipal,
	sessionOf,
	until,
	withCancel,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { FileVaultKind, VaultRecovery } from "@earendil-works/pi-roam/v1/secrets";
import {
	completeStaged,
	FileSyncStateStore,
	FileSystemSyncRemote,
	makeWorkspace,
	NodeExecutionEnv,
	OneThing,
	ServerCommands,
	ServerRuntime,
	type SessionSyncStore,
	stagedDir,
	Things,
	uploadSession,
} from "@earendil-works/pi-roam/v1/server";
import { Secrets, withSecret } from "@earendil-works/pi-roam/v1/server/secrets";
import { SignIns } from "@earendil-works/pi-roam/v1/server/sign-in";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	ids,
	owner as machineOwner,
	refused,
	type TestServer,
	testServer,
	thingsStore,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { BackupProbe, CarryProbe } from "../../../test/plugins/backup-probe/contract.ts";
import { isRestoreRefusal, RestoreGate } from "../../../test/restore-gate.ts";
import { storeWithWriter } from "../../../test/store-with-writer.ts";
import { onlyBuiltIns } from "../../../test/support.ts";
import { BY } from "../../../test/things/kind-server.ts";
import { SPACES, TestArea } from "../../../test/things/kinds.ts";
import { eventually } from "../../../test/until.ts";
import { fileVaultKeyPath } from "../../../test/vault-key.ts";
import { warmWorkers } from "../../../test/worker-cache.ts";
import { CARRY_OVER_FILE } from "../contract.server.ts";
import type { TargetChoice } from "../contract.ts";
import { BackupKind } from "../contract.ts";
import { BackupDevice } from "../device.ts";
import { messages } from "../messages.ts";
import type { DeviceId } from "../own.ts";
import { ServerBackup } from "../server-backup.ts";
import { BackupTargets } from "../targets.ts";
import {
	archive,
	asOwner,
	type BackupWorld,
	catchLoads,
	folderChoice,
	type Managed,
	newSession,
	oneOf,
	reloadBackup,
	withBackup,
} from "./backup-world.ts";

/**
 * Backs up a Pi's server store as device `device` into the world's folder: a store of three commits, uploaded as
 * `server-<device>` (what a Pi's backup leaves there, here with no sessions).
 */
async function backedUp(world: BackupWorld, device: string): Promise<void> {
	const opened = await storeWithWriter();
	const state = await mkdtemp(join(tmpdir(), "pi-roam-onboarding-state-"));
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
 * Has `host`'s server runtime say a supervisor runs it (`pi-roam start`): the plugin tier's and the test server's say
 * none. Undone after each case.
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
			// Page audit round 2: a foreground `pi-roam server` staged the restore and stopped, the page waiting for it
			// forever.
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

/** A target type whose listing waits, until its call is cancelled: a restore held mid-pull. */
const heldTargetType = {
	name: "pi.held-target",
	facet: defineFacet((host) =>
		contribute(host, "held-target", (self) =>
			self.contribute(BackupTargets, {
				type: "held",
				label: { namespace: "held-target", key: "label", params: [] },
				settings: obj({}),
				open: async () => ({
					kind: "open",
					settings: {},
					target: {
						// Only the listing is asked before the pull: it waits for its call's end.
						remote: {
							sessions: (_cursor: string | undefined, ctx: Context) =>
								new Promise<never>((_resolve, reject) => {
									const signal = ctx.abortSignal;
									// Stopped already: no listener would hear it.
									signal?.throwIfAborted();
									signal?.addEventListener("abort", () => reject(signal.reason), { once: true });
								}),
						} as unknown as SessionSyncStore,
						// The device's id: the backup's own brand, made here for the test.
						device: "d" as DeviceId,
						deleteSession: async () => {},
						close: async () => {},
					},
				}),
				samePlace: () => true,
			}),
		),
	),
};

/** The backup thing's `restoring`, as the owner's card follows it. */
const restoringOf = (world: BackupWorld) =>
	asOwner(world, async (backup, ctx) => {
		const watch = await backup.restoring.watch(ctx);
		try {
			return watch.value;
		} finally {
			await watch.stop();
		}
	});

describe("a restore under way", () => {
	it("takes no change in Pi: a session made meanwhile is refused; cancelled, it drops what it staged and changes are taken again", async () => {
		await withBackup(
			async (world) => {
				// Page audit round 2, Q6: a session made during a long restore was replaced at the restart.
				await supervise(world.t.host);
				const restoring = asOwner(world, (backup, ctx) =>
					backup.restore({ target: { type: "held", settings: {} }, device: "a" }, ctx),
				);
				await eventually(
					() => restoringOf(world),
					(now) => now.kind === "pulling",
				);
				// A change of the things layer (a person here: one a refusal-free Pi makes at once), and a session.
				const store = await thingsStore(world.t.host, context);
				await assert.rejects(
					store.createPerson({ name: "Leo", madeBy: BY }, context),
					isRestoreRefusal,
					"no change taken meanwhile",
				);
				await assert.rejects(newSession(world, "during"), isRestoreRefusal);
				await asOwner(world, (backup, ctx) => backup.cancelRestore({}, ctx));
				await refused(restoring, "invalid", "restoreCancelled");
				assert.deepEqual(await restoringOf(world), {
					kind: "failed",
					problem: { message: messages.message("restoreCancelled"), details: "" },
				});
				assert.equal(staged(world), false, "nothing staged");
				await newSession(world, "after");
				assert.equal(await isNew(world), false, "changes taken again");
			},
			[heldTargetType],
		);
	});

	it("is staged with every session looked at, and its cancel is refused then", async (t) => {
		await withBackup(async (world) => {
			await backedUp(world, "a");
			const runtime = (await world.t.host.registry(ServerRuntime, context)).value;
			t.mock.method(runtime, "restart", () => {});
			await restore(world, "a");
			assert.deepEqual(await restoringOf(world), { kind: "staged" });
			await refused(
				asOwner(world, (backup, ctx) => backup.cancelRestore({}, ctx)),
				"invalid",
				"restoreStaged",
			);
		});
	});

	it("checks the Pi is new only once it takes no change: one used is refused, and changes are taken again", async () => {
		await withBackup(async (world) => {
			await backedUp(world, "a");
			await newSession(world, "one");
			await refused(restore(world, "a"), "invalid", "notNewPi");
			await newSession(world, "two");
		});
	});

	it("outlives its caller: a page going away mid-pull stops waiting, and the restore stages and restarts by itself", async (t) => {
		// Astra's probe (Q6 r2): the caller cancelled once the real folder listing started; no second Cancel or caller.
		await withBackup(async (world) => {
			await supervise(world.t.host);
			await backedUp(world, "a");
			const runtime = (await world.t.host.registry(ServerRuntime, context)).value;
			const restart = t.mock.method(runtime, "restart", () => {});
			const entered = Promise.withResolvers<void>();
			const resume = Promise.withResolvers<void>();
			const sessions = FileSystemSyncRemote.prototype.sessions;
			t.mock.method(
				FileSystemSyncRemote.prototype,
				"sessions",
				async function (this: FileSystemSyncRemote, ...args: Parameters<typeof sessions>) {
					entered.resolve();
					await resume.promise;
					args[1].abortSignal?.throwIfAborted();
					return sessions.call(this, ...args);
				},
			);
			const caller = withCancel(context);
			const waiting = asOwner(world, (backup) =>
				backup.restore({ target: folderChoice(world), device: "a" }, caller.context),
			);
			await entered.promise;
			try {
				caller.cancel(new Error("the page went away"));
				await assert.rejects(waiting, /the page went away/);
			} finally {
				resume.resolve();
			}
			const outcome = await eventually(
				() => restoringOf(world),
				(now) => now.kind === "staged" || now.kind === "failed",
			);
			assert.equal(outcome.kind, "staged", "losing the caller never stops a restore");
			assert.ok(existsSync(join(stagedDir(world.dataDir), ".complete")));
			await eventually(
				() => restart.mock.callCount(),
				(calls) => calls === 1,
			);
		});
	});

	it("outlives a caller cancelled while it takes the gate: the Pi takes changes again once it ends", async (t) => {
		// Astra's probe (Q6 r1, P505), at the plugin's level.
		await withBackup(async (world) => {
			await supervise(world.t.host);
			const caller = withCancel(context);
			const real = RestoreGate.prototype.begin;
			t.mock.method(RestoreGate.prototype, "begin", function (this: RestoreGate, ...args: Parameters<typeof real>) {
				const begun = real.call(this, ...args);
				queueMicrotask(() => caller.cancel());
				return begun;
			});
			await assert.rejects(
				asOwner(world, (backup) => backup.restore({ target: folderChoice(world), device: "a" }, caller.context)),
			);
			// The folder holds no backup of "a": the restore, on its own, fails and lets go of the Pi.
			await eventually(
				() => restoringOf(world),
				(now) => now.kind === "failed",
			);
			await newSession(world, "after");
		});
	});

	it("takes no Cancel while its mark is written, and stages and restarts", async (t) => {
		// Astra's probe (Q6 r2).
		await withBackup(async (world) => {
			await backedUp(world, "a");
			const runtime = (await world.t.host.registry(ServerRuntime, context)).value;
			const restart = t.mock.method(runtime, "restart", () => {});
			const held = await holdMark(t, world.dataDir);
			const restoring = restore(world, "a");
			await held.entered;
			try {
				await refused(
					asOwner(world, (backup, ctx) => backup.cancelRestore({}, ctx)),
					"invalid",
					"restoreStaged",
				);
			} finally {
				held.resume.resolve();
			}
			await restoring;
			assert.ok(existsSync(held.mark));
			await eventually(
				() => restart.mock.callCount(),
				(calls) => calls === 1,
			);
		});
	});

	it("goes on to the restart when the backup plugin is reloaded while its mark is written", async (t) => {
		// Astra's probe (Q6 r2): the old object's state, gone with the reload, rolled the committed restore back.
		const caught = catchLoads(t);
		const end = t.mock.method(RestoreGate.prototype, "end");
		await withBackup(async (world) => {
			await supervise(world.t.host);
			await backedUp(world, "a");
			const runtime = (await world.t.host.registry(ServerRuntime, context)).value;
			const restart = t.mock.method(runtime, "restart", () => {});
			const held = await holdMark(t, world.dataDir);
			const caller = withCancel(context);
			const waiting = asOwner(world, (backup) =>
				backup.restore({ target: folderChoice(world), device: "a" }, caller.context),
			);
			await held.entered;
			try {
				caller.cancel(new Error("the page went away"));
				await assert.rejects(waiting);
				await reloadBackup(world, caught);
			} finally {
				held.resume.resolve();
			}
			await eventually(
				() => restart.mock.callCount() + end.mock.callCount(),
				(calls) => calls > 0,
			);
			assert.ok(existsSync(held.mark), "the mark stands");
			assert.equal(restart.mock.callCount(), 1, "the restart follows");
			assert.equal(end.mock.callCount(), 0, "the Pi stays held");
		});
	});

	it("takes the mark off and lets changes in when the mark's flush fails", async (t) => {
		// Astra's probe (Q6 r2).
		await withBackup(async (world) => {
			await backedUp(world, "a");
			const runtime = (await world.t.host.registry(ServerRuntime, context)).value;
			const restart = t.mock.method(runtime, "restart", () => {});
			const held = await holdMark(t, world.dataDir);
			const restoring = restore(world, "a");
			await held.entered;
			held.resume.reject(new Error("mark sync failed"));
			await assert.rejects(restoring, /mark sync failed/);
			assert.equal(existsSync(held.mark), false, "unmarked");
			assert.equal(restart.mock.callCount(), 0, "no restart");
			await newSession(world, "after");
		});
	});

	it("says it is stuck, holding the Pi, when a mark that may be in can't be taken off", async (t) => {
		// Astra's probe (Q6 r2): it said "Nothing changed" while a restart would take the staged Pi.
		await withBackup(async (world) => {
			await backedUp(world, "a");
			const dir = stagedDir(world.dataDir);
			const held = await holdMark(t, world.dataDir);
			const restoring = restore(world, "a");
			await held.entered;
			try {
				await chmod(dir, 0o500);
				held.resume.reject(new Error("mark sync failed"));
				await refused(restoring, "invalid", "restoreStuck");
				assert.ok(existsSync(held.mark), "the mark is still there");
				await assert.rejects(newSession(world, "after"), isRestoreRefusal, "the Pi stays held");
				assert.deepEqual(
					await restoringOf(world),
					{
						kind: "stuck",
						problem: { message: messages.message("restoreStuck"), details: "mark sync failed" },
					},
					"the card shows the restore stuck",
				);
			} finally {
				await chmod(dir, 0o700);
			}
		});
	});

	it("takes a cancel up to its mark: one while the target closes stages nothing", async (t) => {
		// Astra's probe (Q6 r1): a cancel accepted while the target closed still swapped the Pi.
		const closing = Promise.withResolvers<void>();
		const resume = Promise.withResolvers<void>();
		let folder = "";
		const slowClose = {
			name: "pi.slow-close",
			facet: defineFacet((host) =>
				contribute(host, "slow-close", (self) =>
					self.contribute(BackupTargets, {
						type: "slow",
						label: { namespace: "slow", key: "label", params: [] },
						settings: obj({}),
						open: async () => ({
							kind: "open",
							settings: {},
							target: {
								remote: new FileSystemSyncRemote(new NodeExecutionEnv({ cwd: folder }), folder),
								// The device's id: the backup's own brand, made here for the test.
								device: "a" as DeviceId,
								deleteSession: async () => {},
								close: async () => {
									closing.resolve();
									await resume.promise;
								},
							},
						}),
						samePlace: () => true,
					}),
				),
			),
		};
		await withBackup(
			async (world) => {
				folder = world.folder;
				await supervise(world.t.host);
				await backedUp(world, "a");
				const runtime = (await world.t.host.registry(ServerRuntime, context)).value;
				const restart = t.mock.method(runtime, "restart", () => {});
				const restoring = asOwner(world, (backup, ctx) =>
					backup.restore({ target: { type: "slow", settings: {} }, device: "a" }, ctx),
				);
				await closing.promise;
				try {
					assert.equal((await restoringOf(world)).kind, "pulling");
					assert.ok(existsSync(join(stagedDir(world.dataDir), "server", "store.sqlite")), "pulled");
					await asOwner(world, (backup, ctx) => backup.cancelRestore({}, ctx));
				} finally {
					resume.resolve();
				}
				await refused(restoring, "invalid", "restoreCancelled");
				assert.equal(staged(world), false, "nothing staged");
				assert.equal(restart.mock.callCount(), 0, "no restart");
				await newSession(world, "after");
			},
			[slowClose],
		);
	});

	it("leaves another restore's staging alone when it can't begin", async () => {
		// Astra's probe (Q6 r1): a losing restore deleted the winner's staged Pi.
		await withBackup(async (world) => {
			const things = await world.t.host.get(Things, {}, context);
			const other = await things.beginRestore({ kind: BackupKind.name }, context);
			try {
				await mkdir(stagedDir(world.dataDir));
				await completeStaged(world.dataDir);
				await refused(restore(world, "a"), "unavailable", "restoreUnderway");
				assert.ok(existsSync(join(stagedDir(world.dataDir), ".complete")), "the other restore still staged");
				assert.equal((await restoringOf(world)).kind, "idle", "nothing of the refused one shown");
			} finally {
				await things.endRestore(other, context);
				things.release();
			}
		});
	});

	it("lets the Pi take changes again when what it staged can't be removed", async () => {
		// Astra's probe (Q6 r1): a failed cleanup left every write refused until the restart.
		await withBackup(async (world) => {
			await supervise(world.t.host);
			const dir = stagedDir(world.dataDir);
			await mkdir(dir);
			await writeFile(join(dir, "unfinished"), "partial");
			await chmod(dir, 0o500);
			try {
				await assert.rejects(restore(world, "a"), /EACCES/);
			} finally {
				await chmod(dir, 0o700);
			}
			assert.equal((await restoringOf(world)).kind, "failed");
			await newSession(world, "after");
		});
	});

	it("lets the Pi take changes again after a failure before the mark, even when staging can't be searched", async () => {
		// Astra's probe (Q6 r2): it tried to unmark a mark it never wrote, failed, and kept the Pi held.
		await withBackup(async (world) => {
			await supervise(world.t.host);
			const dir = stagedDir(world.dataDir);
			await mkdir(dir);
			await writeFile(join(dir, "unfinished"), "partial");
			await chmod(dir, 0);
			try {
				await assert.rejects(restore(world, "a"), /EACCES/);
			} finally {
				await chmod(dir, 0o700);
			}
			assert.equal(existsSync(join(dir, ".complete")), false);
			assert.equal((await restoringOf(world)).kind, "failed");
			await newSession(world, "after");
		});
	});

	it("is cancelled by a reload of the backup plugin before it is staged: the new one starts idle and may restore", async (t) => {
		const caught = catchLoads(t);
		await withBackup(
			async (world) => {
				const host = world.t.host;
				await supervise(host);
				const pulling = asOwner(world, (backup, ctx) =>
					backup.restore({ target: { type: "held", settings: {} }, device: "a" }, ctx),
				);
				await eventually(
					() => restoringOf(world),
					(now) => now.kind === "pulling",
				);
				await reloadBackup(world, caught);
				// Astra's probe (Q6 r3): the caller heard "replaced by a reload", with nothing saying why.
				await refused(pulling, "invalid", "restoreReloaded");
				assert.deepEqual(await restoringOf(world), { kind: "idle" }, "the new code starts idle");
				// The cancelled restore let go of the Pi: the new code restores it.
				await backedUp(world, "b");
				const runtime = (await host.registry(ServerRuntime, context)).value;
				t.mock.method(runtime, "restart", () => {});
				await restore(world, "b");
				assert.deepEqual(await restoringOf(world), { kind: "staged" });
			},
			[heldTargetType],
		);
	});

	it("stays stuck across a reload of the backup plugin: the new code shows it while the Pi stays held", async (t) => {
		// Astra's probe (Q6 r3): the new code read idle and offered the steps, the Pi still held and its mark in place.
		const caught = catchLoads(t);
		await withBackup(async (world) => {
			await backedUp(world, "a");
			const dir = stagedDir(world.dataDir);
			const held = await holdMark(t, world.dataDir);
			const restoring = restore(world, "a");
			await held.entered;
			try {
				await chmod(dir, 0o500);
				held.resume.reject(new Error("mark sync failed"));
				await refused(restoring, "invalid", "restoreStuck");
				assert.equal((await restoringOf(world)).kind, "stuck");
			} finally {
				await chmod(dir, 0o700);
			}
			await reloadBackup(world, caught);
			assert.ok(existsSync(held.mark));
			await assert.rejects(newSession(world, "after"), isRestoreRefusal);
			assert.equal((await restoringOf(world)).kind, "stuck", "the new code still says why the Pi is held");
		});
	});

	it("tells the code a reload ran that it got stuck after the reload, with no caller left", async (t) => {
		// Astra's probe (Q6 r3): the detached restore got stuck after its caller and its code were gone; nobody heard.
		const caught = catchLoads(t);
		await withBackup(async (world) => {
			await supervise(world.t.host);
			await backedUp(world, "a");
			const dir = stagedDir(world.dataDir);
			const held = await holdMark(t, world.dataDir);
			const caller = withCancel(context);
			const waiting = asOwner(world, (backup) =>
				backup.restore({ target: folderChoice(world), device: "a" }, caller.context),
			);
			await held.entered;
			try {
				caller.cancel(new Error("the page went away"));
				await assert.rejects(waiting);
				await reloadBackup(world, caught);
				await chmod(dir, 0o500);
				held.resume.reject(new Error("mark sync failed"));
				await eventually(
					() => restoringOf(world),
					(now) => now.kind === "stuck",
				);
				assert.ok(existsSync(held.mark));
				await assert.rejects(newSession(world, "after"), isRestoreRefusal);
			} finally {
				await chmod(dir, 0o700);
			}
		});
	});

	it("is stuck when the unmark's flush fails, the mark gone but maybe not for good", async (t) => {
		// Astra's probe (Q6 r3).
		await withBackup(async (world) => {
			await backedUp(world, "a");
			const held = await holdMark(t, world.dataDir);
			const restoring = restore(world, "a");
			await held.entered;
			const probe = await open(stagedDir(world.dataDir), "r");
			const { ino } = await probe.stat();
			// Every file handle's class: the one `open` makes.
			const prototype = Object.getPrototypeOf(probe) as FileHandle;
			await probe.close();
			const sync = prototype.sync;
			t.mock.method(prototype, "sync", async function (this: FileHandle) {
				if (!existsSync(held.mark) && (await this.stat()).ino === ino) throw new Error("unmark sync failed");
				return sync.call(this);
			});
			held.resume.reject(new Error("mark sync failed"));
			await refused(restoring, "invalid", "restoreStuck");
			assert.equal(existsSync(held.mark), false);
			await assert.rejects(newSession(world, "after"), isRestoreRefusal);
			assert.equal((await restoringOf(world)).kind, "stuck");
		});
	});

	it("says it is stuck to the command too", async (t) => {
		// Astra's probe (Q6 r3).
		await withBackup(async (world) => {
			await supervise(world.t.host);
			await backedUp(world, "a");
			const held = await holdMark(t, world.dataDir);
			const command = (await world.t.host.registry(ServerCommands, context)).value.get("backup-restore")!;
			const restoring = command.run(context, { from: { kind: "folder", path: world.folder }, device: "a" });
			await held.entered;
			try {
				await chmod(stagedDir(world.dataDir), 0o500);
				held.resume.reject(new Error("mark sync failed"));
				assert.deepEqual(await restoring, {
					kind: "refused",
					text: messages.render(messages.message("restoreStuck")),
				});
			} finally {
				await chmod(stagedDir(world.dataDir), 0o700);
			}
		});
	});

	it("tells the command why when the backup plugin is reloaded mid-pull", async (t) => {
		// Astra's probe (Q6 r4): `pi-roam restore` heard "pi.backup.onboarding: released" instead of the reload's words.
		const caught = catchLoads(t);
		const ended = t.mock.method(RestoreGate.prototype, "end");
		await withBackup(async (world) => {
			await supervise(world.t.host);
			await backedUp(world, "a");
			const entered = Promise.withResolvers<void>();
			t.mock.method(
				FileSystemSyncRemote.prototype,
				"sessions",
				async (_cursor: string | undefined, ctx: Context) => {
					entered.resolve();
					return new Promise<never>((_resolve, reject) => {
						const signal = ctx.abortSignal!;
						signal.throwIfAborted();
						signal.addEventListener("abort", () => reject(signal.reason), { once: true });
					});
				},
			);
			const command = (await world.t.host.registry(ServerCommands, context)).value.get("backup-restore")!;
			const restoring = command.run(context, { from: { kind: "folder", path: world.folder }, device: "a" });
			await entered.promise;
			await reloadBackup(world, caught);
			const answer = await restoring;
			await eventually(
				() => ended.mock.calls.some((call) => call.result),
				(released) => released,
			);
			assert.equal((await restoringOf(world)).kind, "idle");
			await newSession(world, "after");
			assert.deepEqual(answer, { kind: "refused", text: messages.render(messages.message("restoreReloaded")) });
		});
	});

	it("goes on once staged across a reload: a restore of the new plugin is refused and leaves the staging", async (t) => {
		// Astra's probe (Q6 r1): a retry after a reload deleted the staged restore.
		const caught = catchLoads(t);
		await withBackup(async (world) => {
			await backedUp(world, "a");
			const runtime = (await world.t.host.registry(ServerRuntime, context)).value;
			t.mock.method(runtime, "restart", () => {});
			await restore(world, "a");
			await reloadBackup(world, caught);
			await refused(restore(world, "a"), "unavailable", "restoreUnderway");
			assert.ok(existsSync(join(stagedDir(world.dataDir), ".complete")), "still staged");
		});
	});
});

/**
 * Holds the restore after its mark is in place, before the staging folder's flush answers (as slow storage would): the
 * flush waits for `resume`.
 */
async function holdMark(t: TestContext, dataDir: string) {
	const entered = Promise.withResolvers<void>();
	const resume = Promise.withResolvers<void>();
	const probe = await open(dataDir, "r");
	// Every file handle's class: the one `open` makes.
	const prototype = Object.getPrototypeOf(probe) as FileHandle;
	await probe.close();
	const sync = prototype.sync;
	const mark = join(stagedDir(dataDir), ".complete");
	let held = false;
	t.mock.method(prototype, "sync", async function (this: FileHandle) {
		if (!held && existsSync(mark) && (await this.stat()).isDirectory()) {
			held = true;
			entered.resolve();
			await resume.promise;
		}
		return sync.call(this);
	});
	return { entered: entered.promise, resume, mark };
}

/** The probe plugin: a session worker's writer. */
const PROBE = fileURLToPath(new URL("../../../test/plugins/backup-probe/", import.meta.url));

/** The other target's registry: even a Pi backing up to a folder loads the Radius target. */
const RADIUS_ACCESS = fileURLToPath(new URL("../../../test/plugins/radius-access/", import.meta.url));

/** Both Pis run the session worker's plugins, the folder target's machine, the vault and browser sign-ins. */
const restoreServer = {
	plugins: [PROBE, RADIUS_ACCESS],
	// Sessions contributes to files (`PlaceFolders`): a real Pi always has files with sessions.
	leaveOut: onlyBuiltIns(
		"backup",
		"environments",
		"sessions",
		"files",
		"runner",
		"harness",
		"mentions",
		"secrets",
		"sign-in",
	),
	bases: "installed",
} as const;

/** Who makes the end-to-end case's session. */
const PROBE_BY = { kind: "plugin", plugin: ids.plugin("roam-test-backup-probe") } as const;

/** Runs `fn` with the backup thing held by `t`'s owner, through a client of theirs. */
async function heldByOwner<T>(t: TestServer, fn: (backup: Managed) => Promise<T>): Promise<T> {
	const { person, name } = await machineOwner(t, context);
	const owner: PiRoamPrincipal = { kind: "person", person, name };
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

/**
 * A Pi with a session and a secret backs up to a folder; a fresh Pi restores it through its backup thing, with the old
 * Pi's recovery key typed (`right`: first a wrong one, refused with nothing staged) or none (`none`), and restarts into
 * it; the case's checks of what the restored Pi keeps.
 */
async function restoredEndToEnd(t: TestContext, typed: "right" | "none"): Promise<void> {
	{
		const dir = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-onboarding-")));
		const folder = join(dir, "backups");
		await mkdir(folder);
		// Workers stay up past their first flush (the test server's 300 ms would stop them first).
		const old = await testServer({ ...restoreServer, idleMs: 30_000 }, context);
		let fresh: TestServer | undefined;
		try {
			const { store, cacheDir } = (await old.host.registry(ServerRuntime, context)).value;
			await warmWorkers(cacheDir);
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
			// A secret in the old Pi's vault, and the recovery key its Settings shows its owner.
			const oldThing = await oneOf(old, BackupKind.name);
			const oldToken = await (await old.host.get(Secrets, {}, context)).put(
				{ thing: oldThing, value: OLD_SECRET },
				context,
			);
			const recoveryKey = await recoveryKeyOf(old);
			const oldVault = await oneOf(old, FileVaultKind.name);
			// The worker uploads the session and reports it synced, another commit of the server store.
			const targetId = await heldByOwner(old, async (backup) => {
				await until(backup.counts, ({ synced }) => synced === 1, within("the session synced", context));
				return backup.target.value!.target;
			});
			await eventually(
				() => readdir(join(folder, session, "slots")).catch(() => [] as string[]),
				(slots) => slots.length > 0,
			);
			// Flush the server store now, including any commit that lands during the upload, rather than waiting
			// for its ordinary flush. Its bookmark must be at its latest commit.
			const device = (await old.host.get(BackupDevice, {}, context)).device.value;
			const server = await old.host.get(ServerBackup, {}, context);
			const bookmark = join(old.dataDir, "backup", targetId, `server-${device}.json`);
			await eventually(
				async () => {
					await server.upload(context);
					return JSON.parse(await readFile(bookmark, "utf8")).syncedHead;
				},
				(head) => head === store.lastSeq,
			);
			await old.close(context);

			fresh = await testServer(restoreServer, context);
			// Its vault made, as the server starts: the restore seals what it carries with its key first.
			const vault = await fresh.host.get(OneThing, { kind: FileVaultKind.name }, context);
			await until(vault.thing, (thing) => thing !== "", within("the fresh Pi's vault", context));
			// What the fresh Pi's first start set up, before the restore: the probe's text, and the owner's browser signed in.
			await fresh.host.root(async (ctx) => (await ctx.get(CarryProbe, {})).set("first start", ctx), context);
			const freshOwner = await machineOwner(fresh, context);
			const browser = await fresh.host.root(
				async (ctx) =>
					(await ctx.get(SignIns, {})).issue(
						{
							person: freshOwner.person,
							name: freshOwner.name,
							provider: "test",
							subject: freshOwner.person,
							label: "the owner's browser",
							kind: "browser",
						},
						ctx,
					),
				context,
			);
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
				if (typed === "right") {
					// A key that opens none of the backup's secrets (the fresh Pi's own) refuses the restore, nothing staged.
					const wrong = backup.restore({ target, device, key: await recoveryKeyOf(fresh!) }, context);
					await assert.rejects(wrong, (error: unknown) => messageOf(error)?.key === "restoreKeyWrong");
					assert.equal(existsSync(stagedDir(fresh!.dataDir)), false, "nothing staged");
					assert.equal(await backup.isNew({}, context), true, "the Pi still new, and restores again");
					// The right key written, then the mark's flush fails: the key file goes with what was staged.
					const held = await holdMark(t, fresh!.dataDir);
					const failing = backup.restore({ target, device, key: recoveryKey }, context);
					await held.entered;
					held.resume.reject(new Error("mark sync failed"));
					await assert.rejects(failing, /mark sync failed/);
					assert.equal(existsSync(dirname(fileVaultKeyPath(fresh!.dataDir, oldVault))), false, "no key file left");
					assert.equal(await backup.isNew({}, context), true, "the Pi still new");
				}
				await backup.restore({ target, device, ...(typed === "right" ? { key: recoveryKey } : {}) }, context);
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
			// The owner's browser, carried at the first stage, signs in on the restored Pi.
			assert.equal(
				await eventually(
					async () =>
						(
							await fetch(`http://127.0.0.1:${restored.port}/_pi-roam/signed-in`, {
								headers: { authorization: `Bearer ${browser.token}` },
							})
						).status,
					(status) => status === 200,
				),
				200,
				"the browser's token signs in on the restored Pi",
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
			// Nothing waited after the restart: the old key was decided at the restore.
			const secrets = await restored.host.get(Secrets, {}, context);
			const read = (token: string) =>
				withSecret(secrets, { thing: oldThing, token }, (bytes) => [...bytes], context);
			if (typed === "right") {
				assert.deepEqual(await read(oldToken), [...OLD_SECRET], "the old Pi's secret is kept");
			} else {
				await assert.rejects(read(oldToken), { code: "pi.secrets.item-missing" }, "the old Pi's secret is dropped");
			}
			const token = await secrets.put({ thing: oldThing, value: Uint8Array.of(7, 8, 9) }, context);
			assert.deepEqual(await read(token), [7, 8, 9], "the restored Pi keeps new secrets");
			assert.deepEqual(restored.errors, [], "no error reported");
		} finally {
			await (fresh ?? old).close(context).catch(() => {});
			await rm(dir, { recursive: true, force: true });
		}
	}
}

/** The old Pi's secret, in the end-to-end case. */
const OLD_SECRET = Uint8Array.of(41, 19, 12);

/** The recovery key `t`'s Settings shows its owner. */
async function recoveryKeyOf(t: TestServer): Promise<string> {
	const { person, name } = await machineOwner(t, context);
	return t.host.root(async (ctx) => (await ctx.get(VaultRecovery, {})).recoveryKey({}, ctx), context, {
		principal: { kind: "person", person, name },
	});
}

/** A refusal's message, as this plugin builds it (`{ message }` in its details). */
function messageOf(error: unknown): { readonly key?: string } | undefined {
	return (error as { details?: { message?: { key?: string } } } | null)?.details?.message;
}

describe("a new Pi restored and restarted", () => {
	it("is the backed-up Pi, its session there, its secrets kept with the old Pi's recovery key", (t) =>
		restoredEndToEnd(t, "right"));

	it("drops the old Pi's secrets without its recovery key, and keeps new ones", (t) => restoredEndToEnd(t, "none"));
});
