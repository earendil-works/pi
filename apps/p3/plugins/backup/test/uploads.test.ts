// The server's uploads for sessions' workers (`uploads.ts`), through `SessionBackup` as a worker calls it, into a folder
// target on this device: a slot's body streams into the folder; a slot already taken or not at the history's end is
// answered without a body; an aborted upload writes nothing; an upload begins only with a target chosen and reachable,
// refused with why otherwise; a session reaches only its own uploads, and a new `begin` drops one it abandoned.

import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { readdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, isChordError } from "@earendil-works/p3/v1";
import { ThingsStore } from "@earendil-works/p3/v1/server";
import { INVALID_TARGET, NO_TARGET, SESSION_GONE, SessionBackup, UNREACHABLE } from "../contract.ts";
import { madeSession, setTarget, type TargetWorld, withTargets } from "./with-targets.ts";

/** Chooses the world's own folder as the target. */
const folderChosen = (world: TargetWorld) =>
	setTarget(world, { type: "folder", settings: { machine: world.machine, path: world.folder } });

/** The name of slot `after`'s files. */
const slot = (after: number) => String(after).padStart(16, "0");

describe("a worker's upload", () => {
	it("streams a slot's body into the folder; a taken slot or one past the end is answered without a body", async () => {
		await withTargets(async (world) => {
			const s1 = await madeSession(world, "one");
			await folderChosen(world);
			await world.t.root(
				async (ctx) => {
					const backup = await ctx.get(SessionBackup, {});
					const begun = await backup.begin({ after: 0, to: 3 }, ctx);
					assert.ok(begun.kind === "upload");
					await backup.append({ upload: begun.upload, bytes: new Uint8Array([1, 2]) }, ctx);
					await backup.append({ upload: begun.upload, bytes: new Uint8Array([3]) }, ctx);
					assert.deepEqual(await backup.finish({ upload: begun.upload }, ctx), { type: "created" });
					const written = await readFile(join(world.folder, s1, "batches", `${slot(0)}.batch`));
					assert.deepEqual([...written], [1, 2, 3]);
					const again = await backup.begin({ after: 0, to: 3 }, ctx);
					assert.ok(again.kind === "result" && again.result.type === "exists" && again.result.to === 3);
					assert.deepEqual(await backup.begin({ after: 7, to: 9 }, ctx), {
						kind: "result",
						result: { type: "not_head", head: 3 },
					});
					// A whole copy (a store whose outbox does not reach back) is marked so in its slot.
					const archive = await backup.begin({ after: 3, to: 5, archive: true }, ctx);
					assert.ok(archive.kind === "upload");
					await backup.append({ upload: archive.upload, bytes: new Uint8Array([4]) }, ctx);
					await backup.finish({ upload: archive.upload }, ctx);
					const stored = JSON.parse(await readFile(join(world.folder, s1, "slots", `${slot(3)}.json`), "utf8"));
					assert.equal(stored.archive, true);
				},
				context,
				{ principal: { kind: "worker", session: s1 } },
			);
		});
	});

	it("writes nothing when aborted, and begins again after", async () => {
		await withTargets(async (world) => {
			const s1 = await madeSession(world, "one");
			await folderChosen(world);
			await world.t.root(
				async (ctx) => {
					const backup = await ctx.get(SessionBackup, {});
					const begun = await backup.begin({ after: 0, to: 3 }, ctx);
					assert.ok(begun.kind === "upload");
					await backup.append({ upload: begun.upload, bytes: new Uint8Array([1]) }, ctx);
					await backup.abort({ upload: begun.upload }, ctx);
					// The target's read fails and removes its temporary file: no slot, no body.
					await waitUntil(async () => (await readdir(join(world.folder, s1, "batches"))).length === 0);
					assert.equal(existsSync(join(world.folder, s1, "slots", `${slot(0)}.json`)), false);
					const next = await backup.begin({ after: 0, to: 3 }, ctx);
					assert.equal(next.kind, "upload");
				},
				context,
				{ principal: { kind: "worker", session: s1 } },
			);
		});
	});

	it("begins only with a target chosen and reachable, refused with why otherwise", async () => {
		await withTargets(async (world) => {
			const s1 = await madeSession(world, "one");
			const begin = () =>
				world.t.root(async (ctx) => (await ctx.get(SessionBackup, {})).begin({ after: 0, to: 3 }, ctx), context, {
					principal: { kind: "worker", session: s1 },
				});
			const refusedWith = (code: string, key: string) => (error: unknown) => {
				const { code: got, details } = error as { code?: string; details?: { message?: { key?: string } } };
				return got === code && details?.message?.key === key;
			};
			await assert.rejects(begin(), refusedWith(NO_TARGET, "noTarget"));
			await folderChosen(world);
			// The folder gone (a drive unplugged): unreachable, retried by the worker.
			await rm(world.folder, { recursive: true });
			await assert.rejects(begin(), refusedWith(UNREACHABLE, "folderMissing"));
			// A file where the folder was: unusable until the owner changes the target.
			await writeFile(world.folder, "");
			await assert.rejects(begin(), refusedWith(INVALID_TARGET, "notAFolder"));
		});
	});

	it("uploads a copy under its own name, with metadata the server fills in; a malformed copy id is refused", async () => {
		await withTargets(async (world) => {
			const s1 = await madeSession(world, "one");
			await folderChosen(world);
			await world.t.root(
				async (ctx) => {
					const backup = await ctx.get(SessionBackup, {});
					const begun = await backup.begin({ after: 0, to: 3, copy: "7f3a2c1e" }, ctx);
					assert.ok(begun.kind === "upload");
					await backup.append({ upload: begun.upload, bytes: new Uint8Array([1]) }, ctx);
					assert.deepEqual(await backup.finish({ upload: begun.upload }, ctx), { type: "created" });
					assert.ok(existsSync(join(world.folder, `${s1}.7f3a2c1e`, "slots", `${slot(0)}.json`)));
					assert.equal(existsSync(join(world.folder, s1)), false);
					await backup.describe({ copy: "7f3a2c1e", at: "2026-12-01T16:40:00.000Z" }, ctx);
					const meta = JSON.parse(await readFile(join(world.folder, `${s1}.7f3a2c1e`, "meta.json"), "utf8"));
					assert.deepEqual(meta, {
						copyOf: s1,
						reason: "diverged",
						from: backup.device.value,
						at: "2026-12-01T16:40:00.000Z",
					});
					// Only a copy id: never a name that leaves the session's own (`../other`).
					await assert.rejects(backup.begin({ after: 0, to: 3, copy: "../other" }, ctx), (error) =>
						isChordError(error, "invalid"),
					);
				},
				context,
				{ principal: { kind: "worker", session: s1 } },
			);
		});
	});

	it("is refused for a deleted session: its worker, running a moment longer, would bring its backup back", async () => {
		await withTargets(async (world) => {
			const s1 = await madeSession(world, "one");
			await folderChosen(world);
			await world.t.root(
				async (ctx) => (await ctx.get(ThingsStore, {})).removeWorkspace({ workspace: s1 }, ctx),
				context,
			);
			await assert.rejects(
				world.t.root(async (ctx) => (await ctx.get(SessionBackup, {})).begin({ after: 0, to: 3 }, ctx), context, {
					principal: { kind: "worker", session: s1 },
				}),
				(error) => (error as { code?: string }).code === SESSION_GONE,
			);
		});
	});

	it("reaches its own session's uploads only, and a new begin drops the one it abandoned", async () => {
		await withTargets(async (world) => {
			const s1 = await madeSession(world, "one");
			await folderChosen(world);
			const begin = (session: string) =>
				world.t.root(async (ctx) => (await ctx.get(SessionBackup, {})).begin({ after: 0, to: 3 }, ctx), context, {
					principal: { kind: "worker", session },
				});
			const append = (session: string, upload: string) =>
				world.t.root(
					async (ctx) => (await ctx.get(SessionBackup, {})).append({ upload, bytes: new Uint8Array([1]) }, ctx),
					context,
					{ principal: { kind: "worker", session } },
				);
			const first = await begin(s1);
			assert.ok(first.kind === "upload");
			await assert.rejects(append("s2", first.upload), (error) => isChordError(error, "invalid"));
			const second = await begin(s1);
			assert.ok(second.kind === "upload");
			await assert.rejects(append(s1, first.upload), (error) => isChordError(error, "invalid"));
			await append(s1, second.upload);
		});
	});
});

/** Waits until `check` holds (a target's read fails in a task after the abort). */
async function waitUntil(check: () => Promise<boolean>): Promise<void> {
	for (let tries = 0; tries < 50 && !(await check()); tries++) await new Promise((resolve) => setTimeout(resolve, 10));
	assert.ok(await check());
}
