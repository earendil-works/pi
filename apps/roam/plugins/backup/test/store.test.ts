// The backup store (`store.ts`), plugin tier, through its doors as their callers use them (the backup thing as the
// owner, `SessionBackup` as a worker, `BackupsList`): a worker's reported state is stored only when it changes, and
// refused for a session there is not; the owner sees the counts by state and the sessions in one state, the longest in
// it first; a report in the same state writes nothing, another reason or problem in the same kind keeps `changedAt`; a
// session forgotten leaves its count; where backups go is kept with an id (the same place saved again keeps it; another
// place or another type is a new target, every session due again there, none counted or listed there until it reports
// for it, a late report of the target before dropped) and cleared, and a choice that does not open is refused with why,
// the last good one kept; of two picks the latest committed is stored, an earlier one checked after it refused at its
// commit, one cancelled before its commit counting for nothing, the count going on from the saved pick after a live
// reload; a store version 1 wrote opens with its states nobody's target and its counts none.

import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import {
	arr,
	BACKGROUND_CONTEXT as context,
	contribute,
	createHost,
	defineFacet,
	type Facet,
	type Host,
	isChordError,
	method,
	NO_TIME,
	obj,
	openStore,
	type PiRoamPrincipal,
	type Problem,
	Server,
	type SessionId,
	sqliteBackend,
	str,
	unknown,
	until,
	withAbortSignal,
} from "@earendil-works/pi-roam/v1";
import {
	callerKey,
	openNodeSqliteDatabase,
	ServerRuntime,
	type SessionSyncStore,
} from "@earendil-works/pi-roam/v1/server";
import { ids, refused, thingsStore, within } from "@earendil-works/pi-roam/v1/testing";
import { CatchUp } from "../catch-up.ts";
import { BackupKind, type BackupState, type BackupStatus, type BackupTargetId, Counts } from "../contract.ts";
import { messages, stoppedMessage } from "../messages.ts";
import { BackupsList, type DeviceId, SessionBackup, type SessionBackupRow, type StateKind } from "../own.ts";
import { backupPlugin } from "../plugin.ts";
import { BackupStore, Sessions, SessionsV1, StateCounts } from "../store.ts";
import { BackupTargets } from "../targets.ts";
import {
	asOwner,
	type BackupWorld,
	backupOf,
	catchLoads,
	folderChoice,
	listed,
	newSession,
	oneOf,
	reloadBackup,
	setTarget,
	targetOf,
	withBackup,
} from "./backup-world.ts";

/** Runs `test` with a folder chosen as where backups go and two sessions made in Pi. */
async function withSessions(
	test: (world: BackupWorld, sessions: [SessionId, SessionId]) => Promise<void>,
): Promise<void> {
	await withBackup(async (world) => {
		await setTarget(world, folderChoice(world));
		await test(world, [await newSession(world, "one"), await newSession(world, "two")]);
	});
}

/** What session `session`'s worker reports, for target `target` (none: a paused store's, no uploader). */
async function report(
	{ t }: BackupWorld,
	session: SessionId,
	status: BackupStatus,
	target?: BackupTargetId,
): Promise<void> {
	await t.root(
		async (ctx) =>
			(await ctx.get(SessionBackup, {})).report({ status, ...(target === undefined ? {} : { target }) }, ctx),
		context,
		{ principal: { kind: "worker", session } },
	);
}

/** Session `session`'s stored state at the chosen target, if one is chosen and it reported one for it. */
async function stateOf(world: BackupWorld, session: SessionId): Promise<SessionBackupRow | undefined> {
	const chosen = await targetOf(world);
	if (chosen === null) return undefined;
	const store = await world.t.host.get(BackupStore, {}, context);
	return (await store.states.one.page({ session, target: chosen.target }, 1, context)).items[0];
}

/** A problem in the plugin's words "the upload failed", with `details`. */
function failed(details: string): Problem {
	return { message: messages.message("uploadFailed"), details };
}

/** A stop's problem for `reason`, with `details`. */
function why(reason: "diverged" | "refused", details: string): Problem {
	return { message: stoppedMessage(reason), details };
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
				state: { kind: "stopped", reason: "diverged", problem: why("diverged", "head moved") },
				reportedAt: ids.epochMs(9),
			});
			assert.deepEqual(await stateOf(world, s1), {
				session: s1,
				state: { kind: "stopped", reason: "diverged", problem: why("diverged", "head moved") },
				changedAt: 9,
			});
		});
	});

	it("is refused for a session that does not exist, or no longer does, and makes no row", async () => {
		await withBackup(async (world) => {
			// Reviewers' reproduction (p3, 2026-11-27): a late report of a deleted session made its row again.
			const removed = await newSession(world, "removed");
			await (await thingsStore(world.t.host, context)).removeWorkspace({ workspace: removed }, context);
			for (const session of [ids.session("nope"), removed]) {
				await assert.rejects(
					report(world, session, { state: { kind: "synced" }, reportedAt: ids.epochMs(1) }),
					(error) => isChordError(error, "invalid"),
					"refused: noSession",
				);
				assert.equal(await stateOf(world, session), undefined);
			}
		});
	});
});

describe("the owner's overview", () => {
	it("counts the sessions in each state, moving a session when its state changes", async () => {
		await withSessions(async (world, [s1, s2]) => {
			await report(world, s1, { state: { kind: "synced" }, reportedAt: ids.epochMs(1) });
			await report(world, s2, {
				state: { kind: "retrying", problem: failed("offline") },
				reportedAt: ids.epochMs(2),
			});
			assert.deepEqual((await ownerSees(world, "synced")).counts, { synced: 1, retrying: 1, paused: 0, stopped: 0 });
			await report(world, s1, {
				state: { kind: "stopped", reason: "diverged", problem: why("diverged", "head moved") },
				reportedAt: ids.epochMs(3),
			});
			// The same state with another reason: the counts stay.
			await report(world, s1, {
				state: { kind: "stopped", reason: "refused", problem: why("refused", "too large") },
				reportedAt: ids.epochMs(4),
			});
			assert.deepEqual((await ownerSees(world, "synced")).counts, { synced: 0, retrying: 1, paused: 0, stopped: 1 });
		});
	});

	it("lists the sessions in one state, the longest in it first", async () => {
		await withSessions(async (world, [s1, s2]) => {
			await report(world, s1, {
				state: { kind: "retrying", problem: failed("offline") },
				reportedAt: ids.epochMs(5),
			});
			await report(world, s2, {
				state: { kind: "retrying", problem: failed("offline") },
				reportedAt: ids.epochMs(3),
			});
			assert.deepEqual((await ownerSees(world, "retrying")).sessions, [s2, s1]);
			assert.deepEqual((await ownerSees(world, "synced")).sessions, []);
			await report(world, s2, { state: { kind: "synced" }, reportedAt: ids.epochMs(6) });
			assert.deepEqual((await ownerSees(world, "retrying")).sessions, [s1]);
			assert.deepEqual((await ownerSees(world, "synced")).sessions, [s2]);
		});
	});

	it("pages its list: the first page, then `more` loads the rest, the longest in the state still first", async () => {
		await withBackup(async (world) => {
			await setTarget(world, folderChoice(world));
			const target = (await targetOf(world))!.target;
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
						target,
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
			const target = "target-t" as BackupTargetId;
			await assert.rejects(store.states.inState.page({ target, state: none }, 10, context), (error) =>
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
			await reported(s2, 2, { kind: "retrying", problem: failed("offline") });
			// Reviewers' reproduction (p3, 2026-11-27): another error in the same kind moved `changedAt`, and a session
			// retrying for days went to the end of a list that puts the longest first.
			assert.equal(await reported(s2, 9, { kind: "retrying", problem: failed("offline") }), 0);
			await reported(s2, 10, { kind: "retrying", problem: failed("timeout") });
			assert.deepEqual(await stateOf(world, s2), {
				session: s2,
				state: { kind: "retrying", problem: failed("timeout") },
				changedAt: 2,
			});
			await reported(s1, 11, { kind: "paused", reason: "off" });
			assert.equal(await reported(s1, 12, { kind: "paused", reason: "off" }), 0);
			assert.equal((await stateOf(world, s1))?.changedAt, 11);
			await reported(s1, 13, { kind: "stopped", reason: "diverged", problem: why("diverged", "head moved") });
			await reported(s1, 14, { kind: "stopped", reason: "refused", problem: why("refused", "head moved") });
			assert.deepEqual(await stateOf(world, s1), {
				session: s1,
				state: { kind: "stopped", reason: "refused", problem: why("refused", "head moved") },
				changedAt: 13,
			});
			await reported(s1, 15, { kind: "stopped", reason: "refused", problem: why("refused", "too large") });
			assert.deepEqual(await stateOf(world, s1), {
				session: s1,
				state: { kind: "stopped", reason: "refused", problem: why("refused", "too large") },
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

/** No session in any state. */
const NONE: Counts = { synced: 0, retrying: 0, paused: 0, stopped: 0 };

/** What the second target type opens: a target nothing here writes to (none of its remote's members is called). */
const opened = {
	kind: "open",
	settings: {},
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
	name: "pi.other-target",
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

/** A target type whose place `slow` opens only once the test lets it: a pick of it checked after a later one. */
function slowTargetType(slow: Promise<void>, started: () => void) {
	return {
		name: "pi.slow-target",
		facet: defineFacet((host) =>
			contribute(host, "slow-target", (self) =>
				self.contribute(BackupTargets, {
					type: "slow",
					label: { namespace: "slow-target", key: "label", params: [] },
					settings: obj({ path: str() }),
					open: async (settings) => {
						if ((settings as { path: string }).path === "slow") {
							started();
							await slow;
						}
						// Opened with the settings asked: they are what a choice stores.
						return { ...opened, settings };
					},
					samePlace: (a, b) => (a as { path: string }).path === (b as { path: string }).path,
				}),
			),
		),
	};
}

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
			const first = (await targetOf(world))!.target;
			await report(world, session, { state: { kind: "synced" }, reportedAt: ids.epochMs(1) }, first);
			const catchUp = await world.t.host.get(CatchUp, {}, context);
			assert.equal((await catchUp.pending({ sessions: [session] }, context)).due.includes(session), false);
			const fresh = join(world.folder, "fresh");
			await mkdir(fresh);
			await setTarget(world, folderChoice(world, fresh));
			const second = (await targetOf(world))!.target;
			assert.equal((await catchUp.pending({ sessions: [session] }, context)).due.includes(session), true);
			// Page audit round 2: the new, empty folder said "Backed up" for the session the old one held.
			assert.deepEqual(
				await ownerSees(world, "synced"),
				{ counts: NONE, sessions: [] },
				"nothing backed up there yet",
			);
			// The old folder's uploader, late: its report says nothing of the new one.
			await report(world, session, { state: { kind: "synced" }, reportedAt: ids.epochMs(2) }, first);
			assert.deepEqual(await ownerSees(world, "synced"), { counts: NONE, sessions: [] }, "a late report dropped");
			// Backed up at the new one: counted, since then.
			await report(world, session, { state: { kind: "synced" }, reportedAt: ids.epochMs(3) }, second);
			assert.deepEqual(await ownerSees(world, "synced"), {
				counts: { ...NONE, synced: 1 },
				sessions: [session],
			});
			assert.equal((await stateOf(world, session))?.changedAt, 3, "since it was backed up at the new folder");
		});
	});

	it("keeps no state while no target is chosen, and counts none once the target is cleared", async () => {
		await withSessions(async (world, [s1]) => {
			await report(world, s1, { state: { kind: "paused", reason: "off" }, reportedAt: ids.epochMs(1) });
			assert.deepEqual((await ownerSees(world, "paused")).counts, { ...NONE, paused: 1 });
			await setTarget(world, null);
			assert.deepEqual(await asOwner(world, async (backup) => backup.counts.value), NONE, "cleared: none counted");
			await report(world, s1, { state: { kind: "paused", reason: "no_target" }, reportedAt: ids.epochMs(2) });
			assert.deepEqual(
				await asOwner(world, async (backup) => backup.counts.value),
				NONE,
				"nothing kept for no target",
			);
		});
	});

	// Astra, ERNDL-1793 round 1: a pick whose target opened slower was stored after the later pick (D1126: the store
	// orders them).
	it("keeps the latest pick: an earlier one checked after it was saved is refused at its commit", async () => {
		const slow = Promise.withResolvers<void>();
		const started = Promise.withResolvers<void>();
		const type = slowTargetType(slow.promise, started.resolve);
		await withBackup(
			async (world) => {
				// What the earlier pick answered: its refusal, else nothing.
				const outcome = await asOwner(world, async (backup, ctx) => {
					const earlier = backup.setTarget({ type: "slow", settings: { path: "slow" } }, ctx).then(
						() => undefined,
						(error: unknown) => error,
					);
					await started.promise;
					try {
						await backup.setTarget({ type: "slow", settings: { path: "later" } }, ctx);
					} finally {
						slow.resolve();
					}
					return earlier;
				});
				assert.deepEqual((await targetOf(world))?.settings, { path: "later" }, "the latest pick is stored");
				await refused(
					outcome === undefined ? Promise.resolve() : Promise.reject(outcome),
					"invalid",
					"targetSuperseded",
				);
			},
			[type],
		);
	});

	// Astra, ERNDL-1793 round 2: a later pick whose transaction was cancelled before its commit still counted as saved.
	it("counts only a pick that committed: a later one cancelled before its commit supersedes nothing", async () => {
		const slow = Promise.withResolvers<void>();
		const started = Promise.withResolvers<void>();
		const cancel = new AbortController();
		const type = {
			name: "pi.cancel-target",
			facet: defineFacet((host) =>
				contribute(host, "cancel-target", (self) =>
					self.contribute(BackupTargets, {
						type: "cancel",
						label: { namespace: "cancel-target", key: "label", params: [] },
						settings: obj({ path: str() }),
						open: async (settings) => {
							if ((settings as { path: string }).path === "a") {
								started.resolve();
								await slow.promise;
							}
							// Opened with the settings asked: they are what a choice stores.
							return { ...opened, settings };
						},
						// The later pick's transaction compares places: it is cancelled right there, before its commit.
						samePlace: (a, b) => {
							if ((b as { path: string }).path === "b") cancel.abort();
							return (a as { path: string }).path === (b as { path: string }).path;
						},
					}),
				),
			),
		};
		await withBackup(
			async (world) => {
				await asOwner(world, async (backup, ctx) => {
					await backup.setTarget({ type: "cancel", settings: { path: "initial" } }, ctx);
					const first = backup.setTarget({ type: "cancel", settings: { path: "a" } }, ctx).then(
						() => "saved",
						(error: unknown) => error,
					);
					await started.promise;
					try {
						await assert.rejects(
							backup.setTarget({ type: "cancel", settings: { path: "b" } }, withAbortSignal(cancel.signal, ctx)),
						);
						assert.deepEqual(
							backup.target.value?.settings,
							{ path: "initial" },
							"the cancelled pick saved nothing",
						);
					} finally {
						slow.resolve();
					}
					assert.equal(await first, "saved", "the earlier pick, the latest committed, is saved");
				});
				assert.deepEqual((await targetOf(world))?.settings, { path: "a" });
			},
			[type],
		);
	});

	// Opus and Astra, ERNDL-1793 round 3: the pick count started at 0 again after a live reload while the saved number
	// stayed, so the next picks were refused as older.
	it("counts on from the saved pick after a live reload: the next pick saves", async (t) => {
		const caught = catchLoads(t);
		await withBackup(async (world) => {
			const folder = folderChoice(world);
			await setTarget(world, folder);
			await setTarget(world, null);
			await reloadBackup(world, caught);
			const after = await setTarget(world, folder).then(
				() => "saved",
				(error: unknown) => error,
			);
			assert.equal(after, "saved", "the pick after the reload is saved");
			assert.equal((await targetOf(world))?.type, "folder");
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

/** The counts as version 1 of the store kept them (every row's, whatever its target). */
const CountsV1 = backupPlugin.document("counts", {
	schema: Counts,
	version: 1,
	initial: () => ({ synced: 0, retrying: 0, paused: 0, stopped: 0 }),
	persist: true,
	checkpointWhen: () => true,
});

/** Version 1 of the store, written through an object of the store's own name, so its tables are the same ones. */
const OldStore = backupPlugin.local("store", { version: 1, params: {}, members: { fill: method() } });

/** Session `n`'s id. */
const old = (n: number) => ids.session(`old-${n}`);

/** Writes, with version 1's definitions, three sessions' states (one per stored kind with a sentence) and a tracked one. */
const oldFacet = defineFacet((host) => {
	host.serve(OldStore, (_params, self) => {
		const rows = self.table(SessionsV1);
		const counts = self.document(CountsV1);
		return {
			fill: (ctx) =>
				self.tx(async (tx) => {
					tx.put(rows, { session: old(1), kind: "synced", state: { kind: "synced" }, changedAt: ids.epochMs(1) });
					const retrying = { kind: "retrying", error: "connect ECONNREFUSED" } as const;
					tx.put(rows, { session: old(2), kind: "retrying", state: retrying, changedAt: ids.epochMs(2) });
					const stopped = { kind: "stopped", reason: "invalid_target", error: "backup: target unusable" } as const;
					tx.put(rows, { session: old(3), kind: "stopped", state: stopped, changedAt: ids.epochMs(3) });
					tx.put(rows, { session: old(4), kind: "none", changedAt: NO_TIME });
					Object.assign(await tx.draft(counts), { synced: 1, retrying: 1, paused: 0, stopped: 1 });
					return null;
				}, ctx),
		};
	});
});

/** Version 2 of the store's tables read through an object of the store's own name: its rows and counts as they open. */
const NewStore = backupPlugin.local("store", {
	version: 2,
	params: {},
	members: { read: method(obj({}), obj({ rows: arr(unknown()), counts: Counts })) },
});

/** Reads, with version 2's definitions, the four sessions' rows and the counts. */
const newFacet = defineFacet((host) => {
	host.serve(NewStore, (_params, self) => {
		const rows = self.table(Sessions);
		const counts = self.document(StateCounts);
		return {
			read: (_args, ctx) =>
				self.tx(
					async (tx) => ({
						rows: await Promise.all([1, 2, 3, 4].map((n) => tx.get(rows, { session: old(n) }))),
						counts: counts.value,
					}),
					ctx,
				),
		};
	});
});

describe("a store version 1 wrote", () => {
	it("opens with its states nobody's target (none counted or listed), each sentence the details of the plugin's message", async () => {
		const path = join(await mkdtemp(join(tmpdir(), "pi-roam-backup-store-")), "store.db");
		try {
			await on(path, oldFacet, async (host) => {
				await (await host.get(OldStore, {}, context)).fill(context);
			});
			await on(path, newFacet, async (host) => {
				const read = await (await host.get(NewStore, {}, context)).read({}, context);
				assert.deepEqual(read.counts, NONE, "version 1's counts were of every target: none now");
				// The rows as the probe read them from the table: its own rows, of its columns.
				const rows = read.rows as readonly (
					| { readonly target: string; readonly state?: BackupState }
					| undefined
				)[];
				const [synced, retrying, stopped, tracked] = rows;
				// The rows version 1 left name no target (`""`): no chosen target counts or lists them.
				assert.deepEqual(
					rows.map((row) => row?.target),
					["", "", "", ""],
				);
				assert.deepEqual(synced?.state, { kind: "synced" });
				assert.deepEqual(retrying?.state, {
					kind: "retrying",
					problem: { message: messages.message("uploadFailed"), details: "connect ECONNREFUSED" },
				});
				assert.deepEqual(stopped?.state, {
					kind: "stopped",
					reason: "invalid_target",
					problem: { message: stoppedMessage("invalid_target"), details: "backup: target unusable" },
				});
				assert.deepEqual(
					tracked,
					{ session: old(4), target: "", kind: "none", changedAt: NO_TIME },
					"still tracked",
				);
			});
		} finally {
			await rm(dirname(path), { recursive: true, force: true });
		}
	});
});

/** A host on the store file at `path` with `facet` loaded, for `work`; closed after it. */
async function on(path: string, facet: Facet<PiRoamPrincipal>, work: (host: Host<PiRoamPrincipal>) => Promise<void>) {
	const store = await openStore(sqliteBackend(await openNodeSqliteDatabase(path)), context);
	const host = createHost<PiRoamPrincipal>({
		address: Server(),
		principal: { kind: "server" },
		principalKey: callerKey,
		store,
		onError: (error) => assert.fail(error.kind),
	});
	try {
		await host.load([{ name: backupPlugin.name, facet }], context);
		await work(host);
	} finally {
		await host.close(context);
		await store.close(context);
	}
}
