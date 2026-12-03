// A deleted session's backup goes too (`deletions.ts`), plugin tier with a folder target: a session removed through the
// things layer (`removeWorkspace`) has its backup deleted at the target by backup's `workspaceGone` hook, then its rows
// (its state, its count, its catch-up), also one deleted before its first report (its upload's begin recorded it); a
// session still there keeps everything; a workspace backup holds nothing for changes nothing; a target that does not
// open rejects and keeps the rows (the things layer tries again); with no target chosen the rows just go.

import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p3/v1";
import { SessionsStore, ThingsStore } from "@earendil-works/p3/v1/server";
import { eventually } from "../../../test/until.ts";
import { CatchUp } from "../catch-up.ts";
import { Backups, SessionBackup } from "../contract.ts";
import { deleteBackupOf } from "../deletions.ts";
import { BackupStore } from "../store.ts";
import { BackupTargets } from "../targets.ts";
import { madeSession, setTarget, type TargetWorld, targetOf, withTargets } from "./with-targets.ts";

/** Runs `test` with backup on, a folder target, and two sessions made in Pi, each backed up (synced, a folder there). */
async function withBackedUp(test: (world: TargetWorld, sessions: [string, string]) => Promise<void>): Promise<void> {
	await withTargets(async (world) => {
		await world.t.root(async (ctx) => (await ctx.get(Backups, {})).setEnabled(true, ctx), context, {
			principal: world.owner,
		});
		await setTarget(world, { type: "folder", settings: { machine: world.machine, path: world.folder } });
		const target = (await targetOf(world))!.id;
		const made: string[] = [];
		for (const name of ["one", "two"]) {
			const session = await madeSession(world, name);
			await world.t.root(
				async (ctx) =>
					(await ctx.get(SessionBackup, {})).report({ status: { state: { kind: "synced" }, at: 1 }, target }, ctx),
				context,
				{ principal: { kind: "worker", session } },
			);
			await mkdir(join(world.folder, session, "slots"), { recursive: true });
			await writeFile(join(world.folder, session, "head.json"), "{}");
			made.push(session);
		}
		await test(world, [made[0]!, made[1]!]);
	});
}

/** Whether backup has a row for session `session`. */
function has({ t }: TargetWorld, session: string) {
	return t.root(async (ctx) => (await ctx.get(BackupStore, {})).has({ session }, ctx), context);
}

/** How many sessions the owner's overview counts as synced. */
function synced({ t, owner }: TargetWorld) {
	return t.root(async (ctx) => (await ctx.get(Backups, {})).counts.value.synced, context, { principal: owner });
}

/** Deletes session `session`'s backup as the hook does, called directly. */
function deleteBackup({ t }: TargetWorld, session: string) {
	return t.root(async (ctx) => {
		const targets = (await t.host.registry(BackupTargets, context)).value;
		const store = await ctx.get(BackupStore, {});
		await deleteBackupOf(session, { store, catchUp: await ctx.get(CatchUp, {}), targets }, ctx);
	}, context);
}

describe("a deleted session's backup", () => {
	it("goes from the target when the session is removed, then its rows; another session keeps everything", async () => {
		await withBackedUp(async (world, [one, two]) => {
			assert.equal(await synced(world), 2);
			await world.t.root(
				async (ctx) => (await ctx.get(ThingsStore, {})).removeWorkspace({ workspace: one }, ctx),
				context,
			);
			await eventually(
				() => existsSync(join(world.folder, one)),
				(there) => !there,
			);
			await eventually(
				() => has(world, one),
				(row) => !row,
			);
			assert.equal(existsSync(join(world.folder, two)), true);
			assert.equal(await has(world, two), true);
			assert.equal(await synced(world), 1);
			// Its catch-up row went too: a session with its id is caught up anew.
			await world.t.root(async (ctx) => {
				await (await ctx.get(SessionsStore, {})).insert({ id: one, location: null, model: null }, ctx);
			}, context);
			const pending = await world.t.root(async (ctx) => (await ctx.get(CatchUp, {})).pending({}, ctx), context);
			assert.ok(pending.due.includes(one));
		});
	});

	it("goes too for a session deleted before its first report: its upload's begin recorded it", async () => {
		await withTargets(async (world) => {
			await world.t.root(async (ctx) => (await ctx.get(Backups, {})).setEnabled(true, ctx), context, {
				principal: world.owner,
			});
			await setTarget(world, { type: "folder", settings: { machine: world.machine, path: world.folder } });
			const session = await madeSession(world, "fresh");
			// Its first upload begins (its slot lands), and the session is deleted before it reports anything.
			await world.t.root(
				async (ctx) => (await ctx.get(SessionBackup, {})).begin({ after: 0, to: 1 }, ctx),
				context,
				{
					principal: { kind: "worker", session },
				},
			);
			await mkdir(join(world.folder, session, "slots"), { recursive: true });
			await world.t.root(
				async (ctx) => (await ctx.get(ThingsStore, {})).removeWorkspace({ workspace: session }, ctx),
				context,
			);
			await eventually(
				() => existsSync(join(world.folder, session)),
				(there) => !there,
			);
			assert.equal(await has(world, session), false);
		});
	});

	it("is not there for a workspace backup holds nothing for: nothing changes, the target not even opened", async () => {
		await withBackedUp(async (world, [one]) => {
			// Unplugged: a target opened for it would reject, and every removed project would be tried again forever.
			const away = `${world.folder}-away`;
			await rename(world.folder, away);
			await deleteBackup(world, "no-such-session");
			await rename(away, world.folder);
			assert.equal(existsSync(join(world.folder, one)), true);
			assert.equal(await synced(world), 2);
		});
	});

	it("stays while the target does not open, the rows kept, and goes once it does", async () => {
		await withBackedUp(async (world, [one]) => {
			// The folder unplugged: unreachable, and the things layer would try again.
			const away = `${world.folder}-away`;
			await rename(world.folder, away);
			await assert.rejects(deleteBackup(world, one));
			assert.equal(await has(world, one), true);
			await rename(away, world.folder);
			await deleteBackup(world, one);
			assert.equal(existsSync(join(world.folder, one)), false);
			assert.equal(await has(world, one), false);
		});
	});

	it("forgets the rows with no target chosen: no backup to reach", async () => {
		await withBackedUp(async (world, [one]) => {
			await setTarget(world, null);
			await deleteBackup(world, one);
			assert.equal(await has(world, one), false);
			assert.equal(existsSync(join(world.folder, one)), true);
		});
	});
});
