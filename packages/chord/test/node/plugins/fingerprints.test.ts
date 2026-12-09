// Tests of what the watcher's readers read (`fingerprints.ts`; decision "A base change answers restart needed", D154,
// D172): a look reads every tracked file and gives its readers' hashes beside what it read (a file read elsewhere is
// left to its taker, its hashes given back), readers are held and released one by one (the last forgets the path; a
// second reader is a map, one again is fields), a directory reports the entries that came, went or are another link,
// or that it is new (not listed before, back, or another one: replaced, also with its inode reused) or went, what it
// saw becomes what was last seen only once committed, and a look rejects at its context's abort.

import { mkdir, rename, rm, stat, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { BACKGROUND_CONTEXT as context, withAbortSignal } from "../../../src/context/index.ts";
import { contentHash } from "../../../src/node/plugins/base-inputs.ts";
import { ContentReads } from "../../../src/node/plugins/content-reads.ts";
import { Fingerprints, type Look, MISSING, UNLISTED } from "../../../src/node/plugins/fingerprints.ts";
import { tempRoot } from "./support.ts";

/** The hash of a file holding `text`. */
const hashOf = (text: string) => contentHash(new TextEncoder().encode(text));

/** Looks (nothing read elsewhere) and commits the listings. */
async function look(seen: Fingerprints): Promise<Look> {
	const looked = await seen.look(new ContentReads(), () => false, context);
	looked.commit(new Map());
	return looked;
}

describe("files", () => {
	it("reads every tracked file, giving each reader's hash beside what it read; a gone file reads gone", async () => {
		const dir = await tempRoot();
		const file = join(dir, "a.ts");
		await writeFile(file, "one");
		const seen = new Fingerprints();
		seen.holdFile(file, "facet a", hashOf("one"));
		seen.holdFile(file, "facet b");
		expect((await look(seen)).files).toEqual([
			{ path: file, hashes: [hashOf("one"), undefined], read: { kind: "bytes", hash: hashOf("one") } },
		]);
		await writeFile(file, "two");
		expect((await look(seen)).files[0]?.read).toEqual({ kind: "bytes", hash: hashOf("two") });
		await rm(file);
		expect((await look(seen)).files[0]?.read).toEqual({ kind: "gone" });
	});

	it("leaves a file read elsewhere to its taker, giving its readers' hashes back", async () => {
		const dir = await tempRoot();
		const [base, other] = [join(dir, "base.ts"), join(dir, "other.ts")];
		await writeFile(base, "b");
		await writeFile(other, "o");
		const seen = new Fingerprints();
		seen.holdFile(base, "facet", "h");
		seen.holdFile(other, "facet", "h");
		const looked = await seen.look(new ContentReads(), (path) => path === base, context);
		expect(looked.files.map(({ path }) => path)).toEqual([other]);
		expect([...looked.elsewhere]).toEqual([[base, ["h"]]]);
	});
});

describe("directories", () => {
	/** The directory changes a look (committed) found, without their listings. */
	const changesOf = async (seen: Fingerprints) =>
		(await look(seen)).directories.map((change) =>
			change.kind === "entries"
				? { kind: change.kind, path: change.path, names: [...change.names].sort() }
				: change.kind === "new"
					? {
							kind: change.kind,
							path: change.path,
							replaced: change.replaced,
							names: [...change.listing.entries.keys()].sort(),
						}
					: change,
		);

	it("reports the entries that came or went; what it saw is what was last seen only once committed", async () => {
		const dir = await tempRoot();
		await writeFile(join(dir, "kept.ts"), "");
		await writeFile(join(dir, "gone.ts"), "");
		const seen = new Fingerprints();
		seen.holdDirectory(dir, UNLISTED);
		// Not listed yet: its first look finds every entry new, the directory not replaced.
		expect(await changesOf(seen)).toEqual([
			{ kind: "new", path: dir, replaced: false, names: ["gone.ts", "kept.ts"] },
		]);
		expect(await changesOf(seen)).toEqual([]);
		await rm(join(dir, "gone.ts"));
		await writeFile(join(dir, "new.ts"), "");
		// Looked at, never committed: the next look reports the same.
		const first = await seen.look(new ContentReads(), () => false, context);
		expect(first.directories.map((change) => change.kind === "entries" && [...change.names].sort())).toEqual([
			["gone.ts", "new.ts"],
		]);
		expect(await changesOf(seen)).toEqual([{ kind: "entries", path: dir, names: ["gone.ts", "new.ts"] }]);
		expect(await changesOf(seen)).toEqual([]);
	});

	it("gives the listing it found: the entries' link targets and the names that are directories", async () => {
		const dir = await tempRoot();
		await mkdir(join(dir, "sub"));
		await writeFile(join(dir, "file.ts"), "");
		await symlink(join(dir, "sub"), join(dir, "link"), "dir");
		const seen = new Fingerprints();
		seen.holdDirectory(dir, MISSING);
		const [change] = (await look(seen)).directories;
		expect(change?.kind === "new" && [[...change.listing.directories], change.listing.entries.get("link")]).toEqual([
			["sub"],
			join(dir, "sub"),
		]);
	});

	it("reports an entry that is another kind now (a file replaced by a directory of its name) as changed (Astra 1, round 6)", async () => {
		const dir = await tempRoot();
		await writeFile(join(dir, "feature"), "marker");
		const seen = new Fingerprints();
		seen.holdDirectory(dir, UNLISTED);
		await look(seen);
		await rm(join(dir, "feature"));
		await mkdir(join(dir, "feature"));
		expect(await changesOf(seen)).toEqual([{ kind: "entries", path: dir, names: ["feature"] }]);
	});

	it("keeps what was seen at an anchor's hold, and leaves entries that vanished out of a commit", async () => {
		const dir = await tempRoot();
		await mkdir(join(dir, "gone"));
		await writeFile(join(dir, "kept.ts"), "");
		const seen = new Fingerprints();
		seen.holdDirectory(dir, UNLISTED);
		seen.anchorDirectory(dir);
		const looked = await seen.look(new ContentReads(), () => false, context);
		looked.commit(new Map([[dir, new Set(["gone"])]]));
		// Not seen: the next look finds it new.
		expect(await changesOf(seen)).toEqual([{ kind: "entries", path: dir, names: ["gone"] }]);
		seen.anchorDirectory(dir);
		expect(await changesOf(seen)).toEqual([]);
	});

	it("reports a link unlinked and made again to another target as a changed entry (its inode may be reused; Astra 2, round 8)", async () => {
		const dir = await tempRoot();
		const [one, two, root] = [join(dir, "one"), join(dir, "two"), join(dir, "root")];
		await mkdir(root);
		await mkdir(two);
		await symlink(one, join(root, "plugin"), "dir");
		const seen = new Fingerprints();
		seen.holdDirectory(root, UNLISTED);
		await look(seen);
		await rm(join(root, "plugin"));
		await symlink(two, join(root, "plugin"), "dir");
		expect(await changesOf(seen)).toEqual([{ kind: "entries", path: root, names: ["plugin"] }]);
	});

	it("reports a link renamed over another of the same name as a changed entry (Astra, round 3, must 4)", async () => {
		const dir = await tempRoot();
		const [one, two, root] = [join(dir, "one"), join(dir, "two"), join(dir, "root")];
		await mkdir(root);
		await mkdir(one);
		await mkdir(two);
		await symlink(one, join(root, "plugin"), "dir");
		const seen = new Fingerprints();
		seen.holdDirectory(root, UNLISTED);
		await look(seen);
		await symlink(two, join(dir, "next"), "dir");
		await rename(join(dir, "next"), join(root, "plugin"));
		expect(await changesOf(seen)).toEqual([{ kind: "entries", path: root, names: ["plugin"] }]);
	});

	it("reports a directory replaced by another as new and replaced, one gone as went, one back as new", async () => {
		const root = await tempRoot();
		const dir = join(root, "d");
		await mkdir(dir);
		const seen = new Fingerprints();
		seen.holdDirectory(dir, UNLISTED);
		await look(seen);
		await rename(dir, join(root, "aside"));
		await mkdir(dir);
		expect(await changesOf(seen)).toEqual([{ kind: "new", path: dir, replaced: true, names: [] }]);
		await rm(dir, { recursive: true });
		expect(await changesOf(seen)).toEqual([{ kind: "went", path: dir }]);
		expect(await changesOf(seen)).toEqual([]);
		await mkdir(dir);
		expect(await changesOf(seen)).toEqual([{ kind: "new", path: dir, replaced: false, names: [] }]);
	});

	it("tells a directory made again with its inode reused by its birth time (Opus, round 5)", async () => {
		const dir = join(await tempRoot(), "d");
		await mkdir(dir);
		const { ino } = await stat(dir);
		const seen = new Fingerprints();
		// Last seen with the same inode and another birth time: an inode reused at once by a directory made again.
		seen.holdDirectory(dir, { kind: "listed", identity: `${ino}:0`, entries: new Map(), directories: new Set() });
		expect(await changesOf(seen)).toEqual([{ kind: "new", path: dir, replaced: true, names: [] }]);
	});
});

describe("readers and holds", () => {
	it("keeps each reader's hash; releases them one by one; the last forgets the path (round 3, must 2)", async () => {
		const dir = await tempRoot();
		const file = join(dir, "shared.ts");
		await writeFile(file, "one");
		const seen = new Fingerprints();
		seen.holdFile(file, "a", "old");
		seen.holdFile(file, "b", "old");
		// b reads newer bytes at its next build: a keeps its own hash.
		seen.holdFile(file, "b", "new");
		expect((await look(seen)).files[0]?.hashes).toEqual(["old", "new"]);
		seen.releaseFile(file, "a");
		expect((await look(seen)).files[0]?.hashes).toEqual(["new"]);
		seen.releaseFile(file, "nobody");
		expect(seen.size).toBe(1);
		seen.releaseFile(file, "b");
		expect(seen.size).toBe(0);
	});

	it("counts directory holds; nothing is kept for paths no longer tracked", async () => {
		const dir = await tempRoot();
		const seen = new Fingerprints();
		const files = Array.from({ length: 200 }, (_, index) => join(dir, `f${index}.ts`));
		for (const file of files) seen.holdFile(file, "a");
		for (const file of files.slice(0, 100)) seen.holdFile(file, "b");
		seen.holdDirectory(dir, MISSING);
		seen.holdDirectory(dir, MISSING);
		expect(seen.size).toBe(201);
		for (const file of files) seen.releaseFile(file, "a");
		seen.releaseDirectory(dir);
		expect(seen.size).toBe(101);
		for (const file of files.slice(0, 100)) seen.releaseFile(file, "b");
		seen.releaseDirectory(dir);
		expect(seen.size).toBe(0);
		seen.holdFile(files[0]!, "a");
		seen.clear();
		expect(seen.size).toBe(0);
	});
});

describe("cancellation", () => {
	it("rejects at the context's abort, also an already aborted one", async () => {
		const dir = await tempRoot();
		const seen = new Fingerprints();
		seen.holdFile(join(dir, "a.ts"), "a");
		const controller = new AbortController();
		controller.abort(new Error("cancel Apply"));
		await expect(
			seen.look(new ContentReads(), () => false, withAbortSignal(controller.signal, context)),
		).rejects.toThrow("cancel Apply");
	});
});
