// Tests of a file watcher's snapshot (`file-snapshot.ts`): what a scan of a tree and of a directory alone sees, the
// wanted paths' states, stat first (a touch, a chmod, a same-bytes save read nothing new and change nothing), the racy
// rule (a quick rewrite keeping the stamp is read again), a verify reading every wanted path, entries that appeared or
// went (none in a target's first scan), links, a want of descriptors never taken for a change, a target let go; one
// observation per path; an entry whose stat had no answer removed by a later listing; a target's own entry seen gone;
// what a child target's visit saw dropped with its directory; no names for a directory no target lists; no read due
// for a file a scan did not see; and linear work over listings and targets.

import type * as FsPromises from "node:fs/promises";
import { chmod, mkdir, rename, rm, symlink, unlink, utimes, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { BACKGROUND_CONTEXT as context } from "../../../src/context/index.ts";
import { ContentReads } from "../../../src/node/files/content-reads.ts";
import type { ScanMode } from "../../../src/node/files/file-scan.ts";
import { FileSnapshot, filesIn } from "../../../src/node/files/file-snapshot.ts";
import type { ScanTarget } from "../../../src/node/files/file-targets.ts";
import { contentHash } from "../../../src/node/plugins/base-inputs.ts";
import { tempRoot } from "../plugins/support.ts";

/** The reads opened per path, and the paths whose stats, listings and reads find no descriptor (`EMFILE`). */
const io = vi.hoisted(() => ({ opens: new Map<string, number>(), unavailable: new Set<string>() }));

vi.mock("node:fs/promises", async (importOriginal) => {
	const actual = await importOriginal<typeof FsPromises>();
	const refuse = (path: string) => {
		if (io.unavailable.has(path)) throw Object.assign(new Error("test: no descriptor"), { code: "EMFILE" });
	};
	return {
		...actual,
		open: async (path: string, ...rest: [number]) => {
			io.opens.set(path, (io.opens.get(path) ?? 0) + 1);
			refuse(path);
			return actual.open(path, ...rest);
		},
		lstat: async (path: string, ...rest: [{ bigint: true }]) => {
			refuse(path);
			return actual.lstat(path, ...rest);
		},
		readdir: async (path: string) => {
			refuse(path);
			return actual.readdir(path);
		},
	};
});

/** How many times the snapshot opened `path` to read it. */
function opens(path: string): number {
	return io.opens.get(path) ?? 0;
}

/** The hash of `text`'s bytes. */
function hashOf(text: string): string {
	return contentHash(new TextEncoder().encode(text));
}

/** No watcher: nothing is watched before a listing. */
const UNWATCHED = () => {};

/** A snapshot over `targets`, and a scan-and-commit of them. */
function snapshotOf(...targets: ScanTarget[]) {
	const reads = new ContentReads();
	const snapshot = new FileSnapshot(reads);
	for (const target of targets) snapshot.hold(target);
	const scan = async (mode: ScanMode = "sweep") =>
		snapshot.commit(await snapshot.scan(snapshot.targets(), mode, UNWATCHED, context)).changes;
	return { snapshot, scan, reads };
}

/** A time long enough ago that a file modified then is no longer racy. */
const OLD = new Date(Date.now() - 60_000);

describe("a scan of a tree", () => {
	it("sees every file but under node_modules and .git; a directory alone sees its own entries", async () => {
		const root = await tempRoot();
		for (const path of ["a.ts", "src/b.ts", "node_modules/x/index.js", ".git/HEAD", "src/node_modules/y.js"]) {
			await mkdir(join(root, path, ".."), { recursive: true });
			await writeFile(join(root, path), "");
		}
		const tree = snapshotOf({ kind: "tree", path: root });
		await tree.scan();
		expect([...filesIn(tree.snapshot.layout(), root)].sort()).toEqual([
			join(root, "a.ts"),
			join(root, "src", "b.ts"),
		]);
		const alone = snapshotOf({ kind: "directory", path: join(root, "src") });
		await alone.scan();
		expect([...(alone.snapshot.layout().names.get(join(root, "src")) ?? [])].sort()).toEqual([
			"b.ts",
			"node_modules",
		]);
		expect(alone.snapshot.state(join(root, "a.ts"))).toBeUndefined();
	});

	it("reads only wanted files: their states, gone where nothing is, undefined before a scan", async () => {
		const root = await tempRoot();
		await writeFile(join(root, "a.ts"), "one");
		await writeFile(join(root, "b.ts"), "two");
		const { snapshot, scan } = snapshotOf({ kind: "tree", path: root });
		snapshot.want(join(root, "a.ts"));
		snapshot.want(join(root, "none.ts"));
		expect(snapshot.state(join(root, "a.ts"))).toBeUndefined();
		const changes = await scan();
		expect(changes).toEqual({ content: [join(root, "a.ts"), join(root, "none.ts")], entries: [] });
		expect(snapshot.state(join(root, "a.ts"))).toEqual({ kind: "file", hash: hashOf("one") });
		expect(snapshot.state(join(root, "none.ts"))).toEqual({ kind: "gone" });
		expect(opens(join(root, "b.ts"))).toBe(0);
	});

	it("reads a file whose stamp holds no more, and reports it only when its bytes changed: touch, chmod, same bytes", async () => {
		const root = await tempRoot();
		const file = join(root, "a.ts");
		await writeFile(file, "one");
		await utimes(file, OLD, OLD);
		const { snapshot, scan } = snapshotOf({ kind: "tree", path: root });
		snapshot.want(file);
		await scan();
		const read = opens(file);
		// Not racy, the stamp the same: nothing read.
		expect(await scan()).toEqual({ content: [], entries: [] });
		await chmod(file, 0o600);
		expect(await scan()).toEqual({ content: [], entries: [] });
		expect(opens(file)).toBe(read);
		await utimes(file, new Date(), new Date());
		expect(await scan()).toEqual({ content: [], entries: [] });
		await writeFile(file, "one");
		expect(await scan()).toEqual({ content: [], entries: [] });
		expect(opens(file)).toBeGreaterThan(read);
		await writeFile(file, "two");
		expect(await scan()).toEqual({ content: [file], entries: [] });
		await writeFile(file, "one");
		expect(await scan()).toEqual({ content: [file], entries: [] });
		expect(snapshot.state(file)).toEqual({ kind: "file", hash: hashOf("one") });
	});

	it("reads a racy file again while its stamp holds: a quick same-size rewrite keeping the stamp is seen", async () => {
		const root = await tempRoot();
		const file = join(root, "a.ts");
		await writeFile(file, "one");
		const now = new Date();
		await utimes(file, now, now);
		const { snapshot, scan } = snapshotOf({ kind: "tree", path: root });
		snapshot.want(file);
		await scan();
		// The same size and modification time, the same inode: only the racy rule reads it again.
		await writeFile(file, "two");
		await utimes(file, now, now);
		expect(await scan()).toEqual({ content: [file], entries: [] });
		expect(snapshot.state(file)).toEqual({ kind: "file", hash: hashOf("two") });
	});

	it("trusts a stamp once the file is older than the racy window; a verify reads every wanted file all the same", async () => {
		const root = await tempRoot();
		const file = join(root, "a.ts");
		await writeFile(file, "one");
		await utimes(file, OLD, OLD);
		const { snapshot, scan } = snapshotOf({ kind: "tree", path: root });
		snapshot.want(file);
		await scan();
		await writeFile(file, "two");
		await utimes(file, OLD, OLD);
		// A rewrite that kept the stamp of an old file: a sweep trusts it, a verify does not.
		expect(await scan()).toEqual({ content: [], entries: [] });
		expect(await scan("verify")).toEqual({ content: [file], entries: [] });
	});

	it("reports entries that appeared or went (none in a target's first scan), a directory's with what was in it", async () => {
		const root = await tempRoot();
		await writeFile(join(root, "a.ts"), "");
		const { snapshot, scan } = snapshotOf({ kind: "tree", path: root });
		await scan();
		await mkdir(join(root, "dir"));
		await writeFile(join(root, "dir", "b.ts"), "");
		expect([...(await scan()).entries].sort()).toEqual([join(root, "dir"), join(root, "dir", "b.ts")]);
		snapshot.want(join(root, "dir", "b.ts"));
		await scan();
		await rm(join(root, "dir"), { recursive: true });
		await writeFile(join(root, "dir"), "now a file");
		const changes = await scan();
		// The directory became a file: it went and appeared, its file went.
		expect([...changes.entries].sort()).toEqual([join(root, "dir"), join(root, "dir", "b.ts")]);
		expect(changes.content).toEqual([join(root, "dir", "b.ts")]);
		expect(snapshot.state(join(root, "dir", "b.ts"))).toEqual({ kind: "gone" });
		expect([...filesIn(snapshot.layout(), root)].sort()).toEqual([join(root, "a.ts"), join(root, "dir")]);
	});

	it("reports a directory replaced in its place as an entry that went and came, its files' paths not", async () => {
		const root = await tempRoot();
		await writeFile(join(root, "a.ts"), "");
		await mkdir(join(root, "dir"));
		await writeFile(join(root, "dir", "b.ts"), "");
		const { scan } = snapshotOf({ kind: "tree", path: root });
		await scan();
		// Another directory moved in (made again at once, a directory can take the inode and the birth time it had).
		await mkdir(join(root, "next"));
		await writeFile(join(root, "next", "b.ts"), "");
		await scan();
		await rm(join(root, "dir"), { recursive: true });
		await rename(join(root, "next"), join(root, "dir"));
		expect([...(await scan()).entries].sort()).toEqual([
			join(root, "dir"),
			join(root, "next"),
			join(root, "next", "b.ts"),
		]);
	});

	it("hands out layouts no later commit changes: a view taken before an entry came does not have it", async () => {
		const root = await tempRoot();
		await writeFile(join(root, "a.ts"), "");
		const { snapshot, scan } = snapshotOf({ kind: "tree", path: root });
		await scan();
		const before = snapshot.layout();
		await writeFile(join(root, "b.ts"), "");
		await scan();
		expect([...filesIn(before, root)]).toEqual([join(root, "a.ts")]);
		expect([...filesIn(snapshot.layout(), root)].sort()).toEqual([join(root, "a.ts"), join(root, "b.ts")]);
		// A commit that lists no other names keeps the view.
		const kept = snapshot.layout();
		await scan();
		expect(snapshot.layout()).toBe(kept);
	});

	it("reads a wanted link's target and reports it retargeted", async () => {
		const root = await tempRoot();
		await writeFile(join(root, "x.ts"), "");
		await writeFile(join(root, "y.ts"), "");
		const link = join(root, "link.ts");
		await symlink(join(root, "x.ts"), link);
		const { snapshot, scan } = snapshotOf({ kind: "tree", path: root });
		snapshot.want(link);
		await scan();
		expect(snapshot.state(link)).toEqual({ kind: "link", target: join(root, "x.ts") });
		await unlink(link);
		await symlink(join(root, "y.ts"), link);
		expect(await scan()).toEqual({ content: [link], entries: [] });
		expect(snapshot.state(link)).toEqual({ kind: "link", target: join(root, "y.ts") });
	});

	it("keeps what it saw where it had no descriptor, and reports the path; the next scan reads it", async () => {
		const root = await tempRoot();
		const file = join(root, "a.ts");
		await writeFile(file, "one");
		const { snapshot } = snapshotOf({ kind: "tree", path: root });
		snapshot.want(file);
		snapshot.commit(await snapshot.scan(snapshot.targets(), "sweep", UNWATCHED, context));
		await writeFile(file, "two");
		await mkdir(join(root, "dir"));
		io.unavailable.add(file);
		io.unavailable.add(join(root, "dir"));
		try {
			const scan = await snapshot.scan(snapshot.targets(), "sweep", UNWATCHED, context);
			expect([...scan.unread].sort()).toEqual([file, join(root, "dir")].sort());
			snapshot.commit(scan);
			expect(snapshot.state(file)).toEqual({ kind: "file", hash: hashOf("one") });
		} finally {
			io.unavailable.clear();
		}
		const changes = snapshot.commit(await snapshot.scan(snapshot.targets(), "sweep", UNWATCHED, context)).changes;
		expect(changes).toEqual({ content: [file], entries: [join(root, "dir")] });
	});

	it("forgets what only a target let go of covered, and commits nothing for it from a scan under way", async () => {
		const root = await tempRoot();
		await writeFile(join(root, "a.ts"), "");
		const target: ScanTarget = { kind: "tree", path: root };
		const { snapshot, scan } = snapshotOf(target);
		await scan();
		const under = await snapshot.scan([target], "sweep", UNWATCHED, context);
		expect(snapshot.unhold(target)).toBe(true);
		snapshot.commit(under);
		expect(filesIn(snapshot.layout(), root).size).toBe(0);
		expect(snapshot.state(join(root, "a.ts"))).toBeUndefined();
	});

	it("drops a released file's hash", async () => {
		const root = await tempRoot();
		const file = join(root, "a.ts");
		await writeFile(file, "x");
		const { snapshot, scan } = snapshotOf({ kind: "tree", path: root });
		snapshot.want(file);
		await scan();
		snapshot.release(file);
		expect(snapshot.state(file)).toBeUndefined();
		expect(snapshot.want(file)).toBe(true);
	});
});

describe("one observation per path, no answer never taken for absence (round 1)", () => {
	it("leaves out of a directory's names an entry gone between its listing and its stat", async () => {
		const root = await tempRoot();
		const asset = join(root, "logo.png");
		await writeFile(asset, "png");
		const { snapshot, scan, reads } = snapshotOf({ kind: "tree", path: root });
		await scan();
		const stat = reads.stat.bind(reads);
		reads.stat = async (path, ctx) => {
			if (path === asset) await rm(asset);
			return stat(path, ctx);
		};
		expect((await scan()).entries).toEqual([asset]);
		expect([...filesIn(snapshot.layout(), root)]).toEqual([]);
	});

	it("reads a wanted file once when nested trees cover it", async () => {
		const root = await tempRoot();
		const file = join(root, "sub", "x.ts");
		await mkdir(join(root, "sub"));
		await writeFile(file, "x");
		const { snapshot, scan } = snapshotOf({ kind: "tree", path: root }, { kind: "tree", path: join(root, "sub") });
		snapshot.want(file);
		await scan("verify");
		const read = opens(file);
		await scan("verify");
		expect(opens(file) - read).toBe(1);
	});

	it("keeps a directory target's listing when its parent directory target is scanned with it, and sees it gone", async () => {
		const root = await tempRoot();
		const sub = join(root, "sub");
		const file = join(sub, "x.ts");
		await mkdir(sub);
		await writeFile(file, "x");
		const { snapshot, scan, reads } = snapshotOf({ kind: "directory", path: root }, { kind: "directory", path: sub });
		snapshot.want(file);
		// The child's own listing finishes first; the parent lists after it.
		const stat = reads.stat.bind(reads);
		const list = reads.list.bind(reads);
		const seen = Promise.withResolvers<void>();
		reads.stat = async (path, ctx) => {
			if (path === file) seen.resolve();
			return stat(path, ctx);
		};
		reads.list = async (path, ctx) => {
			if (path === root) await seen.promise;
			return list(path, ctx);
		};
		await scan();
		expect(snapshot.layout().names.get(sub)).toEqual(new Set(["x.ts"]));
		await rm(sub, { recursive: true });
		await scan();
		expect(snapshot.state(file)).toEqual({ kind: "gone" });
	});

	it("knows nothing of a wanted file whose first read found no descriptor: not gone", async () => {
		const root = await tempRoot();
		const file = join(root, "a.ts");
		await writeFile(file, "one");
		const { snapshot, reads } = snapshotOf({ kind: "tree", path: root });
		snapshot.want(file);
		reads.read = async () => ({ kind: "unknown", error: Object.assign(new Error("test"), { code: "EMFILE" }) });
		const scan = await snapshot.scan(snapshot.targets(), "sweep", UNWATCHED, context);
		const { due } = snapshot.commit(scan);
		expect([scan.unread, due, snapshot.state(file)]).toEqual([[file], [], undefined]);
	});

	it("takes no directory whose listing found no descriptor for a file of the layout, and reports it once listed", async () => {
		const root = await tempRoot();
		const { snapshot, scan, reads } = snapshotOf({ kind: "tree", path: root });
		await scan();
		const dir = join(root, "dir");
		await mkdir(dir);
		const list = reads.list.bind(reads);
		reads.list = (path, ctx) =>
			path === dir
				? Promise.resolve({ kind: "unknown", error: Object.assign(new Error("test"), { code: "EMFILE" }) })
				: list(path, ctx);
		await scan();
		expect(filesIn(snapshot.layout(), root).has(dir)).toBe(false);
		expect(snapshot.state(join(dir, "x.ts"))).toBeUndefined();
		reads.list = list;
		expect((await scan()).entries).toEqual([dir]);
		expect(snapshot.state(join(dir, "x.ts"))).toEqual({ kind: "gone" });
	});

	it("commits no hash released while the scan read it", async () => {
		const root = await tempRoot();
		const file = join(root, "a.ts");
		await writeFile(file, "one");
		const { snapshot } = snapshotOf({ kind: "tree", path: root });
		snapshot.want(file);
		const scan = await snapshot.scan(snapshot.targets(), "sweep", UNWATCHED, context);
		snapshot.release(file);
		snapshot.commit(scan);
		snapshot.want(file);
		expect(snapshot.state(file)).toBeUndefined();
	});

	it("names a file wanted while the scan saw it unwanted as due for a read", async () => {
		const root = await tempRoot();
		const { snapshot, scan: first } = snapshotOf({ kind: "tree", path: root });
		await first();
		const file = join(root, "new.ts");
		await writeFile(file, "x");
		const scan = await snapshot.scan(snapshot.targets(), "sweep", UNWATCHED, context);
		// Not committed yet, so not known to need a read.
		expect(snapshot.want(file)).toBe(false);
		expect(snapshot.commit(scan).due).toEqual([file]);
	});
});

describe("what a listing, a target's own entry and a let-go say, in linear work (round 2)", () => {
	const unknown = {
		kind: "unknown",
		error: Object.assign(new Error("test: no descriptor"), { code: "EMFILE" }),
	} as const;

	it("removes an entry whose first stat had no answer once a listing lacks it, and forgets it with its target", async () => {
		const root = await tempRoot();
		const file = join(root, "x.ts");
		await writeFile(file, "A");
		const target: ScanTarget = { kind: "tree", path: root };
		const { snapshot, scan, reads } = snapshotOf(target);
		snapshot.want(file);
		const stat = reads.stat.bind(reads);
		reads.stat = (path, ctx) => (path === file ? Promise.resolve(unknown) : stat(path, ctx));
		await scan();
		expect(snapshot.state(file)).toBeUndefined();
		// Its target let go and held again: nothing of the unknown entry is left.
		snapshot.unhold(target);
		snapshot.hold(target);
		reads.stat = stat;
		await unlink(file);
		await scan();
		expect(snapshot.state(file)).toEqual({ kind: "gone" });
		// Seen unknown again, then gone at a listing without it.
		await writeFile(file, "A");
		reads.stat = (path, ctx) => (path === file ? Promise.resolve(unknown) : stat(path, ctx));
		await scan();
		reads.stat = stat;
		await unlink(file);
		await scan();
		expect(snapshot.state(file)).toEqual({ kind: "gone" });
	});

	it("names as due no wanted file a scan did not see: a parent's listing without a descriptor asks for no read again", async () => {
		const root = await tempRoot();
		const file = join(root, "x.ts");
		await writeFile(file, "A");
		const { snapshot, reads } = snapshotOf({ kind: "tree", path: root });
		snapshot.commit(await snapshot.scan(snapshot.targets(), "sweep", UNWATCHED, context));
		// Wanted now, its entry unread: `want` answers that a scan must read it.
		expect(snapshot.want(file)).toBe(true);
		reads.list = async () => unknown;
		const { due } = snapshot.commit(await snapshot.scan(snapshot.targets(), "verify", UNWATCHED, context));
		expect(due).toEqual([]);
	});

	it("knows a file gone with its directory target, though another target sees an ancestor only as an entry", async () => {
		const root = await tempRoot();
		const sub = join(root, "src", "v1");
		const file = join(sub, "x.ts");
		await mkdir(sub, { recursive: true });
		await writeFile(file, "A");
		const { snapshot, scan } = snapshotOf({ kind: "directory", path: root }, { kind: "directory", path: sub });
		snapshot.want(file);
		await scan("verify");
		expect(snapshot.layout().names.get(join(root, "src"))).toBeUndefined();
		await rm(sub, { recursive: true });
		await scan("verify");
		expect(snapshot.state(file)).toEqual({ kind: "gone" });
	});

	it("drops what a child target's visit saw beneath a directory its parent's listing then lacks", async () => {
		const root = await tempRoot();
		const sub = join(root, "src");
		const file = join(sub, "x.ts");
		await mkdir(sub);
		const { snapshot, scan, reads } = snapshotOf({ kind: "directory", path: root }, { kind: "directory", path: sub });
		snapshot.want(file);
		await scan("verify");
		await writeFile(file, "A");
		const read = reads.read.bind(reads);
		const list = reads.list.bind(reads);
		const seen = Promise.withResolvers<void>();
		reads.read = async (path, ctx) => {
			const result = await read(path, ctx);
			if (path === file) setImmediate(() => seen.resolve());
			return result;
		};
		reads.list = async (path, ctx) => {
			if (path === root) {
				await seen.promise;
				await rm(sub, { recursive: true });
			}
			return list(path, ctx);
		};
		await scan("verify");
		reads.list = list;
		await scan("verify");
		expect(snapshot.state(file)).toEqual({ kind: "gone" });
	});

	it("keeps no names for a subdirectory no target lists any more, though another target sees it as an entry", async () => {
		const root = await tempRoot();
		const sub = join(root, "src");
		await mkdir(sub);
		await writeFile(join(sub, "x.ts"), "A");
		const child: ScanTarget = { kind: "directory", path: sub };
		const { snapshot, scan } = snapshotOf({ kind: "directory", path: root }, child);
		await scan();
		snapshot.unhold(child);
		await unlink(join(sub, "x.ts"));
		await scan();
		expect([...filesIn(snapshot.layout(), root)]).toEqual([]);
		expect(snapshot.layout().names.get(sub)).toBeUndefined();
	});

	it("compares an unchanged listing in linear work, and finds each directory target's depth by key", async () => {
		const root = await tempRoot();
		await writeFile(join(root, "x.ts"), "A");
		const { scan, reads, snapshot } = snapshotOf({ kind: "directory", path: root });
		const names = Array.from({ length: 256 }, (_, index) => `file-${index}`);
		let slots = 0;
		const counted = new Proxy(names, {
			get(target, key, receiver) {
				if (typeof key === "string" && /^\d+$/.test(key)) slots++;
				return Reflect.get(target, key, receiver);
			},
		});
		const item = await reads.stat(join(root, "x.ts"), context);
		const stat = reads.stat.bind(reads);
		reads.stat = (path, ctx) => (path === root ? stat(path, ctx) : Promise.resolve(item!));
		reads.list = async () => ({ kind: "listed", names: counted });
		await scan();
		slots = 0;
		await scan();
		expect(slots).toBeLessThan(10 * names.length);
		// 128 directory targets of four files each: each target's path read a few times, not once per path visited.
		let keys = 0;
		const dirs = Array.from({ length: 128 }, (_, index) => join(root, `dir${index}`));
		for (const dir of dirs)
			snapshot.hold({
				kind: "directory",
				get path() {
					keys++;
					return dir;
				},
			});
		const dir = await stat(root, context);
		reads.stat = (path) => Promise.resolve(path.endsWith(".ts") ? item! : dir!);
		reads.list = async () => ({ kind: "listed", names: ["a.ts", "b.ts", "c.ts", "d.ts"] });
		keys = 0;
		await scan();
		expect(keys).toBeLessThan(dirs.length * 20);
	});
});

describe("a parent's listing over a child's pending read, and a let-go in linear work (round 3)", () => {
	it("keeps a file gone whose read was still pending when its directory's parent listing lacked the directory", async () => {
		const root = await tempRoot();
		const sub = join(root, "src");
		const file = join(sub, "x.ts");
		await mkdir(sub);
		await writeFile(file, "A");
		const { snapshot, scan, reads } = snapshotOf({ kind: "directory", path: root }, { kind: "directory", path: sub });
		snapshot.want(file);
		await scan("verify");
		await writeFile(file, "B");
		const read = reads.read.bind(reads);
		const list = reads.list.bind(reads);
		const seen = Promise.withResolvers<void>();
		const release = Promise.withResolvers<void>();
		reads.read = async (path, ctx) => {
			const result = await read(path, ctx);
			if (path === file) {
				seen.resolve();
				await release.promise;
			}
			return result;
		};
		reads.list = async (path, ctx) => {
			if (path !== root) return list(path, ctx);
			await seen.promise;
			await rm(sub, { recursive: true });
			const result = await list(path, ctx);
			// The child's read comes back after the parent's listing found its directory gone.
			setImmediate(() => release.resolve());
			return result;
		};
		await scan("verify");
		reads.read = read;
		reads.list = list;
		await scan("verify");
		await scan("verify");
		expect(snapshot.state(file)).toEqual({ kind: "gone" });
	});

	it("lets go of a tree without a search per departed path", async () => {
		const root = await tempRoot();
		const target: ScanTarget = { kind: "tree", path: root };
		for (let index = 0; index < 256; index++) await mkdir(join(root, `child-${index}`));
		const { snapshot, scan } = snapshotOf(target);
		await scan("verify");
		const includes = Array.prototype.includes;
		let probes = 0;
		Array.prototype.includes = function (this: unknown[], value: unknown, ...rest: [number?]) {
			if (this.length >= 256) probes += this.length;
			return includes.call(this, value, ...rest);
		};
		try {
			snapshot.unhold(target);
		} finally {
			Array.prototype.includes = includes;
		}
		expect(probes).toBeLessThan(10 * 256);
		expect(snapshot.tracked).toBe(0);
	});
});
