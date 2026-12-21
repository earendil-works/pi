// The output directory of a local release (`scripts/release-local.ts`): what the script refuses before it removes
// anything, and that `--force` removes only what a previous run made (its command's link only when it is that link;
// a run before the rename's too, its mark `.p4-release` and link `p4`); the repository's lock naming Pi Roam's command
// as its package.json does; and the daemons it requires in pi-env's `bin/` and its tarball, checked before anything is
// removed.

import assert from "node:assert/strict";
import { chmod, mkdir, mkdtemp, readdir, readFile, realpath, rename, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join, parse } from "node:path";
import { describe, it, type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import {
	DAEMON_SYSTEMS,
	missingDaemons,
	prepareOutput,
	prepareRelease,
	unpackedDaemons,
} from "../scripts/release-local.ts";

const REPOSITORY = fileURLToPath(new URL("../../../", import.meta.url));

/** A directory of test `t`'s own, removed after it. */
async function tempDir(t: TestContext): Promise<string> {
	const dir = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-out-")));
	t.after(() => rm(dir, { recursive: true, force: true }));
	return dir;
}

describe("a local release's output directory", () => {
	it("is refused when it is a root, the repository, above it or inside it, also through a link, forced or not", async (t) => {
		const link = join(await tempDir(t), "link");
		await symlink(dirname(REPOSITORY), link);
		const inside = [
			join(REPOSITORY, "apps", "roam", "out"),
			join(REPOSITORY, "..pi-roam-release"),
			join(link, basename(REPOSITORY), "out"),
		];
		for (const out of [parse(REPOSITORY).root, REPOSITORY, dirname(REPOSITORY), link, ...inside]) {
			for (const force of [true, false]) {
				await assert.rejects(prepareOutput(out, force), /must be outside the repository/, out);
			}
		}
		assert.ok(!(await readdir(REPOSITORY)).includes("..pi-roam-release"));
	});

	it("is made when missing and used when empty, and marked as this script's", async (t) => {
		const base = await tempDir(t);
		assert.equal(await prepareOutput(join(base, "new", "release"), false), join(base, "new", "release"));
		assert.deepEqual(await readdir(join(base, "new", "release")), [".pi-roam-release"]);
		await mkdir(join(base, "empty"));
		await prepareOutput(join(base, "empty"), false);
		assert.deepEqual(await readdir(join(base, "empty")), [".pi-roam-release"]);
	});

	it("is not touched when it holds anything but a release of this script, forced or not", async (t) => {
		const out = await tempDir(t);
		await writeFile(join(out, "notes.txt"), "mine");
		await mkdir(join(out, "install"));
		for (const force of [true, false]) {
			await assert.rejects(prepareOutput(out, force), /holds something else than a release of this script/);
		}
		assert.deepEqual((await readdir(out)).sort(), ["install", "notes.txt"]);
	});

	it("replaces a previous release only with --force, and removes only what the script made there", async (t) => {
		const out = await tempDir(t);
		await prepareOutput(out, false);
		for (const name of ["tarballs", "install", "kept"]) await mkdir(join(out, name));
		await writeFile(join(out, "install", "old"), "");
		await symlink(join("install", "node_modules", ".bin", "pi-roam"), join(out, "pi-roam"));
		await assert.rejects(prepareOutput(out, false), /holds a release \(pass --force to replace it\)/);
		assert.deepEqual(await readdir(join(out, "install")), ["old"]);
		await prepareOutput(out, true);
		assert.deepEqual((await readdir(out)).sort(), [".pi-roam-release", "kept"]);
	});

	it("replaces a release from before the rename with --force, its command's link `p4` with it", async (t) => {
		const out = await tempDir(t);
		await writeFile(join(out, ".p4-release"), "");
		await mkdir(join(out, "install"));
		await symlink(join("install", "node_modules", ".bin", "p4"), join(out, "p4"));
		await assert.rejects(prepareOutput(out, false), /holds a release \(pass --force to replace it\)/);
		await prepareOutput(out, true);
		assert.deepEqual(await readdir(out), [".pi-roam-release"]);
	});

	it("keeps with --force what only shares a command link's name: a folder `pi-roam/`, a link elsewhere", async (t) => {
		const out = await tempDir(t);
		await prepareOutput(out, false);
		await mkdir(join(out, "pi-roam"));
		await writeFile(join(out, "pi-roam", "notes.txt"), "mine");
		await symlink("elsewhere", join(out, "p4"));
		await prepareOutput(out, true);
		assert.deepEqual((await readdir(out)).sort(), [".pi-roam-release", "p4", "pi-roam"]);
		assert.deepEqual(await readdir(join(out, "pi-roam")), ["notes.txt"]);
	});
});

describe("the repository's lock", () => {
	// A release's install lock copies Pi Roam's entry from it (release-lock.ts), so its command links by the lock's bin.
	it("names Pi Roam's command as Pi Roam's package.json does", async () => {
		const read = async (path: string) => JSON.parse(await readFile(join(REPOSITORY, path), "utf8"));
		const lock = (await read("package-lock.json")) as { packages: Record<string, { bin?: unknown }> };
		const manifest = (await read("apps/roam/package.json")) as { bin?: unknown };
		assert.deepEqual(lock.packages["apps/roam"]?.bin, manifest.bin);
	});
});

describe("the daemons a release carries", () => {
	/** Daemon `system`'s path in pi-env's `bin/`. */
	const file = (system: string) => join(`pi-env-${system}`, system.startsWith("windows-") ? "pi-env.exe" : "pi-env");

	/** A pi-env package folder of test `t`'s own, its `bin/` holding every system's daemon, runnable. */
	async function envWithDaemons(t: TestContext): Promise<string> {
		const env = await tempDir(t);
		for (const system of DAEMON_SYSTEMS) {
			await mkdir(join(env, "bin", `pi-env-${system}`), { recursive: true });
			await writeFile(join(env, "bin", file(system)), "daemon", { mode: 0o755 });
		}
		return env;
	}

	it("are every system's in pi-env's bin/, each a regular file with mode 0755: any other is named", async (t) => {
		const empty = await tempDir(t);
		assert.equal((await missingDaemons(empty)).length, DAEMON_SYSTEMS.length);
		const env = await envWithDaemons(t);
		assert.deepEqual(await missingDaemons(env), []);
		await writeFile(join(env, "bin", file("linux-arm64")), "");
		await chmod(join(env, "bin", file("darwin-x64")), 0o644);
		// An install keeps a packed file's mode: one its owner (or a group or others) can't run fails there.
		await chmod(join(env, "bin", file("android-x64")), 0o641);
		await chmod(join(env, "bin", file("darwin-arm64")), 0o710);
		// npm pack leaves a link out of `files`, even one to a runnable daemon.
		await rename(join(env, "bin", file("windows-x64")), join(env, "real.exe"));
		await symlink(join(env, "real.exe"), join(env, "bin", file("windows-x64")));
		assert.deepEqual(
			await missingDaemons(env),
			[file("linux-arm64"), file("android-x64"), file("darwin-arm64"), file("darwin-x64"), file("windows-x64")],
			"an empty, a partly executable and a linked daemon are missing",
		);
	});

	it("are in real folders: a linked bin/ or system folder is left out by npm pack, so its daemons are missing", async (t) => {
		const env = await envWithDaemons(t);
		await rename(join(env, "bin", "pi-env-linux-x64"), join(env, "linux-x64"));
		await symlink(join(env, "linux-x64"), join(env, "bin", "pi-env-linux-x64"));
		assert.deepEqual(await missingDaemons(env), [file("linux-x64")], "a linked system folder's daemon is missing");
		const linked = await tempDir(t);
		await symlink(join(env, "bin"), join(linked, "bin"));
		assert.equal((await missingDaemons(linked)).length, DAEMON_SYSTEMS.length, "a linked bin/ holds none");
	});

	it("are checked in pi-env's tarball too, as npm pack lists it, each with mode 0755", () => {
		const packed = DAEMON_SYSTEMS.map((system) => ({ path: `bin/${file(system)}`, size: 6, mode: 0o755 }));
		assert.deepEqual(unpackedDaemons(packed), []);
		const lacking = packed.filter(({ path }) => !path.includes("linux-x64"));
		lacking[0] = { ...lacking[0]!, mode: 0o644 };
		lacking[1] = { ...lacking[1]!, mode: 0o641 };
		assert.deepEqual(
			unpackedDaemons(lacking),
			[file("linux-x64"), file("linux-arm64"), file("android-arm64")],
			"a packed daemon without mode 0755 is named",
		);
	});

	/** An output directory of test `t`'s own holding a previous release (an install with a file in it). */
	async function priorRelease(t: TestContext): Promise<string> {
		const out = await tempDir(t);
		await prepareOutput(out, false);
		await mkdir(join(out, "install"));
		await writeFile(join(out, "install", "old"), "");
		return out;
	}

	/** The workspace of a release whose pi-env package is at `directory`. */
	const workspaceAt = (directory: string) => [
		{ name: "@earendil-works/pi-env", version: "0", directory, dependencies: {}, scripts: {} },
	];

	it("a failed preflight keeps the prior release: the daemons are checked before --force removes anything", async (t) => {
		const out = await priorRelease(t);
		await assert.rejects(prepareRelease(out, true, workspaceAt(await tempDir(t))), /must hold every system's/);
		assert.deepEqual(await readdir(join(out, "install")), ["old"], "the prior release kept");
	});

	it("a linked bin/ fails the preflight and keeps the prior release", async (t) => {
		const out = await priorRelease(t);
		const env = await envWithDaemons(t);
		const linked = await tempDir(t);
		await symlink(join(env, "bin"), join(linked, "bin"));
		await assert.rejects(
			prepareRelease(out, true, workspaceAt(linked)),
			/must hold every system's/,
			"the preflight refuses a linked bin/",
		);
		assert.deepEqual(await readdir(join(out, "install")), ["old"], "the prior release kept with a linked bin/");
	});

	it("a workspace without pi-env fails the preflight and keeps the prior release", async (t) => {
		const out = await priorRelease(t);
		await assert.rejects(
			prepareRelease(out, true, []),
			/pi-env is not among Pi Roam's workspace dependencies/,
			"the preflight refuses a workspace without pi-env",
		);
		assert.deepEqual(await readdir(join(out, "install")), ["old"], "the prior release kept without pi-env");
	});
});
