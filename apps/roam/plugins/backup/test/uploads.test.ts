// The server's uploads for sessions' workers (`uploads.ts`), through `SessionBackup` as a worker calls it, into a
// folder target on this device: a slot's body streams into the folder; a slot already taken or not at the history's end
// is answered without a body; an aborted upload writes nothing; an upload begins only with backup on and a target
// chosen and reachable, refused with why otherwise, and one streaming stops once a lock turns backup off (no slot
// published); a session reaches only its own uploads, and a new `begin` drops one it abandoned; two begins at once leave
// one upload live.

import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { readdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, isChordError, type SessionId } from "@earendil-works/pi-roam/v1";
import { FileSystemSyncRemote, NodeExecutionEnv } from "@earendil-works/pi-roam/v1/server";
import { ids, thingsStore } from "@earendil-works/pi-roam/v1/testing";
import { eventually } from "../../../test/until.ts";
import {
	BACKUP_PAUSED,
	type CopyId,
	INVALID_TARGET,
	NO_TARGET,
	SESSION_GONE,
	SessionBackup,
	UNREACHABLE,
	type UploadId,
} from "../own.ts";

/** A copy's id: the backup's own brand, made here for the test. */
const COPY = "7f3a2c1e" as CopyId;

import { lockedOn } from "../../../test/things/kind-server.ts";
import { BackupKind } from "../contract.ts";
import { BackupStore } from "../store.ts";
import { type BackupWorld, newSession, setEnabled, setTarget, withBackup } from "./backup-world.ts";

/** Chooses the world's own folder as the target, and turns the Pi's backup on (an upload begins only then). */
const folderChosen = async (world: BackupWorld) => {
	await setEnabled(world, true);
	await setTarget(world, { type: "folder", settings: { machine: world.machine, path: world.folder } });
};

/** The name of slot `after`'s files. */
const slot = (after: number) => String(after).padStart(16, "0");

describe("a worker's upload", () => {
	it("streams a slot's body into the folder; a taken slot or one past the end answered without a body", async () => {
		await withBackup(async (world) => {
			const s1 = await newSession(world, "one");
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
		await withBackup(async (world) => {
			const s1 = await newSession(world, "one");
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

	it("stops while it streams once a lock from pi.json turns backup off: refused, no slot published", async () => {
		await withBackup(async (world) => {
			const s1 = await newSession(world, "locked off");
			await folderChosen(world);
			await world.t.root(
				async (ctx) => {
					const backup = await ctx.get(SessionBackup, {});
					const begun = await backup.begin({ after: 0, to: 2 }, ctx);
					assert.ok(begun.kind === "upload");
					await backup.append({ upload: begun.upload, bytes: Uint8Array.of(1) }, ctx);
					const kinds = { [BackupKind.name]: { value: { enabled: false }, lock: true } };
					await writeFile(join(world.dataDir, "pi.json"), JSON.stringify({ kinds }), { mode: 0o600 });
					await lockedOn(world.t.host, BackupKind.name, "backup locked off");
					const refused = await backup
						.append({ upload: begun.upload, bytes: Uint8Array.of(2) }, ctx)
						.then(() => backup.finish({ upload: begun.upload }, ctx))
						.then(
							() => undefined,
							(error: unknown) => error,
						);
					assert.ok(refused !== undefined, "the stream stopped");
					assert.equal(existsSync(join(world.folder, s1, "slots", `${slot(0)}.json`)), false);
				},
				context,
				{ principal: { kind: "worker", session: s1 } },
			);
		});
	});

	it("begins only with a target chosen and reachable, refused with why otherwise", async () => {
		await withBackup(async (world) => {
			const s1 = await newSession(world, "one");
			const begin = () =>
				world.t.root(async (ctx) => (await ctx.get(SessionBackup, {})).begin({ after: 0, to: 3 }, ctx), context, {
					principal: { kind: "worker", session: s1 },
				});
			const refusedWith = (code: string, key: string) => (error: unknown) => {
				const { code: got, details } = error as { code?: string; details?: { message?: { key?: string } } };
				return got === code && details?.message?.key === key;
			};
			// Backup off: nothing begins, whatever the target.
			await assert.rejects(begin(), refusedWith(BACKUP_PAUSED, "pausedOff"));
			await setEnabled(world, true);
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

	it("uploads a copy under its own name, with metadata the server fills in; a malformed copy id refused", async () => {
		await withBackup(async (world) => {
			const s1 = await newSession(world, "one");
			await folderChosen(world);
			await world.t.root(
				async (ctx) => {
					const backup = await ctx.get(SessionBackup, {});
					const begun = await backup.begin({ after: 0, to: 3, copy: COPY }, ctx);
					assert.ok(begun.kind === "upload");
					await backup.append({ upload: begun.upload, bytes: new Uint8Array([1]) }, ctx);
					assert.deepEqual(await backup.finish({ upload: begun.upload }, ctx), { type: "created" });
					assert.ok(existsSync(join(world.folder, `${s1}.7f3a2c1e`, "slots", `${slot(0)}.json`)));
					assert.equal(existsSync(join(world.folder, s1)), false);
					await backup.describe({ copy: COPY, at: "2026-12-01T16:40:00.000Z" }, ctx);
					const meta = JSON.parse(await readFile(join(world.folder, `${s1}.7f3a2c1e`, "meta.json"), "utf8"));
					assert.deepEqual(meta, {
						copyOf: s1,
						reason: "diverged",
						from: backup.device.value,
						at: "2026-12-01T16:40:00.000Z",
					});
					// Only a copy id: never a name that leaves the session's own (`../other`).
					await assert.rejects(backup.begin({ after: 0, to: 3, copy: "../other" as CopyId }, ctx), (error) =>
						isChordError(error, "invalid"),
					);
				},
				context,
				{ principal: { kind: "worker", session: s1 } },
			);
		});
	});

	it("reaches its own session's uploads only, and a new begin drops the one it abandoned", async () => {
		await withBackup(async (world) => {
			const s1 = await newSession(world, "one");
			await folderChosen(world);
			const begin = (session: SessionId) =>
				world.t.root(async (ctx) => (await ctx.get(SessionBackup, {})).begin({ after: 0, to: 3 }, ctx), context, {
					principal: { kind: "worker", session },
				});
			const append = (session: SessionId, upload: UploadId) =>
				world.t.root(
					async (ctx) => (await ctx.get(SessionBackup, {})).append({ upload, bytes: new Uint8Array([1]) }, ctx),
					context,
					{ principal: { kind: "worker", session } },
				);
			const first = await begin(s1);
			assert.ok(first.kind === "upload");
			await assert.rejects(append(ids.session("s2"), first.upload), (error) => isChordError(error, "invalid"));
			const second = await begin(s1);
			assert.ok(second.kind === "upload");
			await assert.rejects(append(s1, first.upload), (error) => isChordError(error, "invalid"));
			await append(s1, second.upload);
		});
	});
});

describe("a deleted session's upload", () => {
	it("is refused: its worker, running a moment longer, would bring its backup back", async () => {
		await withBackup(async (world) => {
			const s1 = await newSession(world, "one");
			await folderChosen(world);
			await (await thingsStore(world.t.host, context)).removeWorkspace({ workspace: s1 }, context);
			await assert.rejects(
				world.t.root(async (ctx) => (await ctx.get(SessionBackup, {})).begin({ after: 0, to: 3 }, ctx), context, {
					principal: { kind: "worker", session: s1 },
				}),
				(error) => (error as { code?: string }).code === SESSION_GONE,
			);
		});
	});
});

describe("two begins of one session at once", () => {
	it("leave one upload live: the later one, after the earlier's write ended", async () => {
		// Reviewers' reproduction (Astra, ERNDL-1269, 2026-12-03): a replacement worker's begin while the old one's still
		// waited for the target's first read: both uploads stayed live and both took appends into the same slot.
		await withBackup(async (world) => {
			const s1 = await newSession(world, "one");
			await folderChosen(world);
			await world.t.root(
				async (ctx) => {
					const backup = await ctx.get(SessionBackup, {});
					const pair = await Promise.all([
						backup.begin({ after: 0, to: 1 }, ctx),
						backup.begin({ after: 0, to: 1 }, ctx),
					]);
					const uploads = pair.flatMap((begun) => (begun.kind === "upload" ? [begun.upload] : []));
					const appended = await Promise.allSettled(
						uploads.map((upload) => backup.append({ upload, bytes: Uint8Array.of(9) }, ctx)),
					);
					assert.deepEqual(
						appended.map(({ status }) => status),
						["rejected", "fulfilled"],
					);
					await backup.finish({ upload: uploads[1]! }, ctx);
				},
				context,
				{ principal: { kind: "worker", session: s1 } },
			);
		});
	});
});

describe("a replacement begin after the old one's finish", () => {
	it("waits for the finish's slot: the old upload is created, the replacement answered without a body", async () => {
		// Reviewers' reproduction (Astra, ERNDL-1269, recheck): `finish` let go of the upload before its slot was
		// published, so a replacement's begin published its own and the old finish answered `exists` with our own device.
		await withBackup(async (world) => {
			const s1 = await newSession(world, "one");
			await folderChosen(world);
			const linking = Promise.withResolvers<void>();
			const publish = Promise.withResolvers<void>();
			const proto = NodeExecutionEnv.prototype;
			const rename = proto.renameFile;
			let held = false;
			/** What a second write of the session's slot does while the first is held: set once the first is held. */
			let racing: (() => void) | undefined;
			// The first slot's write into place held (a slow disk), every other as it is.
			proto.renameFile = async function (this: NodeExecutionEnv, ...args: Parameters<typeof rename>) {
				if (args[1].includes(join(s1, "slots"))) {
					if (!held) {
						held = true;
						linking.resolve();
						await publish.promise;
					} else racing?.();
				}
				return rename.apply(this, args);
			};
			try {
				await world.t.root(
					async (ctx) => {
						const backup = await ctx.get(SessionBackup, {});
						const old = await backup.begin({ after: 0, to: 1 }, ctx);
						assert.ok(old.kind === "upload");
						await backup.append({ upload: old.upload, bytes: Uint8Array.of(1) }, ctx);
						const finishing = backup.finish({ upload: old.upload }, ctx);
						await linking.promise;
						// The replacement's begin waits in the session's lane for the finishing write: it reaches the target
						// only after the old slot is published. A replacement that went on would reach it now (the held
						// publication is let go at once then); waiting, the publication is let go after a bound.
						racing = () => publish.resolve();
						const bound = setTimeout(() => publish.resolve(), 300);
						const replacing = backup.begin({ after: 0, to: 2 }, ctx);
						await publish.promise;
						clearTimeout(bound);
						assert.deepEqual(await finishing, { type: "created" });
						const next = await replacing;
						assert.ok(next.kind === "result" && next.result.type === "exists" && next.result.to === 1);
					},
					context,
					{ principal: { kind: "worker", session: s1 } },
				);
			} finally {
				publish.resolve();
				proto.renameFile = rename;
			}
		});
	});
});

describe("a session deleted while its first upload begins", () => {
	it("leaves no slot: the deletion drains the begun upload, then deletes at the target", async () => {
		// Reviewers' reproduction (Astra, ERNDL-1269, recheck): a begin past its check, held at the target, finished
		// after the deletion had run, and the deleted session's slot was on disk for good.
		await withBackup(async (world) => {
			const s1 = await newSession(world, "delete-me");
			await folderChosen(world);
			const entered = Promise.withResolvers<void>();
			const release = Promise.withResolvers<void>();
			const proto = FileSystemSyncRemote.prototype;
			const put = proto.putBatch;
			proto.putBatch = async function (this: FileSystemSyncRemote, ...args: Parameters<typeof put>) {
				if (args[0] === s1) {
					entered.resolve();
					await release.promise;
				}
				return put.apply(this, args);
			};
			try {
				await world.t.root(
					async (ctx) => {
						const backup = await ctx.get(SessionBackup, {});
						const begun = backup.begin({ after: 0, to: 1 }, ctx);
						await entered.promise;
						const store = await world.t.host.get(BackupStore, {}, context);
						assert.equal(await store.has({ session: s1 }, context), true);
						const things = await thingsStore(world.t.host, context);
						await things.removeWorkspace({ workspace: s1 }, context);
						// The deletion waits in the lane behind the begin; the worker finishes once the target goes on.
						release.resolve();
						const upload = await begun;
						if (upload.kind === "upload") {
							await backup.append({ upload: upload.upload, bytes: Uint8Array.of(1) }, ctx).catch(() => {});
							await backup.finish({ upload: upload.upload }, ctx).catch(() => {});
						}
						await eventually(
							() => store.has({ session: s1 }, context),
							(has) => !has,
						);
						assert.equal(existsSync(join(world.folder, s1)), false);
					},
					context,
					{ principal: { kind: "worker", session: s1 } },
				);
			} finally {
				release.resolve();
				proto.putBatch = put;
			}
		});
	});
});

/** Waits until `check` holds (a target's read fails in a task after the abort). */
async function waitUntil(check: () => Promise<boolean>): Promise<void> {
	for (let tries = 0; tries < 50 && !(await check()); tries++) await new Promise((resolve) => setTimeout(resolve, 10));
	assert.ok(await check());
}
