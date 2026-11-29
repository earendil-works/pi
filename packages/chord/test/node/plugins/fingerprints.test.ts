// Tests of the fingerprints a watcher sweeps (`fingerprints.ts`; decision "A base change answers restart needed",
// D136, D154): a changed or gone file is reported with every reader's hash, a file saved within the timestamp
// granularity of its fingerprint is reported though its stats are the same (racily clean) and one stamped far in the
// future is not re-read at every look, a look's view is the baseline only once committed (an abandoned look consumes
// nothing; committed but for the paths left out), a directory reports the entries that came, went or are another link,
// and is reported replaced when it is another one, readers are held and released one by one (the last forgets the
// path; a second reader is a map, one again is fields), and a look rejects at its context's abort.

import { mkdir, rename, rm, symlink, utimes, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { BACKGROUND_CONTEXT as context, withAbortSignal } from "../../../src/context/index.ts";
import { Fingerprints, type Seen } from "../../../src/node/plugins/fingerprints.ts";
import { tempRoot } from "./support.ts";

/** Waits past the racy window (50 ms) and a timestamp tick. */
const pastRacy = () => new Promise((resolve) => setTimeout(resolve, 120));

/** Looks and commits everything: what changed. */
async function sweep(seen: Fingerprints): Promise<readonly Seen[]> {
	const look = await seen.look(context);
	look.commit(new Set());
	return look.seen;
}

describe("files", () => {
	it("reports a changed or gone file with its readers' hashes; an unchanged one past the racy window not", async () => {
		const dir = await tempRoot();
		const file = join(dir, "a.ts");
		await writeFile(file, "one");
		await pastRacy();
		const seen = new Fingerprints();
		seen.holdFile(file, "facet a", Date.now(), "h1");
		seen.holdFile(file, "facet b", Date.now(), "h2");
		expect(await sweep(seen)).toEqual([]);
		await writeFile(file, "two, longer");
		await pastRacy();
		expect(await sweep(seen)).toEqual([{ kind: "file", path: file, hashes: ["h1", "h2"] }]);
		expect(await sweep(seen)).toEqual([]);
		await rm(file);
		expect(await sweep(seen)).toEqual([{ kind: "file", path: file, hashes: ["h1", "h2"] }]);
	});

	it("reports a file whose stats are the same but which changed within the racy window of its fingerprint", async () => {
		const dir = await tempRoot();
		const file = join(dir, "a.ts");
		await writeFile(file, "one");
		// Fingerprinted right after the save: a same-size save in the same timestamp tick would leave these stats.
		const seen = new Fingerprints();
		seen.holdFile(file, "facet", Date.now());
		expect(await sweep(seen)).toEqual([{ kind: "file", path: file, hashes: [undefined] }]);
		// Once older than the window, the same stats mean the same file.
		await pastRacy();
		await sweep(seen);
		expect(await sweep(seen)).toEqual([]);
	});

	it("does not re-read a file stamped far in the future at every look (Opus, round 3)", async () => {
		const dir = await tempRoot();
		const file = join(dir, "a.ts");
		await writeFile(file, "one");
		const future = new Date(Date.now() + 3_600_000);
		await utimes(file, future, future);
		const seen = new Fingerprints();
		seen.holdFile(file, "facet", Date.now());
		expect(await sweep(seen)).toEqual([]);
	});

	it("takes a file as of its reader's read: a save after that is racy for the first look", async () => {
		const dir = await tempRoot();
		const file = join(dir, "a.ts");
		await writeFile(file, "one");
		await pastRacy();
		const read = Date.now();
		await writeFile(file, "two");
		const seen = new Fingerprints();
		// Held only now (a build's end), as of its read before the save.
		seen.holdFile(file, "facet", read, "hash of one");
		expect(await sweep(seen)).toEqual([{ kind: "file", path: file, hashes: ["hash of one"] }]);
	});
});

describe("a look's view becomes the baseline only when committed (round 3, must 1)", () => {
	it("an abandoned look consumes nothing; a commit leaves out the paths it is told to", async () => {
		const dir = await tempRoot();
		const [a, b] = [join(dir, "a.ts"), join(dir, "b.ts")];
		await writeFile(a, "one");
		await writeFile(b, "one");
		await pastRacy();
		const seen = new Fingerprints();
		seen.holdFile(a, "facet", Date.now(), "h");
		seen.holdFile(b, "facet", Date.now(), "h");
		await writeFile(a, "two, longer");
		await writeFile(b, "two, longer");
		await pastRacy();
		// Looked at, never committed: the next look sees both again.
		expect((await seen.look(context)).seen).toHaveLength(2);
		const look = await seen.look(context);
		expect(look.seen).toHaveLength(2);
		look.commit(new Set([b]));
		expect((await seen.look(context)).seen).toEqual([{ kind: "file", path: b, hashes: ["h"] }]);
	});
});

describe("directories", () => {
	it("reports the entries that came or went; an unchanged directory past the racy window not", async () => {
		const dir = await tempRoot();
		await writeFile(join(dir, "kept.ts"), "");
		await writeFile(join(dir, "gone.ts"), "");
		await pastRacy();
		const seen = new Fingerprints();
		seen.holdDirectory(dir);
		expect(await sweep(seen)).toEqual([]);
		await rm(join(dir, "gone.ts"));
		await writeFile(join(dir, "new.ts"), "");
		const [change] = await sweep(seen);
		expect(change?.kind === "directory" ? [...change.entries].sort() : change).toEqual(["gone.ts", "new.ts"]);
		await pastRacy();
		expect(await sweep(seen)).toEqual([]);
	});

	it("reports a link renamed over another of the same name as a changed entry (Astra, round 3, must 4)", async () => {
		const dir = await tempRoot();
		const [one, two] = [join(dir, "one"), join(dir, "two")];
		await mkdir(join(dir, "root"));
		await mkdir(one);
		await mkdir(two);
		await symlink(one, join(dir, "root", "plugin"), "dir");
		await pastRacy();
		const seen = new Fingerprints();
		seen.holdDirectory(join(dir, "root"));
		await symlink(two, join(dir, "next"), "dir");
		await rename(join(dir, "next"), join(dir, "root", "plugin"));
		expect(await sweep(seen)).toEqual([{ kind: "directory", path: join(dir, "root"), entries: ["plugin"] }]);
	});

	it("reports a directory replaced by another, gone, or back as replaced", async () => {
		const root = await tempRoot();
		const dir = join(root, "d");
		await mkdir(dir);
		await pastRacy();
		const seen = new Fingerprints();
		seen.holdDirectory(dir);
		await rename(dir, join(root, "aside"));
		await mkdir(dir);
		expect(await sweep(seen)).toEqual([{ kind: "replaced", path: dir }]);
		await rm(dir, { recursive: true });
		expect(await sweep(seen)).toEqual([{ kind: "replaced", path: dir }]);
		await mkdir(dir);
		expect(await sweep(seen)).toEqual([{ kind: "replaced", path: dir }]);
	});
});

describe("readers and holds", () => {
	it("keeps each reader's hash; releases them one by one; the last forgets the path (round 3, must 2)", async () => {
		const dir = await tempRoot();
		const file = join(dir, "shared.ts");
		await writeFile(file, "one");
		await pastRacy();
		const seen = new Fingerprints();
		seen.holdFile(file, "a", Date.now(), "old");
		seen.holdFile(file, "b", Date.now(), "old");
		// b reads newer bytes at its next build: a keeps its own hash.
		seen.holdFile(file, "b", Date.now(), "new");
		await writeFile(file, "two, longer");
		await pastRacy();
		expect(await sweep(seen)).toEqual([{ kind: "file", path: file, hashes: ["old", "new"] }]);
		seen.releaseFile(file, "a");
		await writeFile(file, "three, longer");
		await pastRacy();
		expect(await sweep(seen)).toEqual([{ kind: "file", path: file, hashes: ["new"] }]);
		seen.releaseFile(file, "b");
		expect(seen.size).toBe(0);
	});

	it("counts directory holds; nothing is kept for paths no longer tracked", async () => {
		const dir = await tempRoot();
		const seen = new Fingerprints();
		const files = Array.from({ length: 200 }, (_, index) => join(dir, `f${index}.ts`));
		for (const file of files) await writeFile(file, "x");
		for (const file of files) seen.holdFile(file, "a", Date.now());
		for (const file of files.slice(0, 100)) seen.holdFile(file, "b", Date.now());
		seen.holdDirectory(dir);
		seen.holdDirectory(dir);
		expect(seen.size).toBe(201);
		for (const file of files) seen.releaseFile(file, "a");
		seen.releaseDirectory(dir);
		expect(seen.size).toBe(101);
		for (const file of files.slice(0, 100)) seen.releaseFile(file, "b");
		seen.releaseDirectory(dir);
		expect(seen.size).toBe(0);
		// A file let go meanwhile is not reported by a look under way.
		seen.holdFile(files[0]!, "a", Date.now());
		const looking = seen.look(context);
		seen.releaseFile(files[0]!, "a");
		await writeFile(files[0]!, "changed");
		expect((await looking).seen).toEqual([]);
		seen.holdFile(files[0]!, "a", Date.now());
		seen.clear();
		expect(seen.size).toBe(0);
	});
});

describe("cancellation", () => {
	it("rejects at the context's abort, also an already aborted one", async () => {
		const seen = new Fingerprints();
		const controller = new AbortController();
		controller.abort(new Error("cancel Apply"));
		await expect(seen.look(withAbortSignal(controller.signal, context))).rejects.toThrow("cancel Apply");
	});
});
