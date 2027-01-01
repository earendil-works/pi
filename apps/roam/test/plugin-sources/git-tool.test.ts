// The computer's git (`src/plugin-sources/git-tool.ts`): on macOS Apple's stand-in at /usr/bin/git is never run while
// `xcode-select -p` finds no developer tools, by an install or an update check; another git on `PATH` runs as it is; and
// each system's way to git. macOS is said, not had: its `xcode-select` and Homebrew's git are scripts logging their runs.

import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { describe, it, type TestContext } from "node:test";
import { type Artifact, BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { gitInstalled, noGit } from "../../src/plugin-sources/git-tool.ts";
import { parseSource } from "../../src/plugin-sources/source.ts";
import { sourceUpdate } from "../../src/plugin-sources/update-check.ts";

/**
 * This process on macOS with `scripts` (a command's exit code by its name) alone on `PATH` before /usr/bin; answers the
 * commands of them that ran.
 */
async function onMac(t: TestContext, scripts: Readonly<Record<string, number>>): Promise<() => Promise<string[]>> {
	const dir = await mkdtemp(join(tmpdir(), "pi-roam-git-tool-"));
	const log = join(dir, "log");
	await writeFile(log, "");
	for (const [name, code] of Object.entries(scripts)) {
		await writeFile(join(dir, name), `#!/bin/sh\necho "${name} $*" >> "${log}"\nexit ${code}\n`, { mode: 0o755 });
	}
	const { PATH } = process.env;
	const platform = Object.getOwnPropertyDescriptor(process, "platform")!;
	process.env.PATH = [dir, "/usr/bin", "/bin"].join(delimiter);
	Object.defineProperty(process, "platform", { ...platform, value: "darwin" });
	t.after(async () => {
		process.env.PATH = PATH;
		Object.defineProperty(process, "platform", platform);
		await rm(dir, { recursive: true, force: true });
	});
	return async () => (await readFile(log, "utf8")).split("\n").filter((line) => line !== "");
}

describe("gitInstalled on macOS", () => {
	// This computer's own git stands for Apple's: the developer tools decide alone whether it counts.
	const skip = existsSync("/usr/bin/git") ? false : "no /usr/bin/git on this computer";

	it("is false for Apple's git without the developer tools, though it would run", { skip }, async (t) => {
		const ran = await onMac(t, { "xcode-select": 2 });
		assert.equal(await gitInstalled(context), false);
		assert.deepEqual(await ran(), ["xcode-select -p"]);
	});

	it("is true for Apple's git with the developer tools", { skip }, async (t) => {
		const ran = await onMac(t, { "xcode-select": 0 });
		assert.equal(await gitInstalled(context), true);
		assert.deepEqual(await ran(), ["xcode-select -p"]);
	});

	it("runs a git before Apple's on PATH as it is, never asking for the developer tools", async (t) => {
		const ran = await onMac(t, { "xcode-select": 2, git: 0 });
		assert.equal(await gitInstalled(context), true);
		assert.deepEqual(await ran(), ["git --version"]);
	});

	it("an update check says git is missing, running none", { skip }, async (t) => {
		const ran = await onMac(t, { "xcode-select": 2 });
		const url = "https://git.test/acme/polls";
		const running: Artifact = { kind: "git", url, ref: { kind: "head" }, commit: "0".repeat(40) };
		const spec = parseSource("git:git.test/acme/polls", undefined);
		assert.ok(spec.kind !== "refused");
		const pi = { npm: undefined, copies: tmpdir(), version: "1.0.0" };
		assert.deepEqual(await sourceUpdate(spec, running, pi, context), { kind: "failed", why: noGit("darwin") });
		assert.deepEqual(await ran(), ["xcode-select -p"]);
	});
});

describe("noGit", () => {
	it("says to install git first, each system's own way, with git's page for it", () => {
		const first =
			"a plugin from a git repository needs git, which isn't installed on the computer Pi runs on. Install git first";
		assert.equal(
			noGit("darwin"),
			`${first}: run "xcode-select --install" in Terminal (https://git-scm.com/install/mac has other ways), then try again`,
		);
		assert.equal(
			noGit("win32"),
			`${first}: get it from https://git-scm.com/install/windows and restart this Pi from a new terminal (pi-roam restart, with the same --pi or --dir as before, if any), then try again`,
		);
		assert.equal(
			noGit("linux"),
			`${first} (https://git-scm.com/install/linux has the command for your system), then try again`,
		);
		assert.match(noGit("linux", "a dependency"), /^a dependency from a git repository needs git/);
	});
});
