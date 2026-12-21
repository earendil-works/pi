// The backup plugin's doors on the server (`server.ts`), plugin tier (restart and reload are in `e2e.test.ts`): the
// backup thing is the one of its kind in Pi, its state and methods the owner's only (the owner gets Manage, nobody
// else by default); the owner turns the Pi's backup on and a session's worker sees it; `BackupsList` is Manage's, as
// the overview is (the owner's, and whom the owner gives it); `SessionBackup` a session's worker's, which sees the
// target's id and this Pi's device (a session removed: `deletions.test.ts`).

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, isChordError, type PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import { ids, refused, thingsStore } from "@earendil-works/pi-roam/v1/testing";
import { BY } from "../../../test/things/kind-server.ts";
import { BackupKind } from "../contract.ts";
import { SessionBackup } from "../own.ts";
import {
	asOwner,
	type BackupWorld,
	folderChoice,
	listed,
	oneOf,
	setTarget,
	targetOf,
	withBackup,
} from "./backup-world.ts";

/** A session's worker. */
const WORKER: PiRoamPrincipal = { kind: "worker", session: ids.session("s1") };

/** Whether `SessionBackup.enabled` shows backup on, for session `s1`'s worker. */
function workerSees({ t }: BackupWorld): Promise<boolean> {
	return t.root(async (ctx) => (await ctx.get(SessionBackup, {})).enabled.value, context, { principal: WORKER });
}

describe("the backup thing", () => {
	it("is the one of its kind in Pi, its members the owner's: off, no target, server status or counts", async () => {
		await withBackup(async (world) => {
			const seen = await asOwner(world, async (backup, ctx) => {
				// `server` is followed only while watched: read as the status line does.
				const server = await backup.server.watch(ctx);
				try {
					return {
						name: backup.name.value,
						granted: backup.granted.has("manage"),
						enabled: backup.enabled.value,
						target: backup.target.value,
						server: server.value,
						counts: backup.counts.value,
					};
				} finally {
					await server.stop();
				}
			});
			assert.deepEqual(seen, {
				name: "Backup",
				granted: true,
				enabled: false,
				target: null,
				server: null,
				counts: { synced: 0, retrying: 0, paused: 0, stopped: 0 },
			});
		});
	});

	it("turns the Pi's backup on for the owner, and a session's worker sees it", async () => {
		await withBackup(async (world) => {
			assert.equal(await workerSees(world), false);
			await asOwner(world, async (backup, ctx) => {
				await backup.setEnabled(true, ctx);
				assert.equal(backup.enabled.value, true);
			});
			assert.equal(await workerSees(world), true);
		});
	});

	it("is fixed in Pi: nobody removes it (its Settings offer no Delete), so the backup stays where it is", async () => {
		await withBackup(async (world) => {
			const thing = await oneOf(world.t, BackupKind.name);
			const store = await thingsStore(world.t.host, context);
			await refused(store.remove({ workspace: world.pi, thing }, context), "invalid", "fixedStays");
			assert.equal(await oneOf(world.t, BackupKind.name), thing);
		});
	});
});

describe("who may use what", () => {
	it("gives the backup thing's members and BackupsList to Manage only: the owner's and whom it is given", async () => {
		await withBackup(async (world) => {
			// A target chosen: the lists are the chosen target's.
			await setTarget(world, folderChoice(world));
			const store = await thingsStore(world.t.host, context);
			const id = await store.createPerson({ name: "Leo", madeBy: BY }, context);
			await store.setRole(
				{ workspace: world.pi, party: { kind: "person", person: id }, role: "editor", source: BY, by: BY },
				context,
			);
			const leo: PiRoamPrincipal = { kind: "person", person: id, name: "Leo" };
			for (const principal of [leo, WORKER]) {
				await assert.rejects(asOwner(world, async () => null, principal));
				await assert.rejects(listed(world, "synced", principal), (error) => isChordError(error, "forbidden"));
			}
			assert.deepEqual(await listed(world, "synced"), []);
			// Reviewers' finding (Opus, ERNDL-1269, 2026-12-03): a person given Manage saw the overview but the lists
			// refused them. One tick decides both: Manage, an Admin's of the backup.
			const thing = await oneOf(world.t, BackupKind.name);
			await store.setRole(
				{ workspace: world.pi, thing, party: { kind: "person", person: id }, role: "admin", source: BY, by: BY },
				context,
			);
			assert.deepEqual(await asOwner(world, async (backup) => backup.enabled.value, leo), false);
			assert.deepEqual(await listed(world, "synced", leo), []);
		});
	});

	it("shows a session's worker the target's id, and this Pi server's device", async () => {
		await withBackup(async (world) => {
			const seen = () =>
				world.t.root(
					async (ctx) => {
						const backup = await ctx.get(SessionBackup, {});
						return { target: backup.target.value, device: backup.device.value };
					},
					context,
					{ principal: WORKER },
				);
			assert.equal((await seen()).target, null);
			await setTarget(world, folderChoice(world));
			const { target, device } = await seen();
			assert.equal(target, (await targetOf(world))?.target);
			assert.deepEqual(JSON.parse(await readFile(join(world.dataDir, "backup-device.json"), "utf8")), { device });
		});
	});

	it("gives SessionBackup to a session's worker only", async () => {
		await withBackup(async (world) => {
			await assert.rejects(
				world.t.root(async (ctx) => ctx.get(SessionBackup, {}, { readyTimeout: 500 }), context, {
					principal: world.owner,
				}),
				(error) => isChordError(error, "forbidden"),
			);
		});
	});
});
