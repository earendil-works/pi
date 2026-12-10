// A deleted session's backup goes too (`deletions.ts`), plugin tier with a folder target: a session removed through the
// things layer (`removeWorkspace`) has its backup deleted at the target by the backup kind's `workspaceGone`, then its
// rows (its state, its count, its catch-up), also one deleted before its first report (its upload's begin recorded
// it); a session still there keeps everything; a workspace backup holds nothing
// for changes nothing, the target not even opened; a target that does not open rejects and keeps the rows (the things
// layer tries again); with no target chosen the rows just go.

import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type SessionId, type WorkspaceId } from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import { ThingsStore } from "../../../src/things/contract.server.ts";
import { eventually } from "../../../test/until.ts";
import { SessionBackup } from "../contract.ts";
import { Deletions } from "../deletions.ts";
import { BackupStore } from "../store.ts";
import {
	asOwner,
	type BackupWorld,
	folderChoice,
	newSession,
	setEnabled,
	setTarget,
	targetOf,
	withBackup,
} from "./backup-world.ts";

/**
 * Runs `test` with backup on, a folder target, and two sessions made in Pi, each backed up (synced, a folder there).
 */
async function withBackedUp(
	test: (world: BackupWorld, sessions: [SessionId, SessionId]) => Promise<void>,
): Promise<void> {
	await withBackup(async (world) => {
		await setEnabled(world, true);
		await setTarget(world, folderChoice(world));
		const target = (await targetOf(world))!.target;
		const made: SessionId[] = [];
		for (const name of ["one", "two"]) {
			const session = await newSession(world, name);
			await world.t.root(
				async (ctx) =>
					(await ctx.get(SessionBackup, {})).report(
						{ status: { state: { kind: "synced" }, reportedAt: ids.epochMs(1) }, target },
						ctx,
					),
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
async function has({ t }: BackupWorld, session: SessionId): Promise<boolean> {
	return (await t.host.get(BackupStore, {}, context)).has({ session }, context);
}

/** How many sessions the owner's overview counts as synced. */
function synced(world: BackupWorld): Promise<number> {
	return asOwner(world, async (backup) => backup.counts.value.synced);
}

/** Deletes workspace `workspace`'s backup as the kind's `workspaceGone` does, called directly. */
async function deleted({ t }: BackupWorld, workspace: WorkspaceId): Promise<void> {
	await (await t.host.get(Deletions, {}, context)).deleted({ workspace }, context);
}

describe("a deleted session's backup", () => {
	it("goes from the target when the session is removed, then its rows; another session keeps everything", async () => {
		await withBackedUp(async (world, [one, two]) => {
			assert.equal(await synced(world), 2);
			await (await world.t.host.get(ThingsStore, {}, context)).removeWorkspace({ workspace: one }, context);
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
		});
	});

	it("goes too for a session deleted before its first report: its upload's begin recorded it", async () => {
		await withBackup(async (world) => {
			await setEnabled(world, true);
			await setTarget(world, folderChoice(world));
			const session = await newSession(world, "fresh");
			// Its first upload begins (its slot lands), and the session is deleted before it reports anything.
			await world.t.root(
				async (ctx) => (await ctx.get(SessionBackup, {})).begin({ after: 0, to: 1 }, ctx),
				context,
				{
					principal: { kind: "worker", session },
				},
			);
			await mkdir(join(world.folder, session, "slots"), { recursive: true });
			await (await world.t.host.get(ThingsStore, {}, context)).removeWorkspace({ workspace: session }, context);
			await eventually(
				() => existsSync(join(world.folder, session)),
				(there) => !there,
			);
			assert.equal(await has(world, session), false);
		});
	});

	it("is not there for a workspace backup holds nothing for: nothing changes, no target opened", async () => {
		await withBackedUp(async (world, [one]) => {
			// Unplugged: a target opened for it would reject, and every removed project would be tried again forever.
			const away = `${world.folder}-away`;
			await rename(world.folder, away);
			await deleted(world, ids.workspace("no-such-session"));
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
			await assert.rejects(deleted(world, one));
			assert.equal(await has(world, one), true);
			await rename(away, world.folder);
			await deleted(world, one);
			assert.equal(existsSync(join(world.folder, one)), false);
			assert.equal(await has(world, one), false);
		});
	});

	it("forgets the rows with no target chosen: no backup to reach", async () => {
		await withBackedUp(async (world, [one]) => {
			await setTarget(world, null);
			await deleted(world, one);
			assert.equal(await has(world, one), false);
			assert.equal(existsSync(join(world.folder, one)), true);
		});
	});
});
