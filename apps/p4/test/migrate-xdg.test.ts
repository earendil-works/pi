// The move of the old layout to the XDG base directories (`scripts/migrate-xdg.ts`): each Pi's files to the directory
// of their kind, its vault keys beside its data, every file keeping its mode, its cache and sockets' files dropped,
// `~/.pi/p4` removed once empty, `~/p4-work` left, the Mac app's new sign-in said; a running Pi or a new directory
// already there refuses before anything moves. `HOME` and the `XDG_*` variables are this file's own, each case on a
// home of its own.

import assert from "node:assert/strict";
import { access, chmod, mkdir, readdir, readFile, rm, stat, symlink } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/chord/context";
import { migrateXdg } from "../scripts/migrate-xdg.ts";
import { dirsOf } from "../src/files.ts";
import { serverSocket, supervisorSocket, takeSocket } from "../src/local-socket.ts";
import { temporaryHome, withoutXdg, written } from "./support.ts";

let home: string;

beforeEach(async () => {
	home = await temporaryHome("p4-migrate-");
	process.env.HOME = home;
	withoutXdg(process.env);
});

afterEach(async () => {
	await rm(home, { recursive: true, force: true });
});

/** The old layout's root, `~/.pi/p4`. */
const oldRoot = (): string => join(home, ".pi", "p4");

/** A Pi named `name` in the old layout, with a file of every kind, and a vault key folder beside it. */
async function oldPi(name: string): Promise<void> {
	const dir = join(oldRoot(), name);
	await written(join(dir, "pi.json"), `{ "port": 4100 }`);
	await written(join(dir, "plugins", "mine", "server.ts"), "// mine");
	await written(join(dir, "server", "store.sqlite"), "store");
	await written(join(dir, "workers", "s1", "store.sqlite"), "session");
	await written(join(dir, "logs", "server.log"), "log");
	await written(join(dir, "cache", "node", "compiled"), "cache");
	await written(join(dir, "server.sock"), "");
	await written(join(oldRoot(), `.${name}.secrets-key-abc`, "key"), "key");
}

/** The permission bits of `path`. */
async function modeOf(path: string): Promise<number> {
	return (await stat(path)).mode & 0o777;
}

/** What a file holds, or `undefined` when it is not there. */
function contentOf(path: string): Promise<string | undefined> {
	return readFile(path, "utf8").catch(() => undefined);
}

describe("the move to the XDG base directories", () => {
	it("moves each Pi's config, log and data to their directories and its vault keys beside its data", async () => {
		await oldPi("default");
		await oldPi("work");
		await migrateXdg();
		for (const name of ["default", "work"]) {
			const to = dirsOf({ pi: name });
			assert.equal(await contentOf(join(to.config, "pi.json")), `{ "port": 4100 }`, name);
			assert.equal(await contentOf(join(to.config, "plugins", "mine", "server.ts")), "// mine", name);
			assert.equal(await contentOf(join(to.state, "logs", "server.log")), "log", name);
			assert.equal(await contentOf(join(to.data, "server", "store.sqlite")), "store", name);
			assert.equal(await contentOf(join(to.data, "workers", "s1", "store.sqlite")), "session", name);
			assert.equal(await contentOf(join(to.data, "..", `.${name}.secrets-key-abc`, "key")), "key", name);
			assert.deepEqual((await readdir(to.data)).sort(), ["server", "workers"], name);
		}
	});

	it("opens the new directories private, as p4 does, and keeps every moved file's mode", async () => {
		await oldPi("default");
		const keyFolder = join(oldRoot(), ".default.secrets-key-abc");
		await chmod(keyFolder, 0o700);
		await chmod(join(keyFolder, "key"), 0o400);
		const script = join(oldRoot(), "default", "plugins", "mine", "build.sh");
		await written(script, "#!/bin/sh");
		await chmod(script, 0o755);
		await chmod(join(oldRoot(), "default"), 0o755);
		await migrateXdg();
		const to = dirsOf({});
		for (const dir of Object.values(to)) assert.equal(await modeOf(dir), 0o700, `${dir}: a new directory is private`);
		assert.equal(await modeOf(join(to.data, "..", ".default.secrets-key-abc")), 0o700);
		assert.equal(await modeOf(join(to.data, "..", ".default.secrets-key-abc", "key")), 0o400);
		assert.equal(await modeOf(join(to.config, "plugins", "mine", "build.sh")), 0o755);
	});

	it("drops the compile cache and the sockets' files, which the next start makes again", async () => {
		await oldPi("default");
		await migrateXdg();
		const to = dirsOf({});
		assert.equal(await contentOf(join(to.data, "server.sock")), undefined);
		assert.equal(await contentOf(join(to.data, "cache", "node", "compiled")), undefined);
		assert.deepEqual(await readdir(to.cache), []);
	});

	it("leaves something at a socket's name that is no socket, and names it", async () => {
		await oldPi("default");
		await rm(join(oldRoot(), "default", "server.sock"));
		await written(join(oldRoot(), "default", "server.sock", "mine"), "mine");
		const lines = await migrateXdg();
		const socket = join(dirsOf({}).data, "server.sock");
		assert.equal(await contentOf(join(socket, "mine")), "mine");
		assert.ok(lines.includes(`left ${socket}: no socket; remove it by hand`), lines.join("\n"));
	});

	it("removes ~/.pi/p4 once it is empty, and leaves ~/.pi (the coding agent's)", async () => {
		await oldPi("default");
		const lines = await migrateXdg();
		assert.ok(lines.includes(`removed ${oldRoot()}`), lines.join("\n"));
		assert.match(lines.at(-1)!, /the Mac app signs in to a moved Pi once more/);
		await assert.rejects(access(oldRoot()));
		await access(join(home, ".pi"));
	});

	it("leaves ~/.pi/p4 when it holds more than Pis", async () => {
		await oldPi("default");
		await written(join(oldRoot(), "notes.txt"), "mine");
		const lines = await migrateXdg();
		assert.equal(await contentOf(join(oldRoot(), "notes.txt")), "mine");
		assert.ok(lines.includes(`left ${oldRoot()}: it holds more than Pis`), lines.join("\n"));
	});

	it("skips a Pi reached through a link, naming it", async () => {
		const elsewhere = join(home, "elsewhere");
		await written(join(elsewhere, "pi.json"), "{}");
		await mkdir(oldRoot(), { recursive: true });
		await symlink(elsewhere, join(oldRoot(), "linked"));
		const lines = await migrateXdg();
		assert.equal(lines[0], `skipped ${join(oldRoot(), "linked")}: a link; move the Pi it leads to by hand`);
		await assert.rejects(access(dirsOf({ pi: "linked" }).data));
	});

	it("leaves ~/p4-work where it is, its sessions keeping their folders, and says so", async () => {
		await oldPi("default");
		await written(join(home, "p4-work", "pi", "s1", "file"), "work");
		const lines = await migrateXdg();
		assert.equal(await contentOf(join(home, "p4-work", "pi", "s1", "file")), "work");
		const said = `${join(home, "p4-work")} stays: the sessions made there keep working there`;
		assert.ok(lines.includes(said), lines.join("\n"));
	});

	it("says it moves nothing when there is no old layout, and removes an empty one", async () => {
		assert.deepEqual(await migrateXdg(), [`nothing to move: there is no ${oldRoot()}`]);
		await mkdir(oldRoot(), { recursive: true });
		assert.deepEqual(await migrateXdg(), [`nothing to move: removed the empty ${oldRoot()}`]);
	});

	/** Asserts that the old layout of the Pis `default` and `work` is whole and nothing new is there. */
	async function untouched(): Promise<void> {
		for (const name of ["default", "work"]) {
			const whole = `${name}: the old layout is whole`;
			assert.equal(await contentOf(join(oldRoot(), name, "pi.json")), `{ "port": 4100 }`, whole);
			assert.equal(await contentOf(join(oldRoot(), name, "logs", "server.log")), "log", whole);
			assert.equal(await contentOf(join(oldRoot(), `.${name}.secrets-key-abc`, "key")), "key", whole);
		}
		await assert.rejects(access(dirsOf({}).config), "no new directory is there");
		await assert.rejects(access(dirsOf({}).data), "no new directory is there");
	}

	for (const [holder, socketOf] of [
		["server", serverSocket],
		["supervisor", supervisorSocket],
	] as const) {
		it(`refuses before anything moves while a Pi's ${holder} answers on its socket`, async () => {
			await oldPi("default");
			await oldPi("work");
			const socket = socketOf(join(oldRoot(), "work"));
			await rm(socket, { force: true });
			const taken = await takeSocket(socket, context, async () => ({ kind: "starting", pid: 1, workers: [] }));
			try {
				await assert.rejects(
					migrateXdg(),
					/the Pi work cannot move: it runs; stop it first: p4 stop --dir /,
					"a running Pi is refused before anything moves",
				);
			} finally {
				if (taken.kind === "taken") await taken.socket.release();
			}
			await untouched();
		});
	}

	it("refuses before anything moves when a new directory of a Pi is there already", async () => {
		await oldPi("default");
		await oldPi("work");
		await mkdir(dirsOf({ pi: "work" }).state, { recursive: true });
		await assert.rejects(migrateXdg(), /the Pi work cannot move: .* is there already; nothing was moved/);
		await untouched();
	});

	it("refuses before anything moves when a vault key folder's new place is taken", async () => {
		await oldPi("default");
		await oldPi("work");
		await written(join(dirsOf({ pi: "work" }).data, "..", ".work.secrets-key-abc", "key"), "other");
		await assert.rejects(
			migrateXdg(),
			/\.work\.secrets-key-abc is there already/,
			"a taken key place is refused before anything moves",
		);
		await untouched();
	});

	it(
		"refuses before anything moves when a Pi's new directories overlap or lie in the old layout",
		{ skip: process.platform === "darwin" && "macOS reads no XDG variable" },
		async () => {
			await oldPi("default");
			await oldPi("work");
			process.env.XDG_STATE_HOME = process.env.XDG_DATA_HOME = join(home, "same");
			try {
				await assert.rejects(migrateXdg(), /the Pi default cannot move: .* overlap/);
				process.env.XDG_STATE_HOME = join(oldRoot(), "default", "cache");
				delete process.env.XDG_DATA_HOME;
				await assert.rejects(migrateXdg(), /the Pi default cannot move: .* lies in /);
			} finally {
				withoutXdg(process.env);
			}
			await untouched();
		},
	);

	it(
		"undoes every move done when a later one fails, leaving the old layout whole",
		{ skip: process.getuid?.() === 0 && "root renames out of a folder it may not write" },
		async () => {
			await oldPi("default");
			await oldPi("work");
			// The old root read-only: each Pi's own files move, its folder (a rename in the root) does not.
			await chmod(oldRoot(), 0o500);
			try {
				await assert.rejects(migrateXdg(), /EACCES|EPERM/, "the failed move rejects");
			} finally {
				await chmod(oldRoot(), 0o700);
			}
			await untouched();
			await assert.rejects(access(join(home, ".config")));
			await assert.rejects(access(join(home, ".local")));
			await assert.rejects(access(join(home, ".cache")));
		},
	);
});
