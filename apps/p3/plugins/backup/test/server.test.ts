// The backup plugin on the server (plugin tier; restart and reload are in `e2e.test.ts`).
// - The owner sets the default and each session's own choice, and a session's worker sees the result; a worker's
//   reported state is stored only when it changes; the owner sees the counts by state and the sessions in one state;
//   only the owner may use `Backups` and `BackupsList`, and only a session's worker `SessionBackup`.
// - A store version 1 wrote (596540d43) and one version 2 wrote (d725b9d53), each opened by this version (decision
//   125): the choices and states stay, typed; a state reported now is there after the next start. A two-version
//   restart is not possible in-tree: a stand-in of the older plugin writes the old rows.
// - The store's work: a report in the same state writes nothing (counted), another reason or error in the same kind
//   keeps `since`.
// - Where backups go: the owner's choice is kept and cleared; one that does not open is refused with why, and the last
//   good choice stays.

import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { openNodeSqliteDatabase } from "@earendil-works/chord/sqlite/node";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	contribute,
	createHost,
	defineDocument,
	defineFacet,
	defineTable,
	evolveTable,
	host as hostColumn,
	int,
	isChordError,
	json,
	local,
	method,
	num,
	obj,
	openStore,
	type P3Principal,
	type Reference,
	Server,
	Session,
	type StoreSelf,
	sqliteBackend,
	str,
	unknown,
} from "@earendil-works/p3/v1";
import {
	type ServerRuntime,
	ServerRuntime as ServerRuntimeRegistry,
	type SessionSyncStore,
	WorkerRunners,
} from "@earendil-works/p3/v1/server";
import { testPlugin } from "@earendil-works/p3/v1/testing";
import environmentsServer from "../../environments/server.ts";
import { SessionKind } from "../../sessions/kind.ts";
import sessionsServer from "../../sessions/server.ts";
import { ThingsStore } from "../../things/contract.server.ts";
import { make } from "../../things/kind-server.ts";
import thingsServer from "../../things/server.ts";
import { refused } from "../../things/test/kind-server.ts";
import { type World, world } from "../../things/test/world.ts";
import {
	type BackupState,
	type BackupStatus,
	Backups,
	BackupsList,
	type Counts,
	SessionBackup,
	type SessionBackupRow,
	type StateKind,
} from "../contract.ts";
import backupServer from "../server.ts";
import { BackupStore } from "../store.ts";
import { BackupTargets } from "../targets.ts";
import { setTarget, targetOf, withTargets } from "./with-targets.ts";

/** The plugin's directory. */
const PLUGIN = fileURLToPath(new URL("../", import.meta.url));

/** A session's worker. */
const WORKER: P3Principal = { kind: "worker", session: "s1" };

/**
 * The plugin's server facet, with the things plugin (who the owner is; which sessions exist: session workspaces), the
 * sessions plugin and the environments plugin (where a new session works); `test` gets the owner
 * and the ids of two new sessions.
 */
async function withServerFacet(
	test: (t: Awaited<ReturnType<typeof testPlugin>>, owner: P3Principal, sessions: [string, string]) => Promise<void>,
): Promise<void> {
	const stubs = [
		{ name: "@earendil-works/p3-things", facet: thingsServer },
		{ name: "@earendil-works/p3-sessions", facet: sessionsServer },
		{ name: "@earendil-works/p3-environments", facet: environmentsServer },
	];
	const t = await testPlugin(PLUGIN, { kind: "server", stubs }, context);
	try {
		const [person] = await t.root(
			async (ctx) => (await (await ctx.get(ThingsStore, {})).persons.owners.page({}, 1, ctx)).items,
			context,
		);
		// Sessions are workspaces in Pi, made as server code does (no Make tick checked).
		const create = (title: string) =>
			t.root(async (ctx) => {
				const things = await ctx.get(ThingsStore, {});
				const [pi] = (await things.workspaces.children.page({ parent: "" }, 1, ctx)).items;
				const by = { kind: "plugin", plugin: "test" } as const;
				return make(SessionKind, { name: title, workspace: pi!.workspace, by, input: {} }, ctx);
			}, context);
		const sessions: [string, string] = [await create("one"), await create("two")];
		await test(t, { kind: "person", id: person!.person, name: person!.name }, sessions);
	} finally {
		await t.close(context);
	}
}

describe("the default", () => {
	it("starts off; once the owner turns it on, a session's worker sees it", async () => {
		await withServerFacet(async (t, owner) => {
			const before = await t.root(async (ctx) => (await ctx.get(SessionBackup, {})).enabled.value, context, {
				principal: WORKER,
			});
			assert.equal(before, false);
			await t.root(
				async (ctx) => {
					const backups = await ctx.get(Backups, {});
					assert.equal(backups.defaultEnabled.value, false);
					await backups.setDefault(true, ctx);
					assert.equal(backups.defaultEnabled.value, true);
				},
				context,
				{ principal: owner },
			);
			const after = await t.root(async (ctx) => (await ctx.get(SessionBackup, {})).enabled.value, context, {
				principal: WORKER,
			});
			assert.equal(after, true);
		});
	});
});

/** Whether session `session`'s worker is told to back up its store. */
async function enabledFor(t: Awaited<ReturnType<typeof testPlugin>>, session: string): Promise<boolean> {
	return t.root(async (ctx) => (await ctx.get(SessionBackup, {})).enabled.value, context, {
		principal: { kind: "worker", session },
	});
}

describe("a session's own choice", () => {
	it("wins over the default, and stays when the default is turned off and on again", async () => {
		await withServerFacet(async (t, owner, [s1, s2]) => {
			await t.root(
				async (ctx) => {
					const backups = await ctx.get(Backups, {});
					await backups.setDefault(true, ctx);
					await backups.setSession({ session: s1, enabled: false }, ctx);
				},
				context,
				{ principal: owner },
			);
			assert.equal(await enabledFor(t, s1), false);
			assert.equal(await enabledFor(t, s2), true);
			await t.root(
				async (ctx) => {
					const backups = await ctx.get(Backups, {});
					await backups.setDefault(false, ctx);
					await backups.setDefault(true, ctx);
				},
				context,
				{ principal: owner },
			);
			assert.equal(await enabledFor(t, s1), false);
			assert.equal(await enabledFor(t, s2), true);
		});
	});

	it("backs up only the sessions turned on while the default is off, until they follow it again", async () => {
		await withServerFacet(async (t, owner, [s1, s2]) => {
			const setSession = (session: string, enabled: boolean | null) =>
				t.root(async (ctx) => (await ctx.get(Backups, {})).setSession({ session, enabled }, ctx), context, {
					principal: owner,
				});
			await setSession(s2, true);
			assert.equal(await enabledFor(t, s1), false);
			assert.equal(await enabledFor(t, s2), true);
			await setSession(s2, null);
			assert.equal(await enabledFor(t, s2), false);
			// A row with a choice only goes with it.
			const { items } = await t.root(
				async (ctx) => (await ctx.get(BackupStore, {})).choices.one.page({ session: s2 }, 1, ctx),
				context,
			);
			assert.deepEqual(items, []);
		});
	});

	it("refuses a choice for a session that does not exist", async () => {
		await withServerFacet(async (t, owner) => {
			await assert.rejects(
				t.root(
					async (ctx) => (await ctx.get(Backups, {})).setSession({ session: "nope", enabled: true }, ctx),
					context,
					{ principal: owner },
				),
				(error) => isChordError(error, "invalid"),
			);
		});
	});
});

/** What session `session`'s worker reports. */
async function report(t: Awaited<ReturnType<typeof testPlugin>>, session: string, status: BackupStatus): Promise<void> {
	await t.root(async (ctx) => (await ctx.get(SessionBackup, {})).report({ status }, ctx), context, {
		principal: { kind: "worker", session },
	});
}

/** Session `session`'s stored state, if it reported one. */
async function stateOf(
	t: Awaited<ReturnType<typeof testPlugin>>,
	session: string,
): Promise<SessionBackupRow | undefined> {
	const { items } = await t.root(
		async (ctx) => (await ctx.get(BackupStore, {})).states.one.page({ session }, 1, ctx),
		context,
	);
	return items[0];
}

describe("a session's reported state", () => {
	it("is stored when it changes, and not when only the upload moves on", async () => {
		await withServerFacet(async (t, _owner, [s1]) => {
			assert.equal(await stateOf(t, s1), undefined);
			await report(t, s1, { state: { kind: "uploading" }, at: 1 });
			// `uploading` is never stored.
			assert.equal(await stateOf(t, s1), undefined);
			await report(t, s1, { state: { kind: "synced" }, syncedHead: 3, at: 2 });
			assert.deepEqual(await stateOf(t, s1), { session: s1, state: { kind: "synced" }, since: 2 });
			// The same state again: `since` stays, nothing is written.
			await report(t, s1, { state: { kind: "synced" }, syncedHead: 7, at: 5 });
			assert.deepEqual(await stateOf(t, s1), { session: s1, state: { kind: "synced" }, since: 2 });
			await report(t, s1, { state: { kind: "stopped", reason: "diverged", error: "head moved" }, at: 9 });
			assert.deepEqual(await stateOf(t, s1), {
				session: s1,
				state: { kind: "stopped", reason: "diverged", error: "head moved" },
				since: 9,
			});
		});
	});

	it("is refused for a session that does not exist, and makes no row", async () => {
		await withServerFacet(async (t) => {
			// Reviewers' reproduction (Opus, Astra, Fable, 2026-11-27): a late report of a deleted session made its row
			// again.
			await assert.rejects(report(t, "nope", { state: { kind: "synced" }, at: 1 }), (error) =>
				isChordError(error, "invalid"),
			);
			assert.equal(await stateOf(t, "nope"), undefined);
		});
	});

	it("and the session's own choice share a row: setting one keeps the other", async () => {
		await withServerFacet(async (t, owner, [s1]) => {
			const setSession = (enabled: boolean | null) =>
				t.root(async (ctx) => (await ctx.get(Backups, {})).setSession({ session: s1, enabled }, ctx), context, {
					principal: owner,
				});
			await setSession(true);
			await report(t, s1, { state: { kind: "retrying", error: "offline" }, at: 4 });
			assert.equal(await enabledFor(t, s1), true);
			await setSession(null);
			assert.deepEqual(await stateOf(t, s1), {
				session: s1,
				state: { kind: "retrying", error: "offline" },
				since: 4,
			});
			assert.equal(await enabledFor(t, s1), false);
		});
	});
});

/** What the owner sees: how many sessions are in each state, and the sessions in state `state`, in order. */
async function ownerSees(
	t: Awaited<ReturnType<typeof testPlugin>>,
	owner: P3Principal,
	state: "synced" | "retrying" | "paused" | "stopped",
): Promise<{ counts: Counts; sessions: string[] }> {
	return t.root(
		async (ctx) => {
			const counts = (await ctx.get(Backups, {})).counts.value;
			// A `listOf` member has rows while followed (ERNDL-1242): read as a page showing it does.
			const { rows } = (await (await ctx.get(BackupsList, { view: "test", state })).list.watch(ctx)).value;
			return { counts, sessions: rows.map((row) => row.session) };
		},
		context,
		{ principal: owner },
	);
}

describe("the owner's overview", () => {
	it("counts the sessions in each state, moving a session when its state changes", async () => {
		await withServerFacet(async (t, owner, [s1, s2]) => {
			await report(t, s1, { state: { kind: "synced" }, at: 1 });
			await report(t, s2, { state: { kind: "retrying", error: "offline" }, at: 2 });
			assert.deepEqual((await ownerSees(t, owner, "synced")).counts, {
				synced: 1,
				retrying: 1,
				paused: 0,
				stopped: 0,
			});
			await report(t, s1, { state: { kind: "stopped", reason: "diverged", error: "head moved" }, at: 3 });
			// The same state with another reason: the counts stay.
			await report(t, s1, { state: { kind: "stopped", reason: "refused", error: "too large" }, at: 4 });
			assert.deepEqual((await ownerSees(t, owner, "synced")).counts, {
				synced: 0,
				retrying: 1,
				paused: 0,
				stopped: 1,
			});
		});
	});

	it("lists the sessions in one state, the longest in it first", async () => {
		await withServerFacet(async (t, owner, [s1, s2]) => {
			await report(t, s1, { state: { kind: "retrying", error: "offline" }, at: 5 });
			await report(t, s2, { state: { kind: "retrying", error: "offline" }, at: 3 });
			assert.deepEqual((await ownerSees(t, owner, "retrying")).sessions, [s2, s1]);
			assert.deepEqual((await ownerSees(t, owner, "synced")).sessions, []);
			await report(t, s2, { state: { kind: "synced" }, at: 6 });
			assert.deepEqual((await ownerSees(t, owner, "retrying")).sessions, [s1]);
			assert.deepEqual((await ownerSees(t, owner, "synced")).sessions, [s2]);
		});
	});

	it("is asked for a stored state's kind only: a session without a state is in no list", async () => {
		await withServerFacet(async (t, owner, [s1]) => {
			await t.root(
				async (ctx) => (await ctx.get(Backups, {})).setSession({ session: s1, enabled: true }, ctx),
				context,
				{
					principal: owner,
				},
			);
			// Reviewers' reproduction (Opus, Astra, Fable, 2026-11-27): `none` listed s1 with no state. The cast is the
			// caller the types would stop: the query's argument check refuses it.
			const none = "none" as StateKind;
			await assert.rejects(
				t.root(
					async (ctx) => (await ctx.get(BackupStore, {})).states.inState.page({ state: none }, 10, ctx),
					context,
				),
				(error) => isChordError(error, "invalid"),
			);
		});
	});
});

describe("who may use what", () => {
	it("gives Backups and BackupsList to the owner only", async () => {
		await withServerFacet(async (t) => {
			for (const principal of [{ kind: "person", id: "p", name: "P" }, WORKER] satisfies P3Principal[]) {
				await assert.rejects(
					t.root(async (ctx) => ctx.get(Backups, {}, { readyTimeout: 500 }), context, { principal }),
					(error) => isChordError(error, "forbidden"),
				);
				await assert.rejects(
					t.root(
						async (ctx) => ctx.get(BackupsList, { view: "test", state: "synced" }, { readyTimeout: 500 }),
						context,
						{ principal },
					),
					(error) => isChordError(error, "forbidden"),
				);
			}
		});
	});

	it("gives SessionBackup to a session's worker only", async () => {
		await withServerFacet(async (t, owner) => {
			await assert.rejects(
				t.root(async (ctx) => ctx.get(SessionBackup, {}, { readyTimeout: 500 }), context, { principal: owner }),
				(error) => isChordError(error, "forbidden"),
			);
		});
	});
});

/** The sessions' table as version 1 defined it (596540d43): a session's own choice, `on` or `off`. */
const SessionsV1 = defineTable("backup.sessions", {
	version: 1,
	columns: { session: hostColumn(Session), choice: str() },
	key: ["session"],
});

/** Version 2 as d725b9d53 deployed it: the state as text columns. */
const SessionsV2 = evolveTable(SessionsV1, (t) =>
	t
		.add("state", str({ default: "none" }))
		.add("reason", str({ default: "" }))
		.add("error", str({ default: "" }))
		.add("since", int({ default: 0 }))
		.index("by_state", ["state", "since"]),
);

describe("a store version 1 wrote (decision 125)", () => {
	// A store of 596540d43 was refused: version 1 had been edited in place (p3-base, 2026-11-27).
	it("opens: the choices stay, no state until a report; a state reported now is there after the next start", async () => {
		const dir = await mkdtemp(join(tmpdir(), "p3-backup-v1-"));
		try {
			const path = join(dir, "v1.sqlite");
			await writtenByOlder(path, (self) => {
				const rows = self.table(SessionsV1);
				return (ctx) =>
					self.tx(async (tx) => {
						tx.put(rows, { session: Session({ id: "s1" }), choice: "on" });
						tx.put(rows, { session: Session({ id: "s2" }), choice: "off" });
						return null;
					}, ctx);
			});
			const retrying = { session: "s1", state: { kind: "retrying", error: "offline" }, since: 4 } as const;
			for (let start = 0; start < 2; start++) {
				await opened(dir, path, async (backup) => {
					const enabled = async (session: string) =>
						(await backup.choices.one.page({ session }, 1, context)).items[0]?.enabled;
					assert.deepEqual([await enabled("s1"), await enabled("s2")], [true, false]);
					const state = (await backup.states.one.page({ session: "s1" }, 1, context)).items[0];
					if (start === 0) {
						assert.equal(state, undefined);
						await backup.report({ session: "s1", status: { state: retrying.state, at: 4 } }, context);
					} else assert.deepEqual(state, retrying);
					const inState = await backup.states.inState.page({ state: "retrying" }, 10, context);
					assert.deepEqual(inState.items, [retrying]);
				});
			}
		} finally {
			await rm(dir, { recursive: true, force: true });
		}
	});
});

/** The counts as the plugin stores them (version 1): what an older version wrote with its rows. */
const CountsV1 = defineDocument("backup.counts", {
	schema: obj({ synced: num(), retrying: num(), paused: num(), stopped: num() }),
	version: 1,
	initial: () => ({ synced: 0, retrying: 0, paused: 0, stopped: 0 }),
	persist: true,
	checkpointWhen: () => true,
});

/** A row of version 2, as its plugin wrote it. */
function row(
	session: string,
	{
		choice,
		state,
		reason = "",
		error = "",
		since,
	}: { choice: string; state: string; reason?: string; error?: string; since: number },
) {
	return { session: Session({ id: session }), choice, state, reason, error, since };
}

describe("a store version 2 wrote (decision 125)", () => {
	it("opens: each text choice and state reads back typed, the counts stay; a report compares with it", async () => {
		const dir = await mkdtemp(join(tmpdir(), "p3-backup-v2-"));
		try {
			const path = join(dir, "v2.sqlite");
			await writtenByOlder(path, (self) => {
				const rows = self.table(SessionsV2);
				const counts = self.document(CountsV1);
				return (ctx) =>
					self.tx(async (tx) => {
						tx.put(
							rows,
							row("s1", { choice: "on", state: "stopped", reason: "diverged", error: "head moved", since: 3 }),
						);
						tx.put(rows, row("s2", { choice: "off", state: "none", since: 0 }));
						tx.put(rows, row("s3", { choice: "default", state: "paused", reason: "off", since: 5 }));
						tx.put(rows, row("s4", { choice: "default", state: "synced", since: 7 }));
						tx.put(rows, row("s5", { choice: "default", state: "retrying", error: "offline", since: 2 }));
						tx.put(
							rows,
							row("s6", {
								choice: "default",
								state: "stopped",
								reason: "refused",
								error: "too large",
								since: 4,
							}),
						);
						tx.put(
							rows,
							row("s7", { choice: "default", state: "stopped", reason: "behind", error: "lost", since: 6 }),
						);
						// The counts its writer kept with those rows.
						Object.assign(await tx.draft(counts), { synced: 1, retrying: 1, paused: 1, stopped: 3 });
						return null;
					}, ctx);
			});
			await opened(dir, path, async (backup) => {
				const enabled = async (session: string) =>
					(await backup.choices.one.page({ session }, 1, context)).items[0]?.enabled;
				const state = async (session: string) => (await backup.states.one.page({ session }, 1, context)).items[0];
				const inState = async (state: StateKind) =>
					(await backup.states.inState.page({ state }, 10, context)).items;
				// `default` follows the default: no choice of its own.
				assert.deepEqual([await enabled("s1"), await enabled("s2"), await enabled("s3")], [true, false, null]);
				assert.deepEqual(await state("s1"), {
					session: "s1",
					state: { kind: "stopped", reason: "diverged", error: "head moved" },
					since: 3,
				});
				assert.equal(await state("s2"), undefined);
				assert.deepEqual(await state("s3"), { session: "s3", state: { kind: "paused", reason: "off" }, since: 5 });
				assert.deepEqual(await state("s4"), { session: "s4", state: { kind: "synced" }, since: 7 });
				assert.deepEqual(await state("s5"), {
					session: "s5",
					state: { kind: "retrying", error: "offline" },
					since: 2,
				});
				assert.deepEqual(await state("s6"), {
					session: "s6",
					state: { kind: "stopped", reason: "refused", error: "too large" },
					since: 4,
				});
				assert.deepEqual(await state("s7"), {
					session: "s7",
					state: { kind: "stopped", reason: "behind", error: "lost" },
					since: 6,
				});
				assert.deepEqual(backup.counts.value, { synced: 1, retrying: 1, paused: 1, stopped: 3 });
				// The same state as the converted one: nothing written, `since` stays.
				const stopped = { kind: "stopped", reason: "diverged", error: "head moved" } as const;
				await backup.report({ session: "s1", status: { state: stopped, at: 9 } }, context);
				assert.equal((await state("s1"))?.since, 3);
				await backup.report(
					{ session: "s4", status: { state: { kind: "retrying", error: "offline" }, at: 10 } },
					context,
				);
				assert.deepEqual(await inState("retrying"), [
					{ session: "s5", state: { kind: "retrying", error: "offline" }, since: 2 },
					{ session: "s4", state: { kind: "retrying", error: "offline" }, since: 10 },
				]);
				assert.deepEqual(backup.counts.value, { synced: 0, retrying: 2, paused: 1, stopped: 3 });
			});
		} finally {
			await rm(dir, { recursive: true, force: true });
		}
	});
});

/** The target's table as version 1 defined it (fa2c66d7a): the one row's type and settings, no id. */
const TargetsV1 = defineTable("backup.target", {
	version: 1,
	columns: { id: str(), type: str(), settings: json(unknown(), { version: 1 }) },
	key: ["id"],
});

describe("a target version 1 wrote, and the states versions 4 and 5 add (decision 125)", () => {
	it("opens: the chosen target gets the id `first`; a state of version 4's and 5's reasons is kept", async () => {
		const dir = await mkdtemp(join(tmpdir(), "p3-backup-v4-"));
		try {
			const path = join(dir, "store.sqlite");
			await writtenByOlder(path, (self) => {
				const targets = self.table(TargetsV1);
				const rows = self.table(SessionsV2);
				return (ctx) =>
					self.tx(async (tx) => {
						tx.put(targets, { id: "pi", type: "folder", settings: { machine: "m", path: "/backups" } });
						tx.put(rows, row("s1", { choice: "on", state: "none", since: 0 }));
						return null;
					}, ctx);
			});
			await opened(dir, path, async (backup) => {
				assert.deepEqual(backup.target.value, {
					id: "first",
					type: "folder",
					settings: { machine: "m", path: "/backups" },
				});
				const invalid = { kind: "stopped", reason: "invalid_target", error: "not a folder" } as const;
				await backup.report({ session: "s1", status: { state: invalid, at: 3 } }, context);
				const state = (await backup.states.one.page({ session: "s1" }, 1, context)).items[0];
				assert.deepEqual(state, { session: "s1", state: invalid, since: 3 });
				// Version 5's reason, in the same store: a cell of the older version stays as it was beside it.
				const failed = { kind: "stopped", reason: "catch_up_failed", error: "no worker" } as const;
				await backup.report({ session: "s1", status: { state: failed, at: 4 } }, context);
				const again = (await backup.states.one.page({ session: "s1" }, 1, context)).items[0];
				assert.deepEqual(again, { session: "s1", state: failed, since: 3 });
			});
		} finally {
			await rm(dir, { recursive: true, force: true });
		}
	});
});

describe("the store's work", () => {
	it("writes nothing for the same state, and keeps `since` within a kind", async () => {
		const dir = await mkdtemp(join(tmpdir(), "p3-backup-work-"));
		try {
			const path = join(dir, "store.sqlite");
			// Two sessions with rows: a report needs a session's row or the session itself.
			await writtenByOlder(path, (self) => {
				const rows = self.table(SessionsV2);
				const counts = self.document(CountsV1);
				return (ctx) =>
					self.tx(async (tx) => {
						tx.put(rows, row("s1", { choice: "on", state: "none", since: 0 }));
						tx.put(rows, row("s2", { choice: "default", state: "retrying", error: "offline", since: 2 }));
						(await tx.draft(counts)).retrying = 1;
						return null;
					}, ctx);
			});
			await opened(dir, path, async (backup, now) => {
				const state = async (session: string) => (await backup.states.one.page({ session }, 1, context)).items[0];
				const reported = async (session: string, at: number, reported: BackupState) => {
					const commits = now.count("chord.store.commits");
					await backup.report({ session, status: { state: reported, at } }, context);
					return now.count("chord.store.commits") - commits;
				};
				// Reviewers' reproduction (Opus, Fable, 2026-11-27): another error in the same kind moved `since`, and
				// a session retrying for days went to the end of a list that puts the longest first.
				assert.equal(await reported("s2", 9, { kind: "retrying", error: "offline" }), 0);
				await reported("s2", 10, { kind: "retrying", error: "timeout" });
				assert.deepEqual(await state("s2"), {
					session: "s2",
					state: { kind: "retrying", error: "timeout" },
					since: 2,
				});
				await reported("s1", 11, { kind: "paused", reason: "off" });
				assert.equal(await reported("s1", 12, { kind: "paused", reason: "off" }), 0);
				assert.equal((await state("s1"))?.since, 11);
				await reported("s1", 13, { kind: "stopped", reason: "diverged", error: "head moved" });
				await reported("s1", 14, { kind: "stopped", reason: "refused", error: "head moved" });
				assert.deepEqual(await state("s1"), {
					session: "s1",
					state: { kind: "stopped", reason: "refused", error: "head moved" },
					since: 13,
				});
				await reported("s1", 15, { kind: "stopped", reason: "refused", error: "too large" });
				assert.deepEqual(await state("s1"), {
					session: "s1",
					state: { kind: "stopped", reason: "refused", error: "too large" },
					since: 13,
				});
				assert.deepEqual(backup.counts.value, { synced: 0, retrying: 1, paused: 0, stopped: 1 });
			});
		} finally {
			await rm(dir, { recursive: true, force: true });
		}
	});
});

/** A second target type, always open, to choose a target of another type than the folder. */
const otherTargetType = {
	name: "@earendil-works/p3-other-target",
	facet: defineFacet((host) =>
		contribute(host, "other-target", (self) =>
			self.contribute(BackupTargets, {
				type: "other",
				label: { namespace: "other-target", key: "label", params: [] },
				settings: obj({}),
				open: async () => ({
					kind: "open",
					// A target nothing in these tests writes to: none of its remote's members is called.
					target: { remote: {} as SessionSyncStore, device: "d", close: async () => {} },
				}),
			}),
		),
	),
};

describe("where backups go", () => {
	it("starts unset; a folder on this device is kept with an id, and null clears it", async () => {
		await withTargets(async (world) => {
			assert.equal(await targetOf(world), null);
			const choice = { type: "folder", settings: { machine: world.machine, path: world.folder } };
			await setTarget(world, choice);
			const chosen = await targetOf(world);
			assert.deepEqual(chosen, { id: chosen?.id, ...choice });
			assert.ok((chosen?.id ?? "").length > 0);
			await setTarget(world, null);
			assert.equal(await targetOf(world), null);
		});
	});

	it("shows a session's worker the target's id, and this Pi server's device", async () => {
		await withTargets(async (world) => {
			const seen = () =>
				world.t.root(
					async (ctx) => {
						const backup = await ctx.get(SessionBackup, {});
						return { target: backup.target.value, device: backup.device.value };
					},
					context,
					{ principal: { kind: "worker", session: "s1" } },
				);
			assert.equal((await seen()).target, null);
			await setTarget(world, { type: "folder", settings: { machine: world.machine, path: world.folder } });
			const { target, device } = await seen();
			assert.equal(target, (await targetOf(world))?.id);
			assert.deepEqual(JSON.parse(await readFile(join(world.dataDir, "backup-device.json"), "utf8")), { device });
		});
	});

	it("keeps a target's id when its settings are edited, and gives another target type a new one", async () => {
		await withTargets(
			async (world) => {
				await setTarget(world, { type: "folder", settings: { machine: world.machine, path: world.folder } });
				const first = (await targetOf(world))?.id;
				// The folder moved: the same target edited, its sessions resume where they were.
				const moved = join(world.folder, "moved");
				await mkdir(moved);
				await setTarget(world, { type: "folder", settings: { machine: world.machine, path: moved } });
				assert.equal((await targetOf(world))?.id, first);
				// Another target type: another target, its sessions start from a full copy.
				await setTarget(world, { type: "other", settings: {} });
				const other = (await targetOf(world))?.id;
				assert.ok(other !== undefined && other !== first);
				// Cleared and chosen again: a target of its own.
				await setTarget(world, null);
				await setTarget(world, { type: "folder", settings: { machine: world.machine, path: world.folder } });
				assert.notEqual((await targetOf(world))?.id, first);
			},
			[otherTargetType],
		);
	});

	it("refuses a choice that does not open, saying why, and keeps the last good one", async () => {
		await withTargets(async (world) => {
			const good = { type: "folder", settings: { machine: world.machine, path: world.folder } };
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
			assert.deepEqual(chosen, { id: chosen?.id, ...good });
		});
	});
});

/**
 * The stand-in of an older version's store: one write, of what the test gives it. Named as the real store: Chord names
 * its tables `backup.store:<table>`, so only under that name does it write into the real table.
 */
const OlderStore = local("backup.store", { version: 1, params: {}, members: { write: method() } });

/**
 * Writes into the store file at `path` what an older version of the plugin wrote: `writer` gets the stand-in's `self`
 * in its factory (where tables are opened) and returns the write.
 */
async function writtenByOlder(
	path: string,
	writer: (self: StoreSelf<P3Principal>) => (ctx: Ctx<P3Principal>) => Promise<null>,
): Promise<void> {
	const old = await openStore(sqliteBackend(await openNodeSqliteDatabase(path)), context);
	const host = createHost<P3Principal>({
		address: Server(),
		principal: { kind: "server" },
		store: old,
		onError: (error) => assert.fail(error.kind),
	});
	const older = defineFacet((facetHost) =>
		facetHost.serve(OlderStore, (_params, self) => {
			const write = writer(self);
			return { write };
		}),
	);
	await host.load([{ name: "@earendil-works/p3-backup", facet: older }], context);
	await (await host.get(OlderStore, {}, context)).write(context);
	await host.close(context);
	await old.close(context);
}

/**
 * Runs `fn` on this version's backup store over the store file at `path` (`dir` its data dir), nothing reported, with
 * the world it runs in (its counted work).
 */
async function opened(
	dir: string,
	path: string,
	fn: (backup: Reference<typeof BackupStore>, now: World) => Promise<void>,
): Promise<void> {
	const runtime = { dataDir: dir, workRoot: join(dir, "work"), machine: { user: "test", hostname: "test" } };
	const now = await world(
		context,
		[
			{
				name: "p3.server",
				facet: defineFacet((facetHost) => {
					// The sessions plugin reads its data dir, work root and machine only.
					facetHost.serve(ServerRuntimeRegistry, { compose: () => runtime as ServerRuntime });
					facetHost.serve(WorkerRunners, { compose: () => undefined });
				}),
			},
			{ name: "@earendil-works/p3-environments", facet: environmentsServer },
			{ name: "@earendil-works/p3-sessions", facet: sessionsServer },
			{ name: "@earendil-works/p3-backup", facet: backupServer },
		],
		{ at: path },
	);
	try {
		await fn(await now.host.get(BackupStore, {}, context), now);
		assert.deepEqual(now.errors, []);
	} finally {
		await now.close(context);
	}
}
