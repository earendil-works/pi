// The backup store (`store.ts`), plugin tier, through its doors as their callers use them (the backup thing as the
// owner, `SessionBackup` as a worker, `BackupsList`): a worker's reported state is stored only when it changes, and
// refused for a session there is not; the owner sees the counts by state and the sessions in one state, the longest in
// it first; a report in the same state writes nothing, another reason or error in the same kind keeps `since`; a
// session forgotten leaves its count; where backups go is kept with an id (the same place saved again keeps it; another
// place or another type is a new target, every session due again there) and cleared, and a choice that does not open
// is refused with why, the last good one kept. An old store's target and sessions (version 1: the target row's key
// `id`, a session's `since`) read with the new names.

import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, it } from "node:test";
import {
	BackupKind,
	BACKGROUND_CONTEXT as context,
	contribute,
	defineFacet,
	isChordError,
	local,
	method,
	obj,
	type SessionId,
	unknown,
	until,
} from "@earendil-works/p4/v1";
import { ServerRuntime, type SessionSyncStore } from "@earendil-works/p4/v1/server";
import { ids } from "@earendil-works/p4/v1/testing";
import { within } from "../../../test/until.ts";
import { refused } from "../../things/test/kind-server.ts";
import { CatchUp } from "../catch-up.ts";
import {
	type BackupState,
	type BackupStatus,
	BackupsList,
	type BackupTargetId,
	type Counts,
	type DeviceId,
	SessionBackup,
	type SessionBackupRow,
	type StateKind,
} from "../contract.ts";
import { BackupStore, Sessions, SessionsV1, Targets, TargetsV1 } from "../store.ts";
import { BackupTargets } from "../targets.ts";
import {
	asOwner,
	type BackupWorld,
	backupOf,
	folderChoice,
	listed,
	newSession,
	oneOf,
	setTarget,
	targetOf,
	withBackup,
} from "./backup-world.ts";
import { onStoreFile, withStoreFile } from "./store-file.ts";

/** Runs `test` with two sessions made in Pi. */
async function withSessions(
	test: (world: BackupWorld, sessions: [SessionId, SessionId]) => Promise<void>,
): Promise<void> {
	await withBackup(async (world) => test(world, [await newSession(world, "one"), await newSession(world, "two")]));
}

/** What session `session`'s worker reports. */
async function report({ t }: BackupWorld, session: SessionId, status: BackupStatus): Promise<void> {
	await t.root(async (ctx) => (await ctx.get(SessionBackup, {})).report({ status }, ctx), context, {
		principal: { kind: "worker", session },
	});
}

/** Session `session`'s stored state, if it reported one. */
async function stateOf({ t }: BackupWorld, session: SessionId): Promise<SessionBackupRow | undefined> {
	const { items } = await (await t.host.get(BackupStore, {}, context)).states.one.page({ session }, 1, context);
	return items[0];
}

/** What the owner sees: how many sessions are in each state, and the sessions in state `state`, in order. */
async function ownerSees(world: BackupWorld, state: StateKind): Promise<{ counts: Counts; sessions: SessionId[] }> {
	const counts = await asOwner(world, async (backup) => backup.counts.value);
	return { counts, sessions: await listed(world, state) };
}

describe("a session's reported state", () => {
	it("is stored when it changes, and not when only the upload moves on", async () => {
		await withSessions(async (world, [s1]) => {
			assert.equal(await stateOf(world, s1), undefined);
			await report(world, s1, { state: { kind: "uploading" }, reportedAt: ids.epochMs(1) });
			// `uploading` is never stored.
			assert.equal(await stateOf(world, s1), undefined);
			await report(world, s1, { state: { kind: "synced" }, syncedHead: 3, reportedAt: ids.epochMs(2) });
			assert.deepEqual(await stateOf(world, s1), { session: s1, state: { kind: "synced" }, changedAt: 2 });
			// The same state again: `changedAt` stays, nothing is written.
			await report(world, s1, { state: { kind: "synced" }, syncedHead: 7, reportedAt: ids.epochMs(5) });
			assert.deepEqual(await stateOf(world, s1), { session: s1, state: { kind: "synced" }, changedAt: 2 });
			await report(world, s1, {
				state: { kind: "stopped", reason: "diverged", error: "head moved" },
				reportedAt: ids.epochMs(9),
			});
			assert.deepEqual(await stateOf(world, s1), {
				session: s1,
				state: { kind: "stopped", reason: "diverged", error: "head moved" },
				changedAt: 9,
			});
		});
	});

	it("is refused for a session that does not exist, and makes no row", async () => {
		await withBackup(async (world) => {
			// Reviewers' reproduction (p3, 2026-11-27): a late report of a deleted session made its row again.
			await assert.rejects(
				report(world, ids.session("nope"), { state: { kind: "synced" }, reportedAt: ids.epochMs(1) }),
				(error) => isChordError(error, "invalid"),
			);
			assert.equal(await stateOf(world, ids.session("nope")), undefined);
		});
	});
});

describe("the owner's overview", () => {
	it("counts the sessions in each state, moving a session when its state changes", async () => {
		await withSessions(async (world, [s1, s2]) => {
			await report(world, s1, { state: { kind: "synced" }, reportedAt: ids.epochMs(1) });
			await report(world, s2, { state: { kind: "retrying", error: "offline" }, reportedAt: ids.epochMs(2) });
			assert.deepEqual((await ownerSees(world, "synced")).counts, { synced: 1, retrying: 1, paused: 0, stopped: 0 });
			await report(world, s1, {
				state: { kind: "stopped", reason: "diverged", error: "head moved" },
				reportedAt: ids.epochMs(3),
			});
			// The same state with another reason: the counts stay.
			await report(world, s1, {
				state: { kind: "stopped", reason: "refused", error: "too large" },
				reportedAt: ids.epochMs(4),
			});
			assert.deepEqual((await ownerSees(world, "synced")).counts, { synced: 0, retrying: 1, paused: 0, stopped: 1 });
		});
	});

	it("lists the sessions in one state, the longest in it first", async () => {
		await withSessions(async (world, [s1, s2]) => {
			await report(world, s1, { state: { kind: "retrying", error: "offline" }, reportedAt: ids.epochMs(5) });
			await report(world, s2, { state: { kind: "retrying", error: "offline" }, reportedAt: ids.epochMs(3) });
			assert.deepEqual((await ownerSees(world, "retrying")).sessions, [s2, s1]);
			assert.deepEqual((await ownerSees(world, "synced")).sessions, []);
			await report(world, s2, { state: { kind: "synced" }, reportedAt: ids.epochMs(6) });
			assert.deepEqual((await ownerSees(world, "retrying")).sessions, [s1]);
			assert.deepEqual((await ownerSees(world, "synced")).sessions, [s2]);
		});
	});

	it("pages its list: the first page, then `more` loads the rest, the longest in the state still first", async () => {
		await withBackup(async (world) => {
			// One more session than the list's first page (50).
			const sessions: SessionId[] = [];
			for (let n = 0; n < 51; n++) {
				const session = await newSession(world, `s${n}`);
				await report(world, session, { state: { kind: "synced" }, reportedAt: ids.epochMs(n + 1) });
				sessions.push(session);
			}
			const backup = backupOf(await oneOf(world.t, BackupKind.name));
			await world.t.root(
				async (ctx) => {
					const list = await ctx.get(BackupsList, {
						workspace: world.pi,
						backup,
						screen: "test",
						state: "synced",
					});
					const watched = await list.list.watch(ctx);
					assert.equal(watched.value.rows.length, 50);
					assert.equal(watched.value.moreAfter, true);
					await list.more(ctx);
					const all = await until(list.list, (now) => now.rows.length === 51, within("the second page", ctx));
					assert.deepEqual(
						all.rows.map((row) => row.session),
						sessions,
					);
					assert.equal(all.moreAfter, false);
					await watched.stop();
				},
				context,
				{ principal: world.owner },
			);
		});
	});

	it("is asked for a stored state's kind only: a session without a state is in no list", async () => {
		await withBackup(async ({ t }) => {
			// Reviewers' reproduction (p3, 2026-11-27): `none` listed a session with no state. The cast is the caller the
			// types would stop: the query's argument check refuses it.
			const none = "none" as StateKind;
			const store = await t.host.get(BackupStore, {}, context);
			await assert.rejects(store.states.inState.page({ state: none }, 10, context), (error) =>
				isChordError(error, "invalid"),
			);
		});
	});
});

describe("the store's work", () => {
	it("writes nothing for the same state, and keeps `changedAt` within a kind", async () => {
		await withSessions(async (world, [s1, s2]) => {
			const { store } = (await world.t.host.registry(ServerRuntime, context)).value;
			/** Reports `state` for `session` at `at`; how many commits it made. */
			const reported = async (session: SessionId, at: number, state: BackupState) => {
				const before = store.lastSeq;
				await report(world, session, { state, reportedAt: ids.epochMs(at) });
				return store.lastSeq - before;
			};
			await reported(s2, 2, { kind: "retrying", error: "offline" });
			// Reviewers' reproduction (p3, 2026-11-27): another error in the same kind moved `changedAt`, and a session
			// retrying for days went to the end of a list that puts the longest first.
			assert.equal(await reported(s2, 9, { kind: "retrying", error: "offline" }), 0);
			await reported(s2, 10, { kind: "retrying", error: "timeout" });
			assert.deepEqual(await stateOf(world, s2), {
				session: s2,
				state: { kind: "retrying", error: "timeout" },
				changedAt: 2,
			});
			await reported(s1, 11, { kind: "paused", reason: "off" });
			assert.equal(await reported(s1, 12, { kind: "paused", reason: "off" }), 0);
			assert.equal((await stateOf(world, s1))?.changedAt, 11);
			await reported(s1, 13, { kind: "stopped", reason: "diverged", error: "head moved" });
			await reported(s1, 14, { kind: "stopped", reason: "refused", error: "head moved" });
			assert.deepEqual(await stateOf(world, s1), {
				session: s1,
				state: { kind: "stopped", reason: "refused", error: "head moved" },
				changedAt: 13,
			});
			await reported(s1, 15, { kind: "stopped", reason: "refused", error: "too large" });
			assert.deepEqual(await stateOf(world, s1), {
				session: s1,
				state: { kind: "stopped", reason: "refused", error: "too large" },
				changedAt: 13,
			});
			const counts = await asOwner(world, async (backup) => backup.counts.value);
			assert.deepEqual(counts, { synced: 0, retrying: 1, paused: 0, stopped: 1 });
		});
	});

	it("forgets a session: its row and its count go, and a second time does nothing", async () => {
		await withSessions(async (world, [s1, s2]) => {
			await report(world, s1, { state: { kind: "synced" }, reportedAt: ids.epochMs(1) });
			await report(world, s2, { state: { kind: "synced" }, reportedAt: ids.epochMs(1) });
			const store = await world.t.host.get(BackupStore, {}, context);
			await store.forget({ session: s1 }, context);
			await store.forget({ session: s1 }, context);
			assert.equal(await stateOf(world, s1), undefined);
			assert.deepEqual(store.counts.value, { synced: 1, retrying: 0, paused: 0, stopped: 0 });
		});
	});
});

/** What the second target type opens: a target nothing here writes to (none of its remote's members is called). */
const opened = {
	kind: "open",
	// The device's id: the backup's own brand, made here for the test.
	target: {
		remote: {} as SessionSyncStore,
		device: "d" as DeviceId,
		deleteSession: async () => {},
		close: async () => {},
	},
} as const;

/** A second target type, always open, to choose a target of another type than the folder. */
const otherTargetType = {
	name: "@earendil-works/p4-other-target",
	facet: defineFacet((host) =>
		contribute(host, "other-target", (self) =>
			self.contribute(BackupTargets, {
				type: "other",
				label: { namespace: "other-target", key: "label", params: [] },
				settings: obj({}),
				open: async () => opened,
				samePlace: () => true,
			}),
		),
	),
};

describe("where backups go", () => {
	it("starts unset; a folder on this device is kept with an id, and null clears it", async () => {
		await withBackup(async (world) => {
			assert.equal(await targetOf(world), null);
			const choice = folderChoice(world);
			await setTarget(world, choice);
			const chosen = await targetOf(world);
			assert.deepEqual(chosen, { target: chosen?.target, ...choice });
			assert.ok((chosen?.target ?? "").length > 0);
			await setTarget(world, null);
			assert.equal(await targetOf(world), null);
		});
	});

	it("keeps a target's id when the same place is saved again, and gives another place or type a new one", async () => {
		await withBackup(
			async (world) => {
				await setTarget(world, folderChoice(world));
				const first = (await targetOf(world))?.target;
				await setTarget(world, folderChoice(world));
				assert.equal((await targetOf(world))?.target, first);
				// Another folder is another target, even of the same type: its sessions are uploaded to it whole.
				const moved = join(world.folder, "moved");
				await mkdir(moved);
				await setTarget(world, folderChoice(world, moved));
				const elsewhere = (await targetOf(world))?.target;
				assert.ok(elsewhere !== undefined && elsewhere !== first);
				// Another target type: another target.
				await setTarget(world, { type: "other", settings: {} });
				const other = (await targetOf(world))?.target;
				assert.ok(other !== undefined && other !== elsewhere);
				// Cleared and chosen again: a target of its own.
				await setTarget(world, null);
				await setTarget(world, folderChoice(world));
				assert.notEqual((await targetOf(world))?.target, first);
			},
			[otherTargetType],
		);
	});

	it("makes every session due again at another folder: one synced at the old one is not counted there", async () => {
		await withBackup(async (world) => {
			// Reviewers' reproduction (Astra, ERNDL-1269, 2026-12-03): a session synced at folder A stayed caught up after
			// the owner chose an empty folder B, so B never got it and the owner saw it synced.
			const session = await newSession(world, "cold");
			await setTarget(world, folderChoice(world));
			const target = (await targetOf(world))!.target;
			await world.t.root(
				async (ctx) =>
					(await ctx.get(SessionBackup, {})).report(
						{ status: { state: { kind: "synced" }, reportedAt: ids.epochMs(1) }, target },
						ctx,
					),
				context,
				{ principal: { kind: "worker", session } },
			);
			const catchUp = await world.t.host.get(CatchUp, {}, context);
			assert.equal((await catchUp.pending({}, context)).due.includes(session), false);
			const fresh = join(world.folder, "fresh");
			await mkdir(fresh);
			await setTarget(world, folderChoice(world, fresh));
			assert.equal((await catchUp.pending({}, context)).due.includes(session), true);
		});
	});

	it("refuses a choice that does not open, saying why, and keeps the last good one", async () => {
		await withBackup(async (world) => {
			const good = folderChoice(world);
			await setTarget(world, good);
			const file = join(world.folder, "a-file");
			await writeFile(file, "");
			// Each refused with the message saying why: the target type, its settings, then what opening it found.
			const folder = (settings: object) => ({ type: "folder", settings });
			const cases = [
				[{ type: "s3", settings: {} }, "noTargetType"],
				[folder({ path: world.folder }), "badTargetSettings"],
				[folder({ machine: world.machine, path: "relative/path" }), "notAbsolute"],
				[folder({ machine: world.machine, path: join(world.folder, "missing") }), "folderMissing"],
				[folder({ machine: world.machine, path: file }), "notAFolder"],
				[folder({ machine: "no-such-machine", path: world.folder }), "machineUnavailable"],
			] as const;
			const chosen = await targetOf(world);
			for (const [choice, key] of cases) await refused(setTarget(world, choice), "invalid", key);
			assert.deepEqual(await targetOf(world), chosen);
			assert.deepEqual(chosen, { target: chosen?.target, ...good });
		});
	});
});

/** Version 1 writes through an object of the store's own name, so the tables are the same ones. */
const OldStore = local("backup.store", { version: 1, params: {}, members: { put: method(obj({})) } });

/** Reads the store's tables back as the new code defines them. */
const NewStore = local("backup.store", {
	version: 1,
	params: {},
	members: { read: method(obj({}), obj({ target: unknown(), session: unknown() })) },
});

describe("an old store's target and sessions", () => {
	it("read with the target row's key as `slot` and a session's `since` as `changedAt`", async () => {
		const session = ids.session("s1");
		const target = "t1" as BackupTargetId;
		const at = ids.epochMs(1_700_000_000_000);
		const state = { kind: "synced" } as const;
		await withStoreFile(async (path) => {
			const old = defineFacet((host) =>
				host.serve(OldStore, (_params, self) => {
					const targets = self.table(TargetsV1);
					const sessions = self.table(SessionsV1);
					return {
						put: (_args, ctx) =>
							self.tx(async (tx) => {
								tx.put(targets, { id: "pi", target, type: "folder", settings: { path: "/b" } });
								tx.put(sessions, { session, kind: "synced", state, since: at });
								return null;
							}, ctx),
					};
				}),
			);
			await onStoreFile(
				path,
				old,
				async (host) => void (await (await host.get(OldStore, {}, context)).put({}, context)),
			);
			const now = defineFacet((host) =>
				host.serve(NewStore, (_params, self) => {
					const targets = self.table(Targets);
					const sessions = self.table(Sessions);
					return {
						read: (_args, ctx) =>
							self.tx(
								async (tx) => ({
									target: (await tx.get(targets, { slot: "pi" })) ?? null,
									session: (await tx.get(sessions, { session })) ?? null,
								}),
								ctx,
							),
					};
				}),
			);
			await onStoreFile(path, now, async (host) => {
				assert.deepEqual(await (await host.get(NewStore, {}, context)).read({}, context), {
					target: { slot: "pi", target, type: "folder", settings: { path: "/b" } },
					session: { session, kind: "synced", state, changedAt: at },
				});
			});
		});
	});
});
