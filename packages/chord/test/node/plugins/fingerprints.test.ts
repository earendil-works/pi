// Tests of what the watcher's readers read (`fingerprints.ts`; decision "A base change answers restart needed", D154,
// D172): a look reads every tracked file and gives its readers' hashes beside what it read (a file read elsewhere is
// left to its taker, its hashes given back), readers are held and released one by one (the last forgets the path; a
// second reader is a map, one again is fields), a directory reports the entries that came, went or are another link,
// and is reported replaced when it is gone, back or another one, its listing remembered only once committed, and a
// look rejects at its context's abort.

import { mkdir, rename, rm, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { BACKGROUND_CONTEXT as context, withAbortSignal } from "../../../src/context/index.ts";
import { contentHash } from "../../../src/node/plugins/base-inputs.ts";
import { ContentReads } from "../../../src/node/plugins/content-reads.ts";
import { Fingerprints, type Look } from "../../../src/node/plugins/fingerprints.ts";
import { tempRoot } from "./support.ts";

/** The hash of a file holding `text`. */
const hashOf = (text: string) => contentHash(new TextEncoder().encode(text));

/** Looks (nothing read elsewhere) and commits the listings. */
async function look(seen: Fingerprints): Promise<Look> {
	const looked = await seen.look(new ContentReads(), () => false, context);
	looked.commit();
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
	it("reports the entries that came or went; the listing remembered only once committed", async () => {
		const dir = await tempRoot();
		await writeFile(join(dir, "kept.ts"), "");
		await writeFile(join(dir, "gone.ts"), "");
		const seen = new Fingerprints();
		seen.holdDirectory(dir);
		// Held without a listing (as a missing directory is): its first look finds it there, another one.
		expect((await look(seen)).replaced).toEqual([dir]);
		expect((await look(seen)).directories).toEqual([]);
		await rm(join(dir, "gone.ts"));
		await writeFile(join(dir, "new.ts"), "");
		// Looked at, never committed: the next look reports the same.
		const first = await seen.look(new ContentReads(), () => false, context);
		expect(first.directories.map(({ entries }) => [...entries].sort())).toEqual([["gone.ts", "new.ts"]]);
		const [change] = (await look(seen)).directories;
		expect([...(change?.entries ?? [])].sort()).toEqual(["gone.ts", "new.ts"]);
		expect((await look(seen)).directories).toEqual([]);
	});

	it("reports a link renamed over another of the same name as a changed entry (Astra, round 3, must 4)", async () => {
		const dir = await tempRoot();
		const [one, two, root] = [join(dir, "one"), join(dir, "two"), join(dir, "root")];
		await mkdir(root);
		await mkdir(one);
		await mkdir(two);
		await symlink(one, join(root, "plugin"), "dir");
		const seen = new Fingerprints();
		seen.holdDirectory(root);
		await look(seen);
		await symlink(two, join(dir, "next"), "dir");
		await rename(join(dir, "next"), join(root, "plugin"));
		expect((await look(seen)).directories).toEqual([{ path: root, entries: ["plugin"] }]);
	});

	it("reports a directory replaced by another, gone, or back as replaced", async () => {
		const root = await tempRoot();
		const dir = join(root, "d");
		await mkdir(dir);
		const seen = new Fingerprints();
		seen.holdDirectory(dir);
		await look(seen);
		await rename(dir, join(root, "aside"));
		await mkdir(dir);
		expect((await look(seen)).replaced).toEqual([dir]);
		await rm(dir, { recursive: true });
		expect((await look(seen)).replaced).toEqual([dir]);
		expect((await look(seen)).replaced).toEqual([]);
		await mkdir(dir);
		expect((await look(seen)).replaced).toEqual([dir]);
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
		seen.holdDirectory(dir);
		seen.holdDirectory(dir);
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
