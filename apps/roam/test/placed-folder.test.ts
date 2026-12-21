// `placedFolder` (`src/placed-folder.ts`, `/v1/server`): a typed path as this machine spells the folder it names,
// through its environment (`NodeExecutionEnv`, This device's): `.`, `..`, doubled and trailing separators gone, a link
// resolved to its target, the names as the disk keeps them (CJK and an ideographic space as they are, never
// normalized); a missing folder, a file and a relative path refused. Per system, what only that system decides: on
// Linux NFC and NFD names, and full-width and ASCII ones, are distinct folders, both kept as they are; on macOS a typed
// NFC name and a typed case place as the disk's (its NFD, its case); on Windows `/` and the case place as the disk's,
// the temporary folder's 8.3 name as its long one, Greek case by NTFS's table (`ΑΛΦΑ` as the `αλφα` on disk; its table
// maps no final `ς` to `Σ`), and `ß` and `ẞ` stay two folders. On any system, a Windows machine's spelling through its
// environment (a stand-in resolving by `path.win32`, as a remote Windows machine answers): `/` and `.` gone, the drive's
// letter as it answers, so a session default's folder typed so in a file is stored as the machine spells it.

import assert from "node:assert/strict";
import { mkdir, mkdtemp, readdir, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, win32 } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, isFullPath } from "@earendil-works/pi-roam/v1";
import { NodeExecutionEnv, placedFolder } from "@earendil-works/pi-roam/v1/server";

/** The test's own folder, as this machine spells it. */
let root: string;
let env: NodeExecutionEnv;

beforeEach(async () => {
	root = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-placed-")));
	env = new NodeExecutionEnv({ cwd: root });
});

afterEach(() => rm(root, { recursive: true, force: true }));

/** `path` placed: the folder's spelling, or the refusal's code. */
async function placed(path: string): Promise<string> {
	const answer = await placedFolder(env, path, context);
	return answer.ok ? answer.value : `refused ${answer.error.code}`;
}

/** Makes folder `names` below the root; its full path. */
async function folder(...names: string[]): Promise<string> {
	const path = join(root, ...names);
	await mkdir(path, { recursive: true });
	return path;
}

const WINDOWS = process.platform === "win32";
const MACOS = process.platform === "darwin";
const LINUX = process.platform === "linux";

describe("a typed path, placed", () => {
	it("is the folder as the machine joins it: `.`, `..`, doubled and trailing separators gone", async () => {
		const work = await folder("work", "p4");
		assert.equal(await placed(`${root}/work/./p4/`), work);
		assert.equal(await placed(`${root}//work/x/../p4`), work);
		assert.equal(await placed(work), work);
	});

	it("is a link's target, so a link to a folder and the folder place alike", async () => {
		const target = await folder("target");
		await symlink(target, join(root, "link"), "dir");
		assert.equal(await placed(join(root, "link")), target, "a link places as its target");
	});

	it("keeps CJK names and an ideographic space as the disk does", async () => {
		const notes = await folder("文書", "議事録　12月");
		assert.equal(await placed(notes), notes);
	});

	it("refuses a missing folder, a file, and a path that is not full", async () => {
		assert.equal(await placed(join(root, "missing")), "refused not_found", "a missing folder refused");
		await writeFile(join(root, "file.txt"), "x");
		assert.equal(await placed(join(root, "file.txt")), "refused not_directory", "a file refused");
		assert.equal(await placed("relative/path"), "refused invalid", "a relative path refused");
		assert.equal(isFullPath("relative/path"), false);
	});

	it("refuses what a machine answers that is no full path (a machine's bug, never a placed folder)", async () => {
		// A stand-in machine whose realpath answers a relative path.
		const odd = {
			canonicalPath: async () => ({ ok: true, value: "relative" }),
			fileInfo: async () => ({ ok: true, value: { kind: "directory" } }),
		} as unknown as NodeExecutionEnv;
		const answer = await placedFolder(odd, "/x", context);
		assert.equal(
			answer.ok ? answer.value : answer.error.code,
			"invalid",
			"a machine's answer that is no full path refused",
		);
	});

	it("refuses a folder longer than `FolderPath` takes: a short link may name a long one", async () => {
		// Astra A, round 1: the mint checked the pattern alone, so a long target was a `FolderPath` its schema refuses.
		const long = {
			canonicalPath: async () => ({ ok: true, value: `C:\\${"folder\\".repeat(700)}` }),
			fileInfo: async () => ({ ok: true, value: { kind: "directory" } }),
		} as unknown as NodeExecutionEnv;
		const answer = await placedFolder(long, "C:/link", context);
		assert.ok(!answer.ok && answer.error.code === "invalid", "refused");
		assert.match(answer.error.message, /at most 4096/);
	});
});

describe("a Windows machine's spelling, through its environment", () => {
	it("is the folder as the machine answers it: `/` as `\\`, `.` gone, the drive as it spells it", async () => {
		// A stand-in Windows machine: its realpath resolves by Windows' rules, the drive's letter upper case.
		const windows = {
			canonicalPath: async (path: string) => {
				const resolved = win32.resolve(path);
				return { ok: true, value: `${resolved[0]!.toUpperCase()}${resolved.slice(1)}` };
			},
			fileInfo: async () => ({ ok: true, value: { kind: "directory" } }),
		} as unknown as NodeExecutionEnv;
		const answer = await placedFolder(windows, "c:/Users/Ana/./Code/", context);
		assert.equal(answer.ok ? answer.value : answer.error.code, "C:\\Users\\Ana\\Code");
	});
});

describe("by the system's own rules", () => {
	const linux = { skip: !LINUX && "Linux's file systems: names are bytes" };
	it("on Linux: NFC and NFD names, full-width and ASCII ones, are distinct folders, each kept", linux, async () => {
		const nfc = await folder("한글".normalize("NFC"));
		const nfd = await folder("한글".normalize("NFD"));
		assert.notEqual(nfc, nfd);
		assert.equal(await placed(nfc), nfc);
		assert.equal(await placed(nfd), nfd);
		const wide = await folder("Ａ");
		const ascii = await folder("A");
		assert.deepEqual([await placed(wide), await placed(ascii)], [wide, ascii]);
	});

	const macos = { skip: !MACOS && "macOS's file systems: a name's case and Unicode form are the disk's" };
	it("on macOS: a typed NFC name and a typed case place as the disk's", macos, async () => {
		// Made in NFD, as a Mac keeps a name typed in Finder; typed back in NFC, as a page or a model writes it.
		await folder("が".normalize("NFD"));
		// The name exactly as the disk keeps it, read from its folder: the placed path must be it, never a normalized one.
		const onDisk = (await readdir(root)).find((name) => name.normalize("NFC") === "が");
		assert.ok(onDisk !== undefined);
		assert.equal(await placed(join(root, "が".normalize("NFC"))), join(root, onDisk));
		const code = await folder("code");
		assert.equal(await placed(join(root, "CODE")), code);
	});

	const windows = { skip: !WINDOWS && "Windows' file systems: case by NTFS's table, `/` and 8.3 names" };
	it("on Windows: `/` and the case place as the disk's, an 8.3 name as its long one", windows, async () => {
		const work = await folder("Work");
		assert.equal(await placed(`${root.replaceAll("\\", "/")}/WORK/`), work);
		// The temporary folder as Windows hands it out (`RUNNER~1` on a runner), placed by its long name.
		const short = await mkdtemp(join(tmpdir(), "pi-roam-short-"));
		assert.equal(await placed(short), await realpath(short));
		await rm(short, { recursive: true, force: true });
	});

	it(
		"on Windows: Greek case by NTFS's table (`α` is `Α`, a final `ς` no `Σ`), and `ß` and `ẞ` two folders",
		windows,
		async () => {
			const alpha = await folder("αλφα");
			assert.equal(await placed(join(root, "ΑΛΦΑ")), alpha);
			// NTFS's table maps no final sigma (seen on a Windows runner): `οδος` typed `ΟΔΟΣ` names no folder there.
			await folder("οδος");
			assert.equal(await placed(join(root, "ΟΔΟΣ")), "refused not_found");
			const lower = await folder("ß");
			const upper = await folder("ẞ");
			assert.notEqual(await placed(lower), await placed(upper));
		},
	);
});
