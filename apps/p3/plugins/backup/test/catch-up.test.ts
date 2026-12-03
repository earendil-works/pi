// The backup's catch-up (`catch-up.ts`), plugin tier (a real worker uploading is in `e2e.test.ts`):
// - which sessions are pending: every one, archived ones too, until its worker reports `synced` for the current target
//   (through `SessionBackup`, the door); none without a target; a new target makes them pending again;
// - a session that fails waits 30 minutes, then twice as long each time, at most a day; failing for 7 days it is given
//   up and its backup state is `stopped` (`catch_up_failed`); a `synced` catches it up again;
// - the wait for a session's report ends on a settled state, not on `uploading`, and with its context;
// - a run: with backup on and a target, it holds each session's worker; one that does not start is failed.

import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";
import { BACKGROUND_CONTEXT as context, withCancel } from "@earendil-works/p3/v1";
import { SessionsStore } from "@earendil-works/p3/v1/server";
import { eventually } from "../../../test/until.ts";
import { CatchUp } from "../catch-up.ts";
import { type BackupStatus, Backups, SessionBackup } from "../contract.ts";
import { BackupStore } from "../store.ts";
import { setTarget, type TargetWorld, targetOf, withTargets } from "./with-targets.ts";

/** Runs `test` with sessions `a` and `b` (archived) and a folder target chosen; backup itself is off by default. */
async function withSessions(test: (world: TargetWorld, target: string) => Promise<void>): Promise<void> {
	await withTargets(async (world) => {
		await world.t.root(async (ctx) => {
			const sessions = await ctx.get(SessionsStore, {});
			for (const id of ["a", "b"]) await sessions.insert({ id, location: null, model: null }, ctx);
			await sessions.archive({ session: "b" }, ctx);
		}, context);
		await setTarget(world, { type: "folder", settings: { machine: world.machine, path: world.folder } });
		await test(world, (await targetOf(world))!.id);
	});
}

/** What the catch-up has pending, the due sessions sorted. */
async function pending({ t }: TargetWorld) {
	const found = await t.root(async (ctx) => (await ctx.get(CatchUp, {})).pending({}, ctx), context);
	return { ...found, due: [...found.due].sort() };
}

/** Session `session`'s worker reports `state`, for `target` when given, through the door. */
async function report({ t }: TargetWorld, session: string, state: BackupStatus["state"], target?: string) {
	await t.root(
		async (ctx) => (await ctx.get(SessionBackup, {})).report({ status: { state, at: 1 }, target }, ctx),
		context,
		{ principal: { kind: "worker", session } },
	);
}

/** Session `session` failed to catch up. */
async function failed({ t }: TargetWorld, session: string) {
	await t.root(async (ctx) => (await ctx.get(CatchUp, {})).failed({ session, error: "no worker" }, ctx), context);
}

/** Session `session`'s stored backup state. */
async function stateOf({ t }: TargetWorld, session: string) {
	return t.root(
		async (ctx) => (await (await ctx.get(BackupStore, {})).states.one.page({ session }, 1, ctx)).items[0]?.state,
		context,
	);
}

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

describe("the sessions pending", () => {
	it("are every session, archived ones too, until its worker reports synced for the current target", async () => {
		await withSessions(async (world, target) => {
			assert.deepEqual((await pending(world)).due, ["a", "b"]);
			// Not caught up: still uploading, synced for another target, or with none named.
			await report(world, "a", { kind: "uploading" }, target);
			await report(world, "a", { kind: "synced" }, "another");
			await report(world, "a", { kind: "synced" });
			assert.deepEqual((await pending(world)).due, ["a", "b"]);
			await report(world, "a", { kind: "synced" }, target);
			assert.deepEqual((await pending(world)).due, ["b"]);
			// A late report for another target (one chosen before) leaves it caught up.
			await report(world, "a", { kind: "synced" }, "another");
			assert.deepEqual((await pending(world)).due, ["b"]);
		});
	});

	it("are none without a target, and all again with a new one", async () => {
		await withSessions(async (world, target) => {
			await report(world, "a", { kind: "synced" }, target);
			await setTarget(world, null);
			assert.deepEqual(await pending(world), { due: [], waiting: 0, givenUp: [] });
			await setTarget(world, { type: "folder", settings: { machine: world.machine, path: world.folder } });
			assert.notEqual((await targetOf(world))?.id, target);
			assert.deepEqual((await pending(world)).due, ["a", "b"]);
		});
	});
});

describe("a session that fails", () => {
	it("waits 30 minutes, then twice as long each time, at most a day", async () => {
		await withSessions(async (world) => {
			mock.timers.enable({ apis: ["Date"], now: 1_000_000 });
			try {
				const dueAfter = async (ms: number) => {
					mock.timers.tick(ms);
					return (await pending(world)).due.includes("a");
				};
				await failed(world, "a");
				assert.deepEqual(await pending(world), { due: ["b"], waiting: 1, givenUp: [] });
				assert.equal(await dueAfter(30 * MINUTE - 1), false);
				assert.equal(await dueAfter(1), true);
				await failed(world, "a");
				assert.equal(await dueAfter(HOUR - 1), false);
				assert.equal(await dueAfter(1), true);
				// The 7th failure and on: a day (30 minutes doubled 6 times is 32 hours, past the cap).
				for (let n = 3; n <= 7; n++) await failed(world, "a");
				assert.equal(await dueAfter(DAY - 1), false);
				assert.equal(await dueAfter(1), true);
			} finally {
				mock.timers.reset();
			}
		});
	});

	it("is given up after 7 days, its state stopped with why, until a sync catches it up", async () => {
		await withSessions(async (world, target) => {
			mock.timers.enable({ apis: ["Date"], now: 1_000_000 });
			try {
				await failed(world, "a");
				mock.timers.tick(7 * DAY - 1);
				await failed(world, "a");
				assert.deepEqual((await pending(world)).givenUp, []);
				assert.equal(await stateOf(world, "a"), undefined);
				mock.timers.tick(1);
				await failed(world, "a");
				assert.deepEqual(await pending(world), { due: ["b"], waiting: 0, givenUp: ["a"] });
				assert.deepEqual(await stateOf(world, "a"), {
					kind: "stopped",
					reason: "catch_up_failed",
					error: "no worker",
				});
				// Opened: its worker uploads, and the sync replaces the state and catches it up.
				await report(world, "a", { kind: "synced" }, target);
				assert.deepEqual(await pending(world), { due: ["b"], waiting: 0, givenUp: [] });
				assert.deepEqual(await stateOf(world, "a"), { kind: "synced" });
			} finally {
				mock.timers.reset();
			}
		});
	});
});

describe("the wait for a session's report", () => {
	it("ends on a settled state, not on uploading, and with its context", async () => {
		await withSessions(async (world, target) => {
			const settle = (ctx = context) =>
				world.t.root(async (root) => (await root.get(CatchUp, {})).settle({ session: "a" }, ctx), ctx);
			const first = settle();
			await report(world, "a", { kind: "uploading" }, target);
			await report(world, "a", { kind: "retrying", error: "down" }, target);
			assert.equal(await first, "retrying");
			const { context: cancelled, cancel } = withCancel(context);
			const second = settle(cancelled);
			cancel(new Error("stopped waiting"));
			await assert.rejects(second, /stopped waiting/);
		});
	});
});

describe("a run", () => {
	it("holds each session's worker once backup is on; one that does not start is failed", async () => {
		await withSessions(async (world) => {
			await world.t.root(async (ctx) => (await ctx.get(Backups, {})).setEnabled(true, ctx), context, {
				principal: world.owner,
			});
			// No worker runs in the plugin tier: both fail, and wait for their next try.
			await eventually(
				() => pending(world),
				(now) => now.waiting === 2,
			);
		});
	});
});
