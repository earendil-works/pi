// pi-env's daemons as Pi Roam finds them (`src/daemons.ts`): a set variable is checked first (naming no directory, or
// empty, throws, also on a system pi-env ships none for) and is then the only place, its directory resolved through
// links; without it, a checkout's cargo build (release, then debug), then the installed pi-env's `bin/`. A daemon is a
// regular file, reached through valid links: a directory in its place or a broken link is none. A system pi-env ships
// none for, and places with no entry, give none. Another system's daemon (`for`) comes from the variable's directory
// alone when it is set, else from the installed `bin/`: a checkout's build is this machine's system only.

import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { daemonsOf, type System, systemOf } from "../src/daemons.ts";

const LINUX: System = { platform: "linux", arch: "arm64" };

let dir: string;

beforeEach(async () => {
	dir = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-daemons-")));
});

afterEach(() => rm(dir, { recursive: true, force: true }));

/** A directory laid out as pi-env's `bin/` under `dir`, holding the daemons of `systems`. */
async function binWith(name: string, systems: readonly System[]): Promise<string> {
	const bin = join(dir, name);
	for (const { platform, arch } of systems) {
		await mkdir(join(bin, `pi-env-${platform}-${arch}`), { recursive: true });
		await writeFile(join(bin, `pi-env-${platform}-${arch}`, platform === "windows" ? "pi-env.exe" : "pi-env"), "");
	}
	await mkdir(bin, { recursive: true });
	return bin;
}

/** A cargo target directory under `dir` with the builds of `profiles`. */
async function targetWith(profiles: readonly ("release" | "debug")[]): Promise<string> {
	const target = join(dir, "target");
	for (const profile of profiles) {
		await mkdir(join(target, profile), { recursive: true });
		await writeFile(join(target, profile, "pi-env"), "");
	}
	return target;
}

describe("this machine's daemon", () => {
	it("is the variable's directory's entry first, through links, before a checkout's build", async () => {
		const named = await binWith("named", [LINUX]);
		await symlink(named, join(dir, "link"));
		const checkout = await targetWith(["release"]);
		const installed = await binWith("installed", [LINUX]);
		const { local } = daemonsOf({ named: join(dir, "link"), checkout, installed, system: LINUX });
		assert.equal(local, join(named, "pi-env-linux-arm64", "pi-env"), "the variable's directory first");
	});

	it("is a checkout's release build, then its debug build, before the installed package's", async () => {
		const installed = await binWith("installed", [LINUX]);
		const both = await targetWith(["release", "debug"]);
		assert.equal(
			daemonsOf({ named: undefined, checkout: both, installed, system: LINUX }).local,
			join(both, "release", "pi-env"),
			"the release build before the debug build",
		);
		await rm(join(both, "release"), { recursive: true });
		assert.equal(
			daemonsOf({ named: undefined, checkout: both, installed, system: LINUX }).local,
			join(both, "debug", "pi-env"),
		);
	});

	it("is the installed package's without a variable or a checkout's build, as in a release", async () => {
		const installed = await binWith("installed", [LINUX, { platform: "windows", arch: "x64" }]);
		assert.equal(
			daemonsOf({ named: undefined, checkout: undefined, installed, system: LINUX }).local,
			join(installed, "pi-env-linux-arm64", "pi-env"),
		);
		assert.equal(
			daemonsOf({ named: undefined, checkout: undefined, installed, system: { platform: "windows", arch: "x64" } })
				.local,
			join(installed, "pi-env-windows-x64", "pi-env.exe"),
		);
	});

	it("is only the variable's when it is set: neither a checkout's build nor the installed package's answers", async () => {
		const named = await binWith("named", []);
		const checkout = await targetWith(["release", "debug"]);
		const installed = await binWith("installed", [LINUX]);
		assert.equal(
			daemonsOf({ named, checkout, installed, system: LINUX }).local,
			undefined,
			"the variable is the only place",
		);
	});

	it("is a regular file, through valid links: a directory in its place or a broken link is none", async () => {
		const installed = join(dir, "installed");
		await mkdir(join(installed, "pi-env-linux-arm64", "pi-env"), { recursive: true });
		const checkout = join(dir, "target");
		await mkdir(join(checkout, "release", "pi-env"), { recursive: true });
		assert.equal(
			daemonsOf({ named: undefined, checkout, installed, system: LINUX }).local,
			undefined,
			"a directory is no daemon",
		);
		const named = join(dir, "named");
		await mkdir(join(named, "pi-env-linux-arm64"), { recursive: true });
		await symlink(join(dir, "nowhere"), join(named, "pi-env-linux-arm64", "pi-env"));
		assert.equal(daemonsOf({ named, checkout, installed, system: LINUX }).local, undefined, "a broken link is none");
		await writeFile(join(dir, "nowhere"), "");
		assert.equal(
			daemonsOf({ named, checkout, installed, system: LINUX }).local,
			join(named, "pi-env-linux-arm64", "pi-env"),
			"a valid link to a file is taken",
		);
	});

	it("is none where no place has it, and on a system pi-env ships none for", async () => {
		const installed = await binWith("installed", [LINUX]);
		assert.equal(
			daemonsOf({ named: undefined, checkout: undefined, installed: undefined, system: LINUX }).local,
			undefined,
		);
		assert.equal(daemonsOf({ named: undefined, checkout: undefined, installed, system: undefined }).local, undefined);
		assert.equal(systemOf("freebsd", "x64"), undefined);
		assert.equal(systemOf("linux", "ia32"), undefined);
		assert.deepEqual(systemOf("win32", "arm64"), { platform: "windows", arch: "arm64" });
	});

	it("refuses a variable that names no directory, an empty one, also on a system pi-env ships none for", async () => {
		await writeFile(join(dir, "file"), "");
		for (const named of [join(dir, "missing"), join(dir, "file"), ""]) {
			for (const system of [LINUX, undefined]) {
				assert.throws(
					() => daemonsOf({ named, checkout: undefined, installed: undefined, system }),
					/PI_ROAM_PI_ENV_DAEMONS names no directory/,
					"a variable naming no directory throws",
				);
			}
		}
	});
});

describe("another system's daemon", () => {
	const DARWIN: System = { platform: "darwin", arch: "x64" };

	it("is the variable's directory's entry alone when it is set", async () => {
		const named = await binWith("named", [DARWIN]);
		const installed = await binWith("installed", [DARWIN, LINUX]);
		const daemons = daemonsOf({ named, checkout: undefined, installed, system: LINUX });
		assert.equal(daemons.for(DARWIN), join(named, "pi-env-darwin-x64", "pi-env"), "the variable's directory");
		assert.equal(daemons.for(LINUX), undefined, "set, the variable's directory is the only place");
	});

	it("is the installed bin's, a checkout's build only for this machine's system", async () => {
		const checkout = await targetWith(["debug"]);
		const installed = await binWith("installed", [DARWIN]);
		const daemons = daemonsOf({ named: undefined, checkout, installed, system: LINUX });
		assert.equal(
			daemons.for(DARWIN),
			join(installed, "pi-env-darwin-x64", "pi-env"),
			"a checkout build for another system",
		);
		assert.equal(daemons.for(LINUX), join(checkout, "debug", "pi-env"), "this machine's: the checkout's build");
		assert.equal(daemons.for({ platform: "windows", arch: "arm64" }), undefined, "none where no place has it");
	});
});
