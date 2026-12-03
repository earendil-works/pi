// The server's own store backed up (`server-backup.ts`), plugin tier with a folder target: its outbox off until a
// session is backed up (the default, or a session's own choice), then on; its slots at the target as
// `server-<device id>`, its status in memory (the owner's `Backups.server`); its upload writes nothing to the store it
// uploads; and the index first: a session's slot begins only once the server store's pending commits went up.

import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p3/v1";
import { ServerRuntime, SessionsStore } from "@earendil-works/p3/v1/server";
import { eventually } from "../../../test/until.ts";
import { Backups, SessionBackup } from "../contract.ts";
import { BackupDevice } from "../device.ts";
import { setTarget, type TargetWorld, withTargets } from "./with-targets.ts";

/** The server's store. */
async function serverStore({ t }: TargetWorld) {
	return (await t.host.registry(ServerRuntime, context)).value.store;
}

/** Turns the default on, as the owner. */
async function backUpByDefault({ t, owner }: TargetWorld) {
	await t.root(async (ctx) => (await ctx.get(Backups, {})).setDefault(true, ctx), context, { principal: owner });
}

/** The server store's name at the target: `server-<device id>`. */
async function serverName({ t }: TargetWorld) {
	return `server-${await t.root(async (ctx) => (await ctx.get(BackupDevice, {})).device.value, context)}`;
}

/** The server store's status, as the owner sees it. */
async function statusOf({ t, owner }: TargetWorld) {
	return t.root(async (ctx) => (await ctx.get(Backups, {})).server.value, context, { principal: owner });
}

/** The commit the server store's bookmark for target `target` says went up, `0` before any. */
async function syncedHead({ dataDir }: TargetWorld, target: string, name: string) {
	try {
		return JSON.parse(await readFile(join(dataDir, "backup", target, `${name}.json`), "utf8")).syncedHead as number;
	} catch {
		return 0;
	}
}

describe("the server store's backup", () => {
	it("turns its outbox on once a session is backed up, by the default or by its own choice", async () => {
		for (const by of ["default", "own choice"] as const) {
			await withTargets(async (world) => {
				const store = await serverStore(world);
				assert.equal(store.outbox, undefined);
				if (by === "default") await backUpByDefault(world);
				else {
					await world.t.root(async (ctx) => {
						await (await ctx.get(SessionsStore, {})).insert({ id: "a", location: null, model: null }, ctx);
					}, context);
					await world.t.root(
						async (ctx) => (await ctx.get(Backups, {})).setSession({ session: "a", enabled: true }, ctx),
						context,
						{ principal: world.owner },
					);
				}
				await eventually(
					() => store.outbox !== undefined,
					(on) => on,
				);
			});
		}
	});

	it("uploads it to the target as server-<device id>, its status synced, without a commit of its own", async () => {
		await withTargets(async (world) => {
			await setTarget(world, { type: "folder", settings: { machine: world.machine, path: world.folder } });
			await backUpByDefault(world);
			const name = await serverName(world);
			const slots = await eventually(
				() => readdir(join(world.folder, name, "slots")).catch(() => [] as string[]),
				(names) => names.some((slot) => slot.endsWith(".json")),
			);
			assert.ok(slots.length > 0);
			await eventually(
				() => statusOf(world),
				(status) => status?.state.kind === "synced",
			);
			// The upload committed nothing to the store it uploads: else every upload would make another.
			const store = await serverStore(world);
			const target = (await world.t.root(async (ctx) => (await ctx.get(Backups, {})).target.value, context, {
				principal: world.owner,
			}))!.id;
			assert.equal(await syncedHead(world, target, name), store.lastSeq);
		});
	});

	it("goes first: a session's slot begins once the server store's pending commits went up", async () => {
		await withTargets(async (world) => {
			await setTarget(world, { type: "folder", settings: { machine: world.machine, path: world.folder } });
			await backUpByDefault(world);
			const name = await serverName(world);
			await eventually(
				() => statusOf(world),
				(status) => status?.state.kind === "synced",
			);
			const store = await serverStore(world);
			const target = (await world.t.root(async (ctx) => (await ctx.get(Backups, {})).target.value, context, {
				principal: world.owner,
			}))!.id;
			// A commit of the index (a session's own choice), then at once a session's slot: the index's next upload
			// would come seconds later on its own.
			await world.t.root(async (ctx) => {
				await (await ctx.get(SessionsStore, {})).insert({ id: "s1", location: null, model: null }, ctx);
			}, context);
			const pending = store.lastSeq;
			assert.ok((await syncedHead(world, target, name)) < pending);
			await world.t.root(
				async (ctx) => (await ctx.get(SessionBackup, {})).begin({ after: 0, to: 1 }, ctx),
				context,
				{ principal: { kind: "worker", session: "s1" } },
			);
			assert.ok((await syncedHead(world, target, name)) >= pending);
		});
	});
});
