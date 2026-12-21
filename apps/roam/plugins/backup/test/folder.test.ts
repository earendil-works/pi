// The folder target type (`folder.ts`) on this device (another machine is the same code through its environment): it
// writes slots into the folder at its resolved path, names them with this Pi's device, never makes a missing folder
// (unreachable: a drive or share not connected), and refuses a path that is relative, a file, or inside Pi's own data
// folder, also through a link; a cancel stays a cancel; a choice stores its folder placed (a link to a folder and the
// folder are one target). A session's backup is deleted as its folder, its copies kept.
// A Windows machine's folder goes by its rules: a drive's full path, Pi's data folder in any case, `\` joined.

import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir, readFile, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, withAbortSignal } from "@earendil-works/pi-roam/v1";
import { type MachineId, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { FileError } from "@earendil-works/pi-roam/v1/server";
import { MachineConnections, type MachineHost } from "@earendil-works/pi-roam/v1/server/environments";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { folderTarget } from "../folder.ts";
import type { DeviceId } from "../own.ts";
import { BackupTargets } from "../targets.ts";
import { opened, setTarget, targetOf, withBackup } from "./backup-world.ts";

/** This Pi server's device id: the backup's own brand, made here for the test. */
const DEVICE = "device" as DeviceId;

/** A body of a few bytes. */
async function* body() {
	yield new Uint8Array([1, 2, 3]);
}

/** The kind and message key of what opening gave. */
function outcome(result: Awaited<ReturnType<typeof opened>>): string {
	return result.kind === "open" ? "open" : `${result.kind} ${result.message.key}`;
}

describe("the folder target", () => {
	it("writes a slot into the folder, named with this Pi's device, the same at every open", async () => {
		await withBackup(async (world) => {
			const first = await opened(world, "folder", { machine: world.machine, path: world.folder });
			assert.ok(first.kind === "open");
			const { remote, device } = first.target;
			assert.deepEqual(await remote.putBatch("s1", 0, 3, device, body(), context), { type: "created" });
			assert.ok(existsSync(join(world.folder, "s1", "slots", `${"0".padStart(16, "0")}.json`)));
			const stored = JSON.parse(await readFile(join(world.dataDir, "backup-device.json"), "utf8"));
			assert.deepEqual(stored, { device });
			const again = await opened(world, "folder", { machine: world.machine, path: world.folder });
			assert.ok(again.kind === "open");
			assert.equal(again.target.device, device);
		});
	});

	it("deletes a session's backup, its folder whole; its copies stay, and one already gone is done", async () => {
		await withBackup(async (world) => {
			const result = await opened(world, "folder", { machine: world.machine, path: world.folder });
			assert.ok(result.kind === "open");
			for (const name of ["s1", "s1.0a1b2c3d", "s2"]) {
				await mkdir(join(world.folder, name, "slots"), { recursive: true });
				await writeFile(join(world.folder, name, "head.json"), "{}");
			}
			await result.target.deleteSession(ids.session("s1"), context);
			assert.deepEqual(
				["s1", "s1.0a1b2c3d", "s2"].map((name) => existsSync(join(world.folder, name))),
				[false, true, true],
			);
			await result.target.deleteSession(ids.session("s1"), context);
		});
	});

	it("opens a folder behind a link at its real path", async () => {
		await withBackup(async (world) => {
			const real = join(world.folder, "real");
			await mkdir(real);
			const link = join(world.folder, "link");
			await symlink(real, link);
			const result = await opened(world, "folder", { machine: world.machine, path: link });
			assert.ok(result.kind === "open");
			// The link pointed elsewhere after the check, into Pi's data: writes stay in the folder that was checked.
			const data = join(world.dataDir, "elsewhere");
			await mkdir(data, { recursive: true });
			await rm(link);
			await symlink(data, link);
			await result.target.remote.putBatch("s1", 0, 3, result.target.device, body(), context);
			assert.ok(existsSync(join(await realpath(real), "s1", "slots")));
			assert.equal(existsSync(join(data, "s1")), false);
		});
	});

	it("stores its folder placed: a link to a folder and the folder are one target", async () => {
		await withBackup(async (world) => {
			const folder = (await world.t.host.registry(BackupTargets, context)).value.get("folder")!.value;
			const real = join(world.folder, "real");
			await mkdir(real);
			const link = join(world.folder, "link");
			await symlink(real, link);
			const settingsOf = async (path: string) => {
				const result = await folder.open({ machine: world.machine, path }, context);
				assert.ok(result.kind === "open", `${path} opens`);
				return result.settings;
			};
			const viaLink = await settingsOf(link);
			const direct = await settingsOf(`${real}/./`);
			assert.deepEqual(viaLink, { machine: world.machine, path: await realpath(real) });
			assert.deepEqual(direct, viaLink);
			assert.ok(folder.samePlace(viaLink, direct), "one target");
		});
	});

	it("stores only what one successful open placed: a refused open stores nothing, the next stores the folder", async (t) => {
		// Astra A and B, round 1: a first reach that failed stored the path as typed once a second check passed.
		await withBackup(async (world) => {
			const keep = (await world.t.host.registry(MachineConnections, context)).value;
			// The world's machine is This device's one thing, which implements the machine interface.
			const machine = await keep.reach(world.machine as MachineId, ThisDevice.name, context);
			assert.ok(machine !== undefined);
			const real = join(world.folder, "here");
			const link = join(world.folder, "alias");
			await mkdir(real);
			await symlink(real, link, "dir");
			const original = machine.env.canonicalPath.bind(machine.env);
			let calls = 0;
			t.mock.method(machine.env, "canonicalPath", async (path: string, ctx: typeof context) => {
				if (path === link && ++calls === 1)
					return { ok: false, error: new FileError("not_found", "the drive was not connected", link) };
				return original(path, ctx);
			});
			const choice = { type: "folder", settings: { machine: world.machine, path: link } };
			await assert.rejects(setTarget(world, choice), /did not open/, "a refused open stores nothing");
			assert.equal(await targetOf(world), null);
			await setTarget(world, choice);
			assert.deepEqual(
				(await targetOf(world))?.settings,
				{ machine: world.machine, path: await realpath(real) },
				"stored as the open placed it",
			);
			assert.equal(calls, 2, "one placing per attempt");
		});
	});

	it("never makes a missing folder: unreachable, and nothing is created", async () => {
		await withBackup(async (world) => {
			const missing = join(world.folder, "unplugged", "backups");
			assert.equal(
				outcome(await opened(world, "folder", { machine: world.machine, path: missing })),
				"unreachable folderMissing",
			);
			assert.equal(existsSync(join(world.folder, "unplugged")), false);
		});
	});

	it("is unreachable on a machine that is not there", async () => {
		await withBackup(async (world) => {
			const result = await opened(world, "folder", { machine: "no-such-machine", path: world.folder });
			assert.equal(outcome(result), "unreachable machineUnavailable");
		});
	});

	it("refuses a relative path, a file, Pi's data folder, also through a link, not a folder beside it", async () => {
		await withBackup(async (world) => {
			const open = async (path: string) => outcome(await opened(world, "folder", { machine: world.machine, path }));
			assert.equal(await open("relative/path"), "invalid notAbsolute");
			const file = join(world.folder, "a-file");
			await writeFile(file, "");
			assert.equal(await open(file), "invalid notAFolder");
			const inside = join(world.dataDir, "backups");
			await mkdir(inside, { recursive: true });
			assert.equal(await open(inside), "invalid insidePiData");
			// Reviewers' reproduction (Opus, Astra, Fable, 2026-12-01): a link into the data folder passed, as the path
			// was compared as written.
			const link = join(world.folder, "into-data");
			await symlink(inside, link);
			assert.equal(await open(link), "invalid insidePiData");
			// Reviewers' reproduction (Opus, Astra): `<data>/..backups` read as outside, by a `..` prefix.
			const beside = `${world.dataDir}..backups`;
			await mkdir(beside, { recursive: true });
			assert.equal(await open(beside), "open");
		});
	});

	it("passes a cancel on as a cancel, not as an unreachable machine", async () => {
		await withBackup(async (world) => {
			const folder = (await world.t.host.registry(BackupTargets, context)).value.get("folder")!.value;
			const cancelled = withAbortSignal(AbortSignal.abort(), context);
			await assert.rejects(folder.open({ machine: world.machine, path: world.folder }, cancelled));
		});
	});

	it("takes a Windows machine's folder by its rules: a drive's path, Pi's data in any case, a session's folder", async () => {
		const removed: string[] = [];
		// A stand-in Windows machine: every path is a folder, spelled as its disk keeps it (its ASCII case: NTFS's
		// table folds no `ß`); the open reads `canonicalPath`, `fileInfo` and `hidden`, a session's delete `remove`.
		const onDisk = ["C:\\Users\\ann\\.pi\\p4"];
		const host = {
			env: {
				canonicalPath: async (path: string) => ({
					ok: true,
					value: onDisk.reduce(
						(spelled, folder) =>
							spelled.toLowerCase().startsWith(folder.toLowerCase())
								? folder + spelled.slice(folder.length)
								: spelled,
						path,
					),
				}),
				fileInfo: async () => ({ ok: true, value: { kind: "directory" } }),
				remove: async (path: string) => {
					removed.push(path);
					return { ok: true, value: undefined };
				},
			},
			hidden: ["C:\\Users\\ann\\.pi\\p4"],
		};
		const folder = folderTarget(
			async () => host as unknown as MachineHost,
			async () => DEVICE,
		);
		const open = (path: string) => folder.open({ machine: "m", path }, context);
		assert.equal(outcome(await open("Backups")), "invalid notAbsolute");
		assert.equal(outcome(await open("c:\\users\\ann\\.pi\\p4\\backups")), "invalid insidePiData");
		const result = await open("D:\\Backups\\");
		assert.ok(result.kind === "open", "a drive's folder with a trailing separator opens, joined");
		await result.target.deleteSession(ids.session("s1"), context);
		assert.deepEqual(removed, ["D:\\Backups\\s1"]);
	});

	it("keeps out only Pi's data, compared as placed: `C:\\ẞ` is no folder of a hidden `C:\\ß`", async () => {
		// Astra B, round 1: JavaScript's lowercasing made `C:\ẞ\backups` read as inside a hidden `C:\ß`.
		const env = {
			canonicalPath: async (path: string) => ({ ok: true, value: path }),
			fileInfo: async () => ({ ok: true, value: { kind: "directory" } }),
		};
		const folder = folderTarget(
			async () => ({ env, hidden: ["C:\\ß"] }) as unknown as MachineHost,
			async () => DEVICE,
		);
		assert.equal(outcome(await folder.open({ machine: "m", path: "C:\\ẞ\\backups" }, context)), "open");
		assert.equal(
			outcome(await folder.open({ machine: "m", path: "C:\\ß\\backups" }, context)),
			"invalid insidePiData",
		);
	});

	it("passes on a machine's own cancel of a file read as a cancel", async () => {
		// A machine whose read of the path answers that it was cancelled (the open's context ended meanwhile).
		const aborted = new FileError("aborted", "cancelled");
		const host = { env: { canonicalPath: async () => ({ ok: false, error: aborted }) }, hidden: [] };
		// A stand-in: the open reads `env.canonicalPath` and `hidden` only before this answer.
		const folder = folderTarget(
			async () => host as unknown as MachineHost,
			async () => DEVICE,
		);
		await assert.rejects(folder.open({ machine: "m", path: "/backups" }, context), (error) => error === aborted);
	});
});
