// The backup's catch-up (`catch-up.ts`), plugin tier (a real worker uploading is in `e2e.test.ts`):
// - which sessions are pending: every live one, page by page in id order, until its worker reports `synced` for the
//   current target (through `SessionBackup`, the door); an archived one is skipped (no route starts its worker), and
//   pending again once restored; none without a target; a new target makes them pending again;
// - a session that fails waits 30 minutes, then twice as long each time, at most a day; failing for 7 days it is given
//   up and its backup state is `stopped` (`catch_up_failed`); a `synced` catches it up again;
// - the wait for a session's report ends on a settled state, not on `uploading`, and with its context;
// - a session forgotten is due again; a synced report already stored commits nothing; a late report of the previous
//   target ends no wait of this target's; a removed session's row never comes back (a hold failing, a report late);
// - holding a worker: its settled state answered, `stopped` with why; one that does not start, or does not settle
// within   its bound, failed (p4's route keeps retrying a start it cannot make, so the bound decides: the plugin tier's
// case   of p3 is this one); a cancel stays a cancel;
// - an old store's catch-up rows (version 1: `failingSince`) read with it as `firstFailedAt`;
// - a run: with backup on and a target, it waits for each due session's worker.

import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";
import {
	type Context,
	BACKGROUND_CONTEXT as context,
	defineFacet,
	local,
	method,
	obj,
	type SessionId,
	unknown,
	withCancel,
} from "@earendil-works/p4/v1";
import { ServerRuntime } from "@earendil-works/p4/v1/server";
import { ids } from "@earendil-works/p4/v1/testing";
import { eventually } from "../../../test/until.ts";
import { ThingsStore } from "../../things/contract.server.ts";
import { CatchUp, CaughtUp, CaughtUpV1, holdWorker, type WorkerHold } from "../catch-up.ts";
import { type BackupStatus, type BackupTargetId, SessionBackup } from "../contract.ts";
import { BackupStore } from "../store.ts";
import {
	archive,
	type BackupWorld,
	folderChoice,
	newSession,
	setEnabled,
	setTarget,
	targetOf,
	withBackup,
} from "./backup-world.ts";
import { onStoreFile, withStoreFile } from "./store-file.ts";

/** The sessions a test makes: `a` and `b` live, `c` archived. */
type Sessions = { readonly a: SessionId; readonly b: SessionId; readonly c: SessionId };

/**
 * Runs `test` with sessions `a`, `b` and `c` (archived) and a folder target chosen; backup itself is off by default.
 */
async function withSessions(
	test: (world: BackupWorld, s: Sessions, target: BackupTargetId) => Promise<void>,
): Promise<void> {
	await withBackup(async (world) => {
		const s = { a: await newSession(world, "a"), b: await newSession(world, "b"), c: await newSession(world, "c") };
		await archive(world, s.c);
		await setTarget(world, folderChoice(world));
		await test(world, s, (await targetOf(world))!.target);
	});
}

/** What the catch-up has pending over every page, the due and given-up sessions sorted. */
async function pending({ t }: BackupWorld) {
	const catchUp = await t.host.get(CatchUp, {}, context);
	const due: SessionId[] = [];
	const givenUp: SessionId[] = [];
	let waiting = 0;
	let after: string | undefined;
	do {
		const page = await catchUp.pending(after === undefined ? {} : { after }, context);
		due.push(...page.due);
		givenUp.push(...page.givenUp);
		waiting += page.waiting;
		after = page.next ?? undefined;
	} while (after !== undefined);
	return { due: due.sort(), waiting, givenUp: givenUp.sort() };
}

/** `ids` sorted, as `pending` answers them. */
const sorted = (...ids: string[]) => ids.sort();

/** Session `session`'s worker reports `state`, for `target` when given, through the door. */
async function report({ t }: BackupWorld, session: SessionId, state: BackupStatus["state"], target?: BackupTargetId) {
	await t.root(
		async (ctx) =>
			(await ctx.get(SessionBackup, {})).report(
				{ status: { state, reportedAt: ids.epochMs(1) }, ...(target === undefined ? {} : { target }) },
				ctx,
			),
		context,
		{ principal: { kind: "worker", session } },
	);
}

/** Session `session` failed to catch up. */
async function failed({ t }: BackupWorld, session: SessionId) {
	await (await t.host.get(CatchUp, {}, context)).failed({ session, error: "no worker" }, context);
}

/** Session `session`'s stored backup state. */
async function stateOf({ t }: BackupWorld, session: SessionId) {
	return (await (await t.host.get(BackupStore, {}, context)).states.one.page({ session }, 1, context)).items[0]?.state;
}

const MINUTE = 60 * 1000;
/** A target other than the one chosen: the backup's own brand, made here for the test. */
const ANOTHER = "another" as BackupTargetId;

const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

describe("the sessions pending", () => {
	it("are every live session until its worker reports synced for the current target", async () => {
		await withSessions(async (world, { a, b }, target) => {
			assert.deepEqual((await pending(world)).due, sorted(a, b));
			// Not caught up: still uploading, synced for another target, or with none named.
			await report(world, a, { kind: "uploading" }, target);
			await report(world, a, { kind: "synced" }, ANOTHER);
			await report(world, a, { kind: "synced" });
			assert.deepEqual((await pending(world)).due, sorted(a, b));
			await report(world, a, { kind: "synced" }, target);
			assert.deepEqual((await pending(world)).due, [b]);
			// A late report for another target (one chosen before) leaves it caught up.
			await report(world, a, { kind: "synced" }, ANOTHER);
			assert.deepEqual((await pending(world)).due, [b]);
		});
	});

	it("leave an archived session out, and take it in again once it is restored", async () => {
		await withSessions(async (world, { a, b, c }) => {
			assert.equal((await pending(world)).due.includes(c), false);
			const store = await world.t.host.get(ThingsStore, {}, context);
			await store.setArchived({ parent: world.pi, workspace: c, archived: false }, context);
			assert.deepEqual((await pending(world)).due, sorted(a, b, c));
		});
	});

	it("are none without a target, and all again with a new one", async () => {
		await withSessions(async (world, { a, b }, target) => {
			await report(world, a, { kind: "synced" }, target);
			await setTarget(world, null);
			assert.deepEqual(await pending(world), { due: [], waiting: 0, givenUp: [] });
			await setTarget(world, folderChoice(world));
			assert.notEqual((await targetOf(world))?.target, target);
			assert.deepEqual((await pending(world)).due, sorted(a, b));
		});
	});
});

describe("a session that fails", () => {
	it("waits 30 minutes, then twice as long each time, at most a day", async () => {
		await withSessions(async (world, { a, b }) => {
			mock.timers.enable({ apis: ["Date"], now: 1_000_000 });
			try {
				const dueAfter = async (ms: number) => {
					mock.timers.tick(ms);
					return (await pending(world)).due.includes(a);
				};
				await failed(world, a);
				assert.deepEqual(await pending(world), { due: [b], waiting: 1, givenUp: [] });
				assert.equal(await dueAfter(30 * MINUTE - 1), false);
				assert.equal(await dueAfter(1), true);
				await failed(world, a);
				assert.equal(await dueAfter(HOUR - 1), false);
				assert.equal(await dueAfter(1), true);
				// The 7th failure and on: a day (30 minutes doubled 6 times is 32 hours, past the cap).
				for (let n = 3; n <= 7; n++) await failed(world, a);
				assert.equal(await dueAfter(DAY - 1), false);
				assert.equal(await dueAfter(1), true);
			} finally {
				mock.timers.reset();
			}
		});
	});

	it("is given up after 7 days, its state stopped with why, until a sync catches it up", async () => {
		await withSessions(async (world, { a, b }, target) => {
			mock.timers.enable({ apis: ["Date"], now: 1_000_000 });
			try {
				await failed(world, a);
				mock.timers.tick(7 * DAY - 1);
				await failed(world, a);
				assert.deepEqual((await pending(world)).givenUp, []);
				assert.equal(await stateOf(world, a), undefined);
				mock.timers.tick(1);
				await failed(world, a);
				assert.deepEqual(await pending(world), { due: [b], waiting: 0, givenUp: [a] });
				assert.deepEqual(await stateOf(world, a), {
					kind: "stopped",
					reason: "catch_up_failed",
					error: "no worker",
				});
				// Opened: its worker uploads, and the sync replaces the state and catches it up.
				await report(world, a, { kind: "synced" }, target);
				assert.deepEqual(await pending(world), { due: [b], waiting: 0, givenUp: [] });
				assert.deepEqual(await stateOf(world, a), { kind: "synced" });
			} finally {
				mock.timers.reset();
			}
		});
	});
});

describe("a session forgotten", () => {
	it("loses its catch-up row: caught up or waiting, it is due again; a second forget writes nothing", async () => {
		await withSessions(async (world, { a, b }, target) => {
			await report(world, a, { kind: "synced" }, target);
			await failed(world, b);
			assert.deepEqual(await pending(world), { due: [], waiting: 1, givenUp: [] });
			const catchUp = await world.t.host.get(CatchUp, {}, context);
			await catchUp.forget({ session: a }, context);
			await catchUp.forget({ session: b }, context);
			const { store } = (await world.t.host.registry(ServerRuntime, context)).value;
			const before = store.lastSeq;
			await catchUp.forget({ session: a }, context);
			assert.equal(store.lastSeq, before);
			assert.deepEqual(await pending(world), { due: sorted(a, b), waiting: 0, givenUp: [] });
		});
	});
});

describe("a report", () => {
	it("of synced for the current target, again, commits nothing to the server's store", async () => {
		await withSessions(async (world, { a }, target) => {
			// Reviewers' reproduction (Astra, ERNDL-1269, 2026-12-03): every upload's synced rewrote the caught-up row,
			// one commit of the backed-up server store (and one more upload of it) per worker flush.
			const { store } = (await world.t.host.registry(ServerRuntime, context)).value;
			await report(world, a, { kind: "synced" }, target);
			const before = store.lastSeq;
			await report(world, a, { kind: "synced" }, target);
			assert.equal(store.lastSeq, before);
		});
	});

	it("of the previous target, late, ends no wait of this target's", async () => {
		await withSessions(async (world, { a }, previous) => {
			// Reviewers' reproduction (Astra, ERNDL-1269, 2026-12-03): an old target's synced released a hold of the new
			// target's catch-up, which then counted the session caught up.
			await setTarget(world, null);
			await setTarget(world, folderChoice(world));
			const target = (await targetOf(world))!.target;
			assert.notEqual(target, previous);
			const catchUp = await world.t.host.get(CatchUp, {}, context);
			const settled = catchUp.settle({ session: a }, context);
			await report(world, a, { kind: "synced" }, previous);
			await report(world, a, { kind: "retrying", error: "disk is offline" }, target);
			assert.equal(await settled, "retrying");
		});
	});
});

describe("a session removed", () => {
	/** Whether the server's store holds a caught-up row of `session`, as a backup of it would (its export). */
	async function kept({ t }: BackupWorld, session: SessionId): Promise<boolean> {
		const { store } = (await t.host.registry(ServerRuntime, context)).value;
		for await (const part of store.export(context)) {
			if (part.kind === "put" && part.table.endsWith("backup.caught-up") && part.row.session === session)
				return true;
		}
		return false;
	}

	it("gets no catch-up row back from a hold that fails or a report that arrives after its removal", async () => {
		await withSessions(async (world, { a, b }, target) => {
			// Reviewers' reproduction (Astra, ERNDL-1269, 2026-12-03): a hold that began before the removal failed after
			// the `workspaceGone` hook forgot the session, and its row came back for good (no list shows it: the index
			// no longer has the session).
			await failed(world, a);
			await failed(world, b);
			assert.equal(await kept(world, a), true);
			const things = await world.t.host.get(ThingsStore, {}, context);
			for (const session of [a, b]) await things.removeWorkspace({ workspace: session }, context);
			await eventually(
				async () => (await kept(world, a)) || (await kept(world, b)),
				(present) => !present,
			);
			await failed(world, a);
			await (await world.t.host.get(CatchUp, {}, context)).reported(
				{ session: b, status: { state: { kind: "synced" }, reportedAt: ids.epochMs(2) }, target },
				context,
			);
			assert.deepEqual([await kept(world, a), await kept(world, b)], [false, false]);
		});
	});
});

describe("the wait for a session's report", () => {
	it("ends on a settled state, not on uploading, and with its context", async () => {
		await withSessions(async (world, { a }, target) => {
			const settle = (ctx = context) =>
				world.t.root(async (root) => (await root.get(CatchUp, {})).settle({ session: a }, ctx), ctx);
			const first = settle();
			await report(world, a, { kind: "uploading" }, target);
			await report(world, a, { kind: "retrying", error: "down" }, target);
			assert.equal(await first, "retrying");
			const { context: cancelled, cancel } = withCancel(context);
			const second = settle(cancelled);
			cancel(new Error("stopped waiting"));
			await assert.rejects(second, /stopped waiting/);
		});
	});
});

describe("holding a session's worker", () => {
	/** A host whose roots get `SessionStart` as `start` answers it. */
	const hostThat = (start: (context: Context) => Promise<unknown>): WorkerHold["host"] => ({
		// A stand-in: `holdWorker` calls `root` and its context's `get` only.
		root: (async (fn: (ctx: unknown) => Promise<unknown>, ctx: Context) =>
			fn({ get: () => start(ctx) })) as unknown as WorkerHold["host"]["root"],
	});

	it("answers the settled state the worker reports, `stopped` with why", async () => {
		for (const [kind, held] of [
			["synced", { kind: "synced" }],
			["stopped", { kind: "stopped", error: "its backup stopped" }],
		] as const) {
			const answer = await holdWorker(
				{ host: hostThat(async () => ({})), settle: async () => kind },
				ids.session("s1"),
				60_000,
				context,
			);
			assert.deepEqual(answer, held);
		}
	});

	it("fails a worker that does not start, or does not settle within its bound", async () => {
		const refused = await holdWorker(
			{ host: hostThat(() => Promise.reject(new Error("no runner"))), settle: () => new Promise(() => {}) },
			ids.session("s1"),
			60_000,
			context,
		);
		assert.deepEqual(refused, { kind: "failed", error: "Error: no runner" });
		// The route keeps retrying a start it cannot make (p4's plugin tier, a runner gone): the bound ends the hold.
		const never = (ctx: Context) =>
			new Promise((_resolve, reject) =>
				ctx.abortSignal?.addEventListener("abort", () => reject(ctx.abortSignal?.reason)),
			);
		const late = await holdWorker(
			{ host: hostThat(never), settle: () => new Promise(() => {}) },
			ids.session("s1"),
			50,
			context,
		);
		assert.deepEqual(late, { kind: "failed", error: "no settled state in 0.05 s" });
	});

	it("passes a cancel of its context on", async () => {
		const { context: cancelled, cancel } = withCancel(context);
		const never = (ctx: Context) =>
			new Promise((_resolve, reject) =>
				ctx.abortSignal?.addEventListener("abort", () => reject(ctx.abortSignal?.reason)),
			);
		const held = holdWorker(
			{ host: hostThat(never), settle: () => new Promise(() => {}) },
			ids.session("s1"),
			60_000,
			cancelled,
		);
		cancel(new Error("the run ended"));
		await assert.rejects(held, /the run ended/);
	});
});

describe("a run", () => {
	it("holds each due session's worker once backup is on; one whose backup stopped is failed", async () => {
		await withSessions(async (world, { a, b }, target) => {
			await setEnabled(world, true);
			// The plugin tier starts no worker: the run holds both, each waiting for its first settled report. A's report
			// of `stopped` ends its wait: the run fails it, and it waits for its next try (sent again until the run's wait
			// is there to hear it).
			const after = await eventually(
				async () => {
					await report(world, a, { kind: "stopped", reason: "refused", error: "too large" }, target);
					return pending(world);
				},
				(now) => now.waiting === 1,
			);
			assert.deepEqual(after.due, [b]);
		});
	});
});

/** Version 1 writes through an object of the catch-up's own name, so the table is the same one. */
const OldCatchUp = local("backup.catch-up", { version: 1, params: {}, members: { put: method(obj({})) } });

/** Reads the catch-up's table back as the new code defines it. */
const NewCatchUp = local("backup.catch-up", {
	version: 1,
	params: {},
	members: { read: method(obj({}), unknown()) },
});

describe("an old store's catch-up rows", () => {
	it("read with `failingSince` as `firstFailedAt`", async () => {
		const row = {
			session: ids.session("s1"),
			target: "t1" as BackupTargetId,
			done: false,
			failures: 2,
			retryAt: ids.epochMs(1_700_000_060_000),
			givenUp: false,
		};
		const failingSince = ids.epochMs(1_700_000_000_000);
		await withStoreFile(async (path) => {
			const old = defineFacet((host) =>
				host.serve(OldCatchUp, (_params, self) => {
					const rows = self.table(CaughtUpV1);
					return {
						put: (_args, ctx) =>
							self.tx(async (tx) => {
								tx.put(rows, { ...row, failingSince });
								return null;
							}, ctx),
					};
				}),
			);
			await onStoreFile(
				path,
				old,
				async (host) => void (await (await host.get(OldCatchUp, {}, context)).put({}, context)),
			);
			const now = defineFacet((host) =>
				host.serve(NewCatchUp, (_params, self) => {
					const rows = self.table(CaughtUp);
					return {
						read: (_args, ctx) =>
							self.tx(async (tx) => (await tx.get(rows, { session: row.session })) ?? null, ctx),
					};
				}),
			);
			await onStoreFile(path, now, async (host) => {
				assert.deepEqual(await (await host.get(NewCatchUp, {}, context)).read({}, context), {
					...row,
					firstFailedAt: failingSince,
				});
			});
		});
	});
});
