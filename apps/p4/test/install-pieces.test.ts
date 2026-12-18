// The pieces of the command-line install (`scripts/install-pieces.ts`): the manifest laid out as the `sh` installer
// reads it, the Node pins it reads from the Mac app's scripts, where each system's pi-env daemon is and which version it
// says, and what the Pi Roam piece takes from a release's `node_modules`, leaves out, refuses and adds.

import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it, type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import {
	DAEMON_SYSTEMS,
	daemonPath,
	daemonVersion,
	type Manifest,
	manifestText,
	NODE_PLATFORMS,
	nodePins,
	piRoamEntries,
	piRoamFileCheck,
} from "../scripts/install-pieces.ts";
import type { TarEntry } from "../scripts/tar-gz.ts";

const MAC_PINS = fileURLToPath(new URL("../../p4-mac/scripts/pins/", import.meta.url));

/** A folder of test `t`'s own, removed after it. */
async function tempDir(t: TestContext): Promise<string> {
	const dir = await realpath(await mkdtemp(join(tmpdir(), "p4-pieces-")));
	t.after(() => rm(dir, { recursive: true, force: true }));
	return dir;
}

/** A piece named `file` with a fixed hash and size. */
const piece = (file: string, size: number) => ({ file, sha256: "ab".repeat(32), size });

const MANIFEST: Manifest = {
	build: "202612140837",
	sha: "0123456789abcdef0123456789abcdef01234567",
	node: "v26.13.1",
	piEnv: "1.9.0",
	pieces: {
		"pi-roam": piece("pi-roam-202612140837.tar.gz", 31457280),
		node: {
			"linux-x64": piece("node-v26.13.1-esbuild-0.28.2-linux-x64.tar.gz", 2),
			"darwin-arm64": piece("node-v26.13.1-esbuild-0.28.2-darwin-arm64.tar.gz", 1),
		},
		piEnv: { "linux-x64": piece("pi-env-1.9.0-linux-x64.tar.gz", 3) },
	},
};

describe("the manifest", () => {
	it("is laid out as docs/install.md gives it: tabs, a piece on one line, its keys in order, systems sorted", () => {
		const hash = "ab".repeat(32);
		assert.equal(
			manifestText(MANIFEST),
			[
				"{",
				'\t"format": 2,',
				'\t"build": "202612140837",',
				'\t"sha": "0123456789abcdef0123456789abcdef01234567",',
				'\t"node": "v26.13.1",',
				'\t"piEnv": "1.9.0",',
				'\t"pieces": {',
				`\t\t"pi-roam": { "file": "pi-roam-202612140837.tar.gz", "sha256": "${hash}", "size": 31457280 },`,
				'\t\t"node": {',
				`\t\t\t"darwin-arm64": { "file": "node-v26.13.1-esbuild-0.28.2-darwin-arm64.tar.gz", "sha256": "${hash}", "size": 1 },`,
				`\t\t\t"linux-x64": { "file": "node-v26.13.1-esbuild-0.28.2-linux-x64.tar.gz", "sha256": "${hash}", "size": 2 }`,
				"\t\t},",
				'\t\t"piEnv": {',
				`\t\t\t"linux-x64": { "file": "pi-env-1.9.0-linux-x64.tar.gz", "sha256": "${hash}", "size": 3 }`,
				"\t\t}",
				"\t}",
				"}",
				"",
			].join("\n"),
		);
	});

	it("parses as JSON to what it was written from, with format 2", () => {
		assert.deepEqual(JSON.parse(manifestText(MANIFEST)), { format: 2, ...MANIFEST });
	});
});

describe("the pins", () => {
	it("reads every pinned platform's hashes from pins.env, darwin-arm64's unsuffixed, Windows' too", async () => {
		const text = await readFile(join(MAC_PINS, "pins.env"), "utf8");
		const pins = nodePins(text);
		assert.equal(pins.version, /^NODE_VERSION=(.*)$/m.exec(text)?.[1]);
		assert.deepEqual(Object.keys(pins.hashes), [...NODE_PLATFORMS, "windows-x64", "windows-arm64"]);
		assert.deepEqual(NODE_PLATFORMS, ["darwin-arm64", "darwin-x64", "linux-x64", "linux-arm64"]);
		assert.equal(pins.hashes["darwin-arm64"].archive, /^NODE_ARCHIVE_SHA256=(.*)$/m.exec(text)?.[1]);
		assert.equal(pins.hashes["linux-x64"].binary, /^NODE_BINARY_SHA256_LINUX_X64=(.*)$/m.exec(text)?.[1]);
		assert.equal(pins.hashes["windows-arm64"].archive, /^NODE_ARCHIVE_SHA256_WINDOWS_ARM64=(.*)$/m.exec(text)?.[1]);
		for (const { archive, binary } of Object.values(pins.hashes)) {
			assert.match(archive, /^[0-9a-f]{64}$/);
			assert.match(binary, /^[0-9a-f]{64}$/);
		}
	});

	it("refuses a pins.env without a platform's hash", () => {
		assert.throws(
			() => nodePins("NODE_VERSION=v1\nNODE_ARCHIVE_SHA256=a\nNODE_BINARY_SHA256=b\n"),
			/pins.env has no NODE_ARCHIVE_SHA256_DARWIN_X64/,
		);
	});

	it("finds each system's daemon in pi-env's bin/ layout, and reads the version a daemon prints", () => {
		assert.deepEqual(DAEMON_SYSTEMS.map(daemonPath), [
			"pi-env-android-arm64/pi-env",
			"pi-env-android-x64/pi-env",
			"pi-env-darwin-arm64/pi-env",
			"pi-env-darwin-x64/pi-env",
			"pi-env-linux-arm64/pi-env",
			"pi-env-linux-x64/pi-env",
			"pi-env-windows-arm64/pi-env.exe",
			"pi-env-windows-x64/pi-env.exe",
		]);
		assert.equal(daemonVersion("pi-env 1.10.0-build.202612181130\n"), "1.10.0-build.202612181130");
		assert.throws(() => daemonVersion("something else\n"), /--version printed/);
	});
});

/** A release's `node_modules` in `dir` with what the Pi Roam piece takes and what it leaves out. */
async function nodeModules(dir: string): Promise<string> {
	const modules = join(dir, "node_modules");
	const files: Record<string, string> = {
		".package-lock.json": "{}",
		"@earendil-works/p4/package.json": "{}",
		"@earendil-works/p4/dist/pi-roam.js": "#!/usr/bin/env node\n",
		"@earendil-works/pi-env/package.json": "{}",
		"@earendil-works/pi-env/bin/pi-env-linux-x64/pi-env": "\x7fELF",
		"@esbuild/darwin-arm64/bin/esbuild": "\xcf\xfa\xed\xfe",
		"@esbuild/darwin-arm64/package.json": "{}",
		"esbuild/package.json": "{}",
		"marked/bin/marked.js": "",
	};
	for (const [path, text] of Object.entries(files)) {
		await mkdir(join(modules, path, ".."), { recursive: true });
		await writeFile(join(modules, path), text, { mode: path.endsWith(".js") ? 0o755 : 0o644 });
	}
	await mkdir(join(modules, ".bin"));
	await symlink("../marked/bin/marked.js", join(modules, ".bin", "marked"));
	await mkdir(join(modules, "esbuild", "node_modules", ".bin"), { recursive: true });
	await symlink("../../bin/esbuild", join(modules, "esbuild", "node_modules", ".bin", "esbuild"));
	return modules;
}

describe("the Pi Roam piece", () => {
	it("takes the release's node_modules but npm's links and lock, pi-env's bin/ and @esbuild/, and adds the launcher and the links", async (t) => {
		const dir = await tempDir(t);
		const modules = await nodeModules(dir);
		const esbuild = new Map(NODE_PLATFORMS.map((platform) => [platform, join(dir, "esbuild", platform)] as const));
		const entries = await piRoamEntries(modules, join(dir, "launcher"), esbuild);
		const shown = (entry: TarEntry): string => {
			switch (entry.kind) {
				case "folder":
					return `${entry.path}/`;
				case "file":
					return `${entry.path} ${entry.executable ? "755" : "644"} ${entry.source}`;
				case "link":
					return `${entry.path} -> ${entry.target}`;
			}
		};
		const esbuildEntries = NODE_PLATFORMS.flatMap((platform) => [
			`node_modules/@esbuild/${platform}/`,
			`node_modules/@esbuild/${platform}/package.json 644 ${join(dir, "esbuild", platform, "package.json")}`,
			`node_modules/@esbuild/${platform}/bin/`,
			`node_modules/@esbuild/${platform}/bin/esbuild -> ../../../../node/bin/esbuild`,
		]);
		assert.deepEqual(entries.map(shown), [
			"bin/",
			`bin/pi-roam 755 ${join(dir, "launcher")}`,
			"node_modules/",
			"node_modules/@earendil-works/",
			"node_modules/@earendil-works/p4/",
			"node_modules/@earendil-works/p4/dist/",
			`node_modules/@earendil-works/p4/dist/pi-roam.js 755 ${join(modules, "@earendil-works/p4/dist/pi-roam.js")}`,
			`node_modules/@earendil-works/p4/package.json 644 ${join(modules, "@earendil-works/p4/package.json")}`,
			"node_modules/@earendil-works/pi-env/",
			`node_modules/@earendil-works/pi-env/package.json 644 ${join(modules, "@earendil-works/pi-env/package.json")}`,
			"node_modules/esbuild/",
			"node_modules/esbuild/node_modules/",
			`node_modules/esbuild/package.json 644 ${join(modules, "esbuild/package.json")}`,
			"node_modules/marked/",
			"node_modules/marked/bin/",
			`node_modules/marked/bin/marked.js 755 ${join(modules, "marked/bin/marked.js")}`,
			"node_modules/@earendil-works/pi-env/bin -> ../../../pi-env",
			"node_modules/@esbuild/",
			...esbuildEntries,
		]);
	});

	it("refuses a link npm made elsewhere than .bin", async (t) => {
		const dir = await tempDir(t);
		const modules = await nodeModules(dir);
		await symlink("../marked", join(modules, "linked"));
		await assert.rejects(piRoamEntries(modules, join(dir, "launcher"), new Map()), /linked is a link/);
	});

	it("refuses a native file of any platform and a file naming the release's folder, and takes the rest", () => {
		const check = piRoamFileCheck(["/tmp/p4-pieces-x/release"]);
		const file = (path: string): TarEntry => ({ kind: "file", path, source: "", executable: false });
		const native = ["7f454c46", "cffaedfe", "cafebabe", "4d5a9000"].map((hex) => Buffer.from(hex, "hex"));
		for (const bytes of native) assert.throws(() => check(file("x"), bytes), /native file/);
		assert.throws(() => check(file("addon.node"), Buffer.from("text")), /native file/);
		assert.throws(() => check(file("a.json"), Buffer.from('{"x":"file:/tmp/p4-pieces-x/release/t.tgz"}')), /names/);
		check(file("pi-roam.js"), Buffer.from("#!/usr/bin/env node\n"));
		check(file("image.wasm"), Buffer.from("\0asm"));
	});
});
