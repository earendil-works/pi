// The archives of the command-line install's pieces (`scripts/tar-gz.ts`): the same entries give the same bytes, in
// any order and at any time, and the system's `tar` unpacks them with their modes, links and long paths.

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmod, lstat, mkdir, mkdtemp, readFile, readlink, realpath, rm, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it, type TestContext } from "node:test";
import { type TarEntry, writeTarGz } from "../scripts/tar-gz.ts";

/** A folder of test `t`'s own, removed after it. */
async function tempDir(t: TestContext): Promise<string> {
	const dir = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-tar-")));
	t.after(() => rm(dir, { recursive: true, force: true }));
	return dir;
}

/** A path longer than ustar's 100-byte name, splittable into its prefix and name. */
const SPLIT = `${"a".repeat(60)}/${"b".repeat(60)}/file.txt`;

/** A path no ustar header can hold: one segment longer than 100 bytes. */
const LONG = `deep/${"c".repeat(120)}.txt`;

/** Entries of every kind with the sources written into `dir`. */
async function entries(dir: string): Promise<TarEntry[]> {
	await writeFile(join(dir, "tool"), "#!/bin/sh\necho hi\n");
	await writeFile(join(dir, "text"), "text\n");
	return [
		{ kind: "folder", path: "bin" },
		{ kind: "file", path: "bin/tool", source: join(dir, "tool"), executable: true },
		{ kind: "file", path: "readme.txt", source: join(dir, "text"), executable: false },
		{ kind: "file", path: SPLIT, source: join(dir, "text"), executable: false },
		{ kind: "file", path: LONG, source: join(dir, "text"), executable: false },
		{ kind: "link", path: "bin/other", target: "../../elsewhere/tool" },
		{ kind: "link", path: "far", target: `../${"d".repeat(120)}` },
	];
}

describe("a piece's archive", () => {
	it("has the same bytes for the same entries, whatever their order, the sources' times and modes", async (t) => {
		const dir = await tempDir(t);
		const given = await entries(dir);
		const first = await writeTarGz(join(dir, "first.tar.gz"), given);
		await utimes(join(dir, "text"), new Date(2001, 0, 1), new Date(2001, 0, 1));
		await chmod(join(dir, "tool"), 0o700);
		const second = await writeTarGz(join(dir, "second.tar.gz"), [...given].reverse());
		assert.deepEqual(first, second);
		const bytes = await readFile(join(dir, "first.tar.gz"));
		assert.equal(first.size, bytes.length);
		assert.equal(first.sha256, createHash("sha256").update(bytes).digest("hex"));
		assert.deepEqual(await readFile(join(dir, "second.tar.gz")), bytes);
	});

	it("unpacks with the system's tar: modes 755 and 644, links as written, long paths whole", async (t) => {
		const dir = await tempDir(t);
		await writeTarGz(join(dir, "piece.tar.gz"), await entries(dir));
		const out = join(dir, "out");
		await mkdir(out);
		execFileSync("tar", ["-xzf", join(dir, "piece.tar.gz"), "-C", out], { timeout: 30_000 });
		const listed = execFileSync("tar", ["-tzf", join(dir, "piece.tar.gz")], { encoding: "utf8", timeout: 30_000 });
		assert.deepEqual(
			listed.trim().split("\n"),
			["bin/", "bin/other", "bin/tool", LONG, SPLIT, "far", "readme.txt"].sort((a, b) =>
				Buffer.compare(Buffer.from(a), Buffer.from(b)),
			),
		);
		assert.equal((await lstat(join(out, "bin"))).mode & 0o777, 0o755);
		assert.equal((await lstat(join(out, "bin", "tool"))).mode & 0o777, 0o755);
		assert.equal((await lstat(join(out, "readme.txt"))).mode & 0o777, 0o644);
		assert.equal(await readFile(join(out, "bin", "tool"), "utf8"), "#!/bin/sh\necho hi\n");
		assert.equal(await readFile(join(out, SPLIT), "utf8"), "text\n");
		assert.equal(await readFile(join(out, LONG), "utf8"), "text\n");
		assert.equal(await readlink(join(out, "bin", "other")), "../../elsewhere/tool");
		assert.equal(await readlink(join(out, "far")), `../${"d".repeat(120)}`);
	});

	it("is not written when the check refuses a file", async (t) => {
		const dir = await tempDir(t);
		await assert.rejects(
			writeTarGz(join(dir, "piece.tar.gz"), await entries(dir), (entry) => {
				if (entry.path === "bin/tool") throw new Error("refused");
			}),
			/refused/,
		);
		await assert.rejects(lstat(join(dir, "piece.tar.gz")), { code: "ENOENT" });
	});
});
