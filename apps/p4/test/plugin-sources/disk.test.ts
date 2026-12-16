// Plugin sources on disk (`src/plugin-sources/disk.ts`): a link published in one rename, only reserved links removed
// and never their targets, the root converged to the wanted links, copies' records checked at their boundary, and the
// sweep deleting only owned copies no link points at.

import assert from "node:assert/strict";
import { lstat, mkdir, mkdtemp, readdir, readFile, readlink, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, it } from "node:test";
import { BACKGROUND_CONTEXT, type PluginSourceKey } from "@earendil-works/p4/v1";
import {
	COPY_MARK,
	type CopyRecord,
	convergeLinks,
	copyPackage,
	copyState,
	linkTarget,
	publishLink,
	removeLink,
	sweepCopies,
	writeCopyRecord,
} from "../../src/plugin-sources/disk.ts";
import { symlinkName } from "../../src/plugin-sources/source.ts";

const made: string[] = [];
after(async () => {
	for (const dir of made) await rm(dir, { recursive: true, force: true });
});

/** A new temporary folder with `root/` and `copies/` (real paths). */
async function place(): Promise<{ readonly root: string; readonly copies: string; readonly base: string }> {
	const base = await realpath(await mkdtemp(join(tmpdir(), "p4-disk-")));
	made.push(base);
	await mkdir(join(base, "root"));
	await mkdir(join(base, "copies"));
	return { base, root: join(base, "root"), copies: join(base, "copies") };
}

const POLLS = symlinkName("npm:@acme/polls" as PluginSourceKey);
const SUITE = symlinkName("git:github.com/acme/suite" as PluginSourceKey);

/** A record of a copy of `@acme/polls`. */
const RECORD: CopyRecord = {
	source: "npm:@acme/polls" as PluginSourceKey,
	request: "npm:@acme/polls",
	artifact: { kind: "npm", name: "@acme/polls", version: "1.2.0" },
	deps: "none",
	provisional: false,
	loadFailed: false,
};

/** Makes copy `id`: marked, with its package, and its record unless `complete` is false. */
async function copy(copies: string, id: string, complete = true): Promise<string> {
	await mkdir(copyPackage(copies, id), { recursive: true });
	await writeFile(join(copies, id, COPY_MARK), "{}");
	if (complete) await writeCopyRecord(copies, id, RECORD);
	return copyPackage(copies, id);
}

describe("links", () => {
	it("publishes a link and replaces it in one rename, leaving no temporary link", async () => {
		const { root, copies } = await place();
		const one = await copy(copies, "one");
		const two = await copy(copies, "two");
		await publishLink(root, POLLS, one);
		assert.equal(await linkTarget(root, POLLS), one);
		await publishLink(root, POLLS, two);
		assert.equal(await linkTarget(root, POLLS), two);
		assert.deepEqual(await readdir(root), [POLLS]);
	});

	it("removes only a reserved link, never its target", async () => {
		const { root, base } = await place();
		const folder = join(base, "my-plugin");
		await mkdir(folder);
		await writeFile(join(folder, "keep.txt"), "mine");
		const link = symlinkName(`dir:${folder}` as PluginSourceKey);
		await symlink(folder, join(root, link));
		await removeLink(root, link);
		assert.deepEqual(await readdir(root), []);
		assert.equal(await readFile(join(folder, "keep.txt"), "utf8"), "mine");
		await assert.rejects(removeLink(root, "notes"), /no source link's name/);
	});
});

describe("convergeLinks", () => {
	it("makes, corrects and removes reserved links; temporary links removed; other entries left alone", async () => {
		const { root, copies } = await place();
		const one = await copy(copies, "one");
		const two = await copy(copies, "two");
		const old = symlinkName("npm:old" as PluginSourceKey);
		await symlink(one, join(root, POLLS));
		await symlink(one, join(root, old));
		await symlink(one, join(root, `.${SUITE}.123.tmp`));
		await mkdir(join(root, "notes"));
		const changed = await convergeLinks(
			root,
			new Map([
				[POLLS, two],
				[SUITE, one],
			]),
			BACKGROUND_CONTEXT,
		);
		assert.deepEqual([...changed].sort(), [old, POLLS, SUITE].sort());
		assert.deepEqual((await readdir(root)).sort(), ["notes", POLLS, SUITE].sort());
		assert.equal(await readlink(join(root, POLLS)), two);
		assert.equal(await linkTarget(root, SUITE), one);
		assert.equal((await lstat(join(root, "notes"))).isDirectory(), true);
		assert.deepEqual(
			await convergeLinks(
				root,
				new Map([
					[POLLS, two],
					[SUITE, one],
				]),
				BACKGROUND_CONTEXT,
			),
			[],
		);
	});
});

describe("copies", () => {
	it("tells a complete copy, an interrupted one and a folder not p4's apart; a bad record is incomplete", async () => {
		const { copies } = await place();
		await copy(copies, "done");
		await copy(copies, "cut", false);
		await mkdir(join(copies, "other"));
		await copy(copies, "bad", false);
		await writeFile(join(copies, "bad", "copy.json"), JSON.stringify({ ...RECORD, deps: "maybe" }));
		assert.deepEqual(await copyState(copies, "done"), { kind: "complete", record: RECORD });
		assert.deepEqual(await copyState(copies, "cut"), { kind: "incomplete" });
		assert.deepEqual(await copyState(copies, "other"), { kind: "none" });
		assert.deepEqual(await copyState(copies, "bad"), { kind: "incomplete" });
	});

	it("the sweep deletes owned copies no link points at (interrupted ones too), keeps linked, kept and foreign ones", async () => {
		const { root, copies } = await place();
		await publishLink(root, POLLS, await copy(copies, "linked"));
		await copy(copies, "replaced");
		await copy(copies, "cut", false);
		await copy(copies, "staging");
		await mkdir(join(copies, "foreign"));
		const swept = await sweepCopies(root, copies, new Set(["staging"]), BACKGROUND_CONTEXT);
		assert.deepEqual([...swept.removed].sort(), ["cut", "replaced"]);
		assert.deepEqual(swept.deferred, []);
		assert.deepEqual((await readdir(copies)).sort(), ["foreign", "linked", "staging"]);
	});
});
