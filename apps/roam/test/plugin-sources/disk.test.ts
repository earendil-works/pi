// Plugin sources on disk (`src/plugin-sources/disk.ts`): a link published in one rename, only reserved links removed
// and never their targets, never anything that is no link; the root converged to the wanted links, copies' records
// checked at their boundary (a copy holds a record's artifact only whole and exactly), and the sweep deleting only owned
// copies no link points at, and nothing without the whole inventory.

import assert from "node:assert/strict";
import { lstat, mkdir, mkdtemp, readdir, readFile, readlink, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, it } from "node:test";
import { BACKGROUND_CONTEXT, type PluginSourceKey } from "@earendil-works/pi-roam/v1";
import {
	COPY_MARK,
	type CopyRecord,
	convergeLinks,
	copyHolds,
	copyPackage,
	copyState,
	LinkOccupied,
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
	const base = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-disk-")));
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

	it("never replaces or removes something at a link's name that is no link", async () => {
		const { root, copies } = await place();
		await writeFile(join(root, POLLS), "not Pi Roam's");
		await assert.rejects(
			publishLink(root, POLLS, await copy(copies, "one")),
			LinkOccupied,
			"a non-link is never replaced",
		);
		await removeLink(root, POLLS);
		assert.equal(await readFile(join(root, POLLS), "utf8"), "not Pi Roam's");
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
		const { changed, occupied } = await convergeLinks(
			root,
			new Map([
				[POLLS, two],
				[SUITE, one],
			]),
			BACKGROUND_CONTEXT,
		);
		assert.deepEqual([...changed].sort(), [old, POLLS, SUITE].sort());
		assert.deepEqual(occupied, []);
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
			{ changed: [], occupied: [] },
		);
	});

	it("leaves something at a wanted link's name that is no link, answered as occupied", async () => {
		const { root, copies } = await place();
		await mkdir(join(root, POLLS));
		const converged = await convergeLinks(root, new Map([[POLLS, await copy(copies, "one")]]), BACKGROUND_CONTEXT);
		assert.deepEqual(converged, { changed: [], occupied: [POLLS] });
		assert.equal((await lstat(join(root, POLLS))).isDirectory(), true);
	});
});

describe("copies", () => {
	it("tells a complete copy, an interrupted one and a folder not Pi Roam's apart; a bad record is incomplete", async () => {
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

	it("a copy whose repository is gone is incomplete, its record whole or not", async () => {
		const { copies } = await place();
		await rm(await copy(copies, "gone"), { recursive: true });
		assert.deepEqual(await copyState(copies, "gone"), { kind: "incomplete" });
	});

	it("a copy holds a record's artifact only as its source's exact artifact, its dependencies installed", async () => {
		const { copies } = await place();
		await copy(copies, "bare");
		await copy(copies, "ready");
		await writeCopyRecord(copies, "ready", { ...RECORD, deps: "installed" });
		const { source, artifact } = RECORD;
		assert.equal(await copyHolds(copies, "bare", source, artifact), false, "dependencies not installed");
		assert.equal(await copyHolds(copies, "ready", source, artifact), true);
		assert.equal(await copyHolds(copies, "ready", "npm:@acme/other" as PluginSourceKey, artifact), false);
		const other = { kind: "npm", name: "@acme/polls", version: "1.3.0" } as const;
		assert.equal(await copyHolds(copies, "ready", source, other), false);
	});

	it("the sweep deletes owned copies no link points at (interrupted ones too), keeps linked, kept and foreign ones", async () => {
		const { root, copies } = await place();
		await publishLink(root, POLLS, await copy(copies, "linked"));
		await copy(copies, "replaced");
		await copy(copies, "cut", false);
		await copy(copies, "staging");
		await mkdir(join(copies, "foreign"));
		const swept = await sweepCopies(root, copies, (id) => id === "staging", BACKGROUND_CONTEXT);
		assert.deepEqual([...swept.removed].sort(), ["cut", "replaced"]);
		assert.deepEqual(swept.deferred, []);
		assert.deepEqual((await readdir(copies)).sort(), ["foreign", "linked", "staging"]);
	});
});

describe("the sweep's inventory", () => {
	it("deletes nothing when a folder it must list can't be listed", async () => {
		const { root, copies, base } = await place();
		await publishLink(root, POLLS, await copy(copies, "linked"));
		await copy(copies, "replaced");
		// A file where the links root should be: listing it fails (ENOTDIR), so which copies are linked is unknown.
		const unreadable = join(base, "unreadable");
		await writeFile(unreadable, "");
		await assert.rejects(
			sweepCopies(unreadable, copies, () => false, BACKGROUND_CONTEXT),
			/ENOTDIR/,
			"the sweep refuses an incomplete inventory",
		);
		assert.deepEqual((await readdir(copies)).sort(), ["linked", "replaced"]);
	});
});
