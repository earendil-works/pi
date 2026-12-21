// One config source's chain (`src/config/walk.ts`): walked from `/` through links as Nix lays them (an intermediate
// folder link, a relative target with `..`), read without following a link and matched to the walk; a missing ordinary
// component is absence, a dangling link or a loop unreadable; a write during the read or a link re-pointed between the
// walk and the read is unstable; a recheck sees a re-point.

import assert from "node:assert/strict";
import { appendFile, lstat, mkdir, mkdtemp, realpath, rm, symlink, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import type { Owners } from "../../src/config/places.ts";
import { type ConfigIo, NODE_IO, readLeaf, unchanged, walk } from "../../src/config/walk.ts";

// Windows has no uid: the module still loads there (its cases that need one skip).
const RULES: Owners = { kind: "posix", owners: [process.getuid?.() ?? -1, 0], groups: [process.getgid?.() ?? -1, 0] };

let root: string;

before(async () => {
	root = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-walk-")));
	// A Nix-like layout: /etc/pi/pi.json -> /etc/static/pi/pi.json, /etc/static -> the store's etc, its pi.json a link
	// into the store, relative with `..`.
	await mkdir(join(root, "store", "h-etc", "etc", "pi"), { recursive: true });
	await writeFile(join(root, "store", "f-pi.json"), '{ "kinds": {} }');
	await symlink("../../../f-pi.json", join(root, "store", "h-etc", "etc", "pi", "pi.json"));
	await mkdir(join(root, "etc", "pi"), { recursive: true });
	await symlink(join(root, "store", "h-etc", "etc"), join(root, "etc", "static"));
	await symlink(join(root, "etc", "static", "pi", "pi.json"), join(root, "etc", "pi", "pi.json"));
});

after(() => rm(root, { recursive: true, force: true }));

describe("a config source's chain", () => {
	// Astra, code review: a backslash split every name, so a legal POSIX file name was never found.
	it(
		"takes a backslash as part of a name on POSIX",
		{ skip: process.platform === "win32" && "a separator there" },
		async () => {
			const path = join(root, "a\\b.json");
			await writeFile(path, "{}");
			assert.equal((await walk(path, "file", RULES, NODE_IO)).kind, "found");
		},
	);

	// Opus, code review: every folder on the way was listed for its spelling, a store's too.
	it(
		"lists only the leaf's folder for its spelling, on a case-insensitive volume",
		{ skip: !["darwin", "win32"].includes(process.platform) && "names are spelled as given here" },
		async () => {
			await mkdir(join(root, "deep", "er"), { recursive: true });
			await writeFile(join(root, "deep", "er", "pi.json"), "{}");
			const listed: string[] = [];
			const io: ConfigIo = {
				...NODE_IO,
				readdir: async (path) => {
					listed.push(path);
					return NODE_IO.readdir(path);
				},
			};
			assert.equal((await walk(join(root, "deep", "er", "pi.json"), "file", RULES, io)).kind, "found");
			assert.deepEqual(listed, [join(root, "deep", "er")]);
		},
	);

	it("is walked through every link to its leaf, each link kept with its target", async () => {
		const walked = await walk(join(root, "etc", "pi", "pi.json"), "file", RULES, NODE_IO);
		assert.equal(walked.kind, "found");
		if (walked.kind !== "found") return;
		assert.equal(walked.leaf.path, join(root, "store", "f-pi.json"));
		const links = walked.elements.filter(({ role }) => role === "link").map(({ path, target }) => [path, target]);
		assert.deepEqual(links, [
			[join(root, "etc", "pi", "pi.json"), join(root, "etc", "static", "pi", "pi.json")],
			[join(root, "etc", "static"), join(root, "store", "h-etc", "etc")],
			[join(root, "store", "h-etc", "etc", "pi", "pi.json"), "../../../f-pi.json"],
		]);
		const read = await readLeaf(walked.leaf, RULES, NODE_IO);
		assert.equal(read.kind === "bytes" && read.bytes.toString(), '{ "kinds": {} }');
	});

	it("is missing at an ordinary component that isn't there, unreadable at a link that leads nowhere", async () => {
		assert.equal((await walk(join(root, "nothing", "pi.json"), "file", RULES, NODE_IO)).kind, "missing");
		assert.equal((await walk(join(root, "etc", "pi", "mcp.json"), "file", RULES, NODE_IO)).kind, "missing");
		await symlink(join(root, "gone"), join(root, "etc", "pi", "dangling.json"));
		const dangling = await walk(join(root, "etc", "pi", "dangling.json"), "file", RULES, NODE_IO);
		assert.equal(dangling.kind === "unreadable" && dangling.text, "the link leads nowhere");
	});

	it("is unreadable through a loop of links, and at something that is no regular file", async () => {
		await symlink(join(root, "loop-b"), join(root, "loop-a"));
		await symlink(join(root, "loop-a"), join(root, "loop-b"));
		const loop = await walk(join(root, "loop-a"), "file", RULES, NODE_IO);
		assert.equal(loop.kind === "unreadable" && loop.text, "too many links on the way (a loop)");
		const folder = await walk(join(root, "etc", "pi"), "file", RULES, NODE_IO);
		assert.equal(folder.kind === "unreadable" && folder.text, "not a regular file");
	});

	it("is unreadable when an element on the way isn't trusted, saying its owner and mode", async () => {
		const strict: Owners = { kind: "posix", owners: [0], groups: [0] };
		const walked = await walk(join(root, "store", "f-pi.json"), "file", strict, NODE_IO);
		assert.equal(walked.kind === "unreadable" && walked.ownership, true);
		assert.match(walked.kind === "unreadable" ? walked.text : "", /^owned by uid \d+, mode \d+: /);
	});

	it("is read as unstable when the file is written while it is read", async () => {
		const file = join(root, "written.json");
		await writeFile(file, "{}");
		const walked = await walk(file, "file", RULES, NODE_IO);
		assert.equal(walked.kind, "found");
		if (walked.kind !== "found") return;
		const writing: ConfigIo = {
			...NODE_IO,
			read: async (path) => {
				const read = await NODE_IO.read(path);
				await appendFile(path, " ");
				return { ...read, after: await lstat(path, { bigint: true }) };
			},
		};
		assert.deepEqual(await readLeaf(walked.leaf, RULES, writing), { kind: "unstable" });
	});

	it("is read as unstable when a link is re-pointed between the walk and the read, and a recheck sees it", async () => {
		const link = join(root, "flip.json");
		await writeFile(join(root, "one.json"), "1");
		await writeFile(join(root, "two.json"), "2");
		await symlink(join(root, "one.json"), link);
		const walked = await walk(link, "file", RULES, NODE_IO);
		assert.equal(walked.kind, "found");
		if (walked.kind !== "found") return;
		// The leaf replaced in place by another file between the walk and the read.
		// Another size: a new file may reuse the inode, and the clock's tick may keep its times.
		await unlink(join(root, "one.json"));
		await writeFile(join(root, "one.json"), "11");
		assert.deepEqual(await readLeaf(walked.leaf, RULES, NODE_IO), { kind: "unstable" });
		await unlink(link);
		await symlink(join(root, "two.json"), link);
		assert.equal(await unchanged(link, "file", walked, RULES, NODE_IO), false);
		const again = await walk(link, "file", RULES, NODE_IO);
		assert.equal(await unchanged(link, "file", again, RULES, NODE_IO), true);
	});
});
