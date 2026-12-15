// Tests of the file watcher (`file-watcher.ts`): real file events asking for rescans (an edit reported, a revert
// reported back, a read, a touch, a chmod and a same-bytes save reporting nothing), an event without a name rescanning
// its target, a new subdirectory's files found and watched, a tree removed and made again watched anew through its
// ancestors, a plugin folder renamed while watched, sweeps and verifies waiting for a scan that started after them,
// watching that fails leaving the sweeps, nothing under `node_modules` watched, watches made before a scan lists a
// directory (a write right after a listing is an event, and no rescan follows the first scan), a rescan of parts that
// scans nothing else, a skipped directory (its parent's name, no event beneath it rescans a tree, a directory target
// there lists it), and the close.

import { EventEmitter } from "node:events";
import type * as Fs from "node:fs";
import type * as FsPromises from "node:fs/promises";
import { chmod, mkdir, readFile, rename, rm, utimes, writeFile } from "node:fs/promises";
import { join, relative, sep } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { BACKGROUND_CONTEXT as context, withAbortSignal } from "../../../src/context/index.ts";
import { type FileChanges, filesIn } from "../../../src/node/files/file-snapshot.ts";
import { FileWatcher } from "../../../src/node/files/file-watcher.ts";
import { contentHash } from "../../../src/node/plugins/base-inputs.ts";
import { waitFor } from "../../wait-for.ts";
import { settleFileEvents, tempRoot } from "../plugins/support.ts";

/**
 * `fs.watch` as the tests need it: every watch made is recorded with its directory and listener (a test sends an event
 * itself); `deaf` makes new watches deliver nothing (every event lost); `refuse` makes the next watch throw it.
 */
const watches = vi.hoisted(() => ({
	made: [] as {
		readonly dir: string;
		readonly recursive: boolean;
		readonly listener: (event: string, name: string | Buffer | null) => void;
		readonly emitter: EventEmitter;
	}[],
	deaf: false,
	refuse: undefined as NodeJS.ErrnoException | undefined,
	/** Directories every watch of which throws its error (an ancestor without access). */
	denied: new Map<string, NodeJS.ErrnoException>(),
}));

/** The reads opened per path. */
const opened = vi.hoisted(() => new Map<string, number>());

vi.mock("node:fs/promises", async (importOriginal) => {
	const actual = await importOriginal<typeof FsPromises>();
	return {
		...actual,
		open: async (path: string, ...rest: [number]) => {
			opened.set(path, (opened.get(path) ?? 0) + 1);
			return actual.open(path, ...rest);
		},
	};
});

vi.mock("node:fs", async (importOriginal) => {
	const actual = await importOriginal<typeof Fs>();
	return {
		...actual,
		watch: (
			dir: string,
			options: Fs.WatchOptions,
			listener: (event: string, name: string | Buffer | null) => void,
		) => {
			if (watches.refuse !== undefined) {
				const error = watches.refuse;
				watches.refuse = undefined;
				throw error;
			}
			const denied = watches.denied.get(dir);
			if (denied !== undefined) throw denied;
			const emitter = watches.deaf
				? Object.assign(new EventEmitter(), { close() {} })
				: actual.watch(dir, options, listener);
			watches.made.push({ dir, recursive: options.recursive === true, listener, emitter });
			return emitter;
		},
	};
});

/** A watcher recording what it reports. */
function watcherOf() {
	const changes: FileChanges[] = [];
	const failures: unknown[] = [];
	const unread: string[][] = [];
	const watcher = new FileWatcher({
		changed: (each) => changes.push(each),
		failed: (error) => failures.push(error),
		unread: (paths) => unread.push([...paths]),
	});
	const content = () => changes.flatMap((each) => each.content);
	const entries = () => changes.flatMap((each) => each.entries);
	return { watcher, changes, failures, unread, content, entries };
}

/**
 * Runs `act` with `setTimeout` faked, then lets its debounce run out: a scan it asked for has started when this returns
 * (a sweep after it waits for that scan to end, then scans once more).
 */
async function andDebounce(act: () => void | Promise<void>): Promise<void> {
	vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
	try {
		await act();
		vi.advanceTimersByTime(60);
	} finally {
		vi.useRealTimers();
	}
}

/** A time long enough ago that a file modified then is no longer racy. */
const OLD = new Date(Date.now() - 60_000);

/** The hash of `text`'s bytes. */
function hashOf(text: string): string {
	return contentHash(new TextEncoder().encode(text));
}

describe("rescans on events", () => {
	it("reports an edit and its revert from real events; a read, a touch, a chmod and a same-bytes save report nothing", async () => {
		const root = await tempRoot();
		const file = join(root, "a.ts");
		await writeFile(file, "one");
		const seen = watcherOf();
		try {
			seen.watcher.watchTree(root);
			seen.watcher.want(file);
			await seen.watcher.sweep(context);
			await settleFileEvents();
			expect(seen.watcher.state(file)).toEqual({ kind: "file", hash: hashOf("one") });
			const reported = seen.content().length;
			await readFile(file);
			await utimes(file, new Date(), new Date());
			await chmod(file, 0o600);
			await settleFileEvents();
			await seen.watcher.sweep(context);
			expect(seen.content().length).toBe(reported);
			// A save of the same bytes: a scan may read the file between its truncation and its write (a state that was
			// there), but what is there after it is what was before.
			await writeFile(file, "one");
			await settleFileEvents();
			await seen.watcher.sweep(context);
			expect(seen.watcher.state(file)).toEqual({ kind: "file", hash: hashOf("one") });
			await writeFile(file, "two");
			await waitFor(() => expect(seen.watcher.state(file)).toEqual({ kind: "file", hash: hashOf("two") }));
			await writeFile(file, "one");
			await waitFor(() => expect(seen.watcher.state(file)).toEqual({ kind: "file", hash: hashOf("one") }));
		} finally {
			seen.watcher.close();
		}
	});

	it("reads nothing again for reads of files with old access times (Windows reports each as an event)", async () => {
		const root = await tempRoot();
		const files = Array.from({ length: 20 }, (_, index) => join(root, `f${index}.ts`));
		const old = new Date(Date.now() - 2 * 3600_000);
		for (const file of files) {
			await writeFile(file, "x");
			// Old access and modification times: NTFS writes a read's access time back only past an hour.
			await utimes(file, old, old);
		}
		const seen = watcherOf();
		try {
			seen.watcher.watchTree(root);
			for (const file of files) seen.watcher.want(file);
			await seen.watcher.sweep(context);
			const before = files.map((file) => opened.get(file) ?? 0);
			const reported = seen.changes.length;
			for (const file of files) await readFile(file);
			await settleFileEvents();
			await seen.watcher.sweep(context);
			expect(files.map((file) => opened.get(file) ?? 0)).toEqual(before);
			expect(seen.changes.length).toBe(reported);
		} finally {
			seen.watcher.close();
		}
	});

	it("rescans its target for an event without a name (an overflow)", async () => {
		const root = await tempRoot();
		const file = join(root, "a.ts");
		await writeFile(file, "one");
		const seen = watcherOf();
		watches.deaf = true;
		try {
			seen.watcher.watchTree(root);
			seen.watcher.want(file);
			await seen.watcher.sweep(context);
			await writeFile(file, "two");
			const watch = watches.made.findLast((each) => each.dir === root)!;
			watch.listener("change", null);
			await waitFor(() => expect(seen.watcher.state(file)).toEqual({ kind: "file", hash: hashOf("two") }));
		} finally {
			watches.deaf = false;
			seen.watcher.close();
		}
	});

	it("finds a new subdirectory's files and watches it: a later edit there is reported live", async () => {
		const root = await tempRoot();
		const seen = watcherOf();
		try {
			seen.watcher.watchTree(root);
			await seen.watcher.sweep(context);
			await settleFileEvents();
			await mkdir(join(root, "dir", "deep"), { recursive: true });
			const file = join(root, "dir", "deep", "a.ts");
			await writeFile(file, "one");
			await waitFor(() => expect(seen.entries()).toContain(file));
			seen.watcher.want(file);
			await waitFor(() => expect(seen.watcher.state(file)).toEqual({ kind: "file", hash: hashOf("one") }));
			await writeFile(file, "two");
			await waitFor(() => expect(seen.watcher.state(file)).toEqual({ kind: "file", hash: hashOf("two") }));
		} finally {
			seen.watcher.close();
		}
	});

	it("watches a tree removed and made again through its ancestors: an edit after is reported live", async () => {
		const parent = await tempRoot();
		const root = join(parent, "plugins");
		await mkdir(root);
		const file = join(root, "a.ts");
		await writeFile(file, "one");
		const seen = watcherOf();
		try {
			seen.watcher.watchTree(root);
			seen.watcher.want(file);
			await seen.watcher.sweep(context);
			await settleFileEvents();
			await rm(root, { recursive: true });
			await waitFor(() => expect(seen.watcher.state(file)).toEqual({ kind: "gone" }));
			await mkdir(root);
			await writeFile(file, "two");
			await waitFor(() => expect(seen.watcher.state(file)).toEqual({ kind: "file", hash: hashOf("two") }));
			await settleFileEvents();
			await writeFile(file, "three");
			await waitFor(() => expect(seen.watcher.state(file)).toEqual({ kind: "file", hash: hashOf("three") }));
		} finally {
			seen.watcher.close();
		}
	});

	it("lets a plugin folder under a watched tree be renamed, and sees the move", async () => {
		const root = await tempRoot();
		await mkdir(join(root, "notes", "src", "deep"), { recursive: true });
		await writeFile(join(root, "notes", "src", "deep", "a.ts"), "");
		const seen = watcherOf();
		try {
			seen.watcher.watchTree(root);
			await seen.watcher.sweep(context);
			await settleFileEvents();
			await rename(join(root, "notes"), join(root, "renamed"));
			await waitFor(() => expect(seen.entries()).toContain(join(root, "renamed", "src", "deep", "a.ts")));
			expect(seen.entries()).toContain(join(root, "notes", "src", "deep", "a.ts"));
		} finally {
			seen.watcher.close();
		}
	});

	it("watches nothing under node_modules or .git, and rescans nothing for an event there", async () => {
		const root = await tempRoot();
		await mkdir(join(root, "node_modules", "x"), { recursive: true });
		await mkdir(join(root, ".git"), { recursive: true });
		await mkdir(join(root, "src"), { recursive: true });
		const seen = watcherOf();
		watches.made.length = 0;
		try {
			seen.watcher.watchTree(root);
			await seen.watcher.sweep(context);
			const dirs = watches.made.map(({ dir }) => dir);
			expect(dirs.filter((dir) => dir.includes(`${sep}node_modules`) || dir.includes(`${sep}.git`))).toEqual([]);
			expect(dirs).toContain(root);
			await writeFile(join(root, "node_modules", "x", "index.js"), "");
			await settleFileEvents();
			await seen.watcher.sweep(context);
			expect(seen.entries()).toEqual([]);
		} finally {
			seen.watcher.close();
		}
	});
});

describe("sweeps and verifies", () => {
	it("finds every save with every event lost; a verify reads a rewrite that kept an old file's stamp", async () => {
		const root = await tempRoot();
		const file = join(root, "a.ts");
		await writeFile(file, "one");
		const old = new Date(Date.now() - 60_000);
		await utimes(file, old, old);
		const seen = watcherOf();
		watches.deaf = true;
		try {
			seen.watcher.watchTree(root);
			seen.watcher.want(file);
			await seen.watcher.sweep(context);
			await writeFile(file, "two");
			await seen.watcher.sweep(context);
			expect(seen.watcher.state(file)).toEqual({ kind: "file", hash: hashOf("two") });
			await writeFile(file, "one");
			await utimes(file, old, old);
			await seen.watcher.sweep(context);
			await writeFile(file, "two");
			await utimes(file, old, old);
			await seen.watcher.sweep(context);
			expect(seen.watcher.state(file)).toEqual({ kind: "file", hash: hashOf("one") });
			await seen.watcher.verify(context);
			expect(seen.watcher.state(file)).toEqual({ kind: "file", hash: hashOf("two") });
		} finally {
			watches.deaf = false;
			seen.watcher.close();
		}
	});

	it("leaves the sweeps when watching fails: reported once, every save still found", async () => {
		const root = await tempRoot();
		const file = join(root, "a.ts");
		await writeFile(file, "one");
		const seen = watcherOf();
		watches.refuse = Object.assign(new Error("test: no watches left"), { code: "ENOSPC" });
		try {
			seen.watcher.watchTree(root);
			seen.watcher.want(file);
			await seen.watcher.sweep(context);
			expect(seen.failures).toHaveLength(1);
			await writeFile(file, "two");
			await seen.watcher.sweep(context);
			expect(seen.watcher.state(file)).toEqual({ kind: "file", hash: hashOf("two") });
			expect(seen.failures).toHaveLength(1);
		} finally {
			seen.watcher.close();
		}
	});

	it("waits for the first scan before it lists a tree's files; a directory alone covers its own entries", async () => {
		const root = await tempRoot();
		await mkdir(join(root, "src"));
		await writeFile(join(root, "src", "a.ts"), "");
		const other = await tempRoot();
		await writeFile(join(other, "b.ts"), "");
		const seen = watcherOf();
		try {
			seen.watcher.watchTree(root);
			seen.watcher.watchDirectory(other);
			await seen.watcher.scannedOver(root, context);
			expect([...filesIn(seen.watcher.layout(), root)]).toEqual([join(root, "src", "a.ts")]);
			await seen.watcher.scannedOver(other, context);
			expect([...(seen.watcher.layout().names.get(other) ?? [])]).toEqual(["b.ts"]);
		} finally {
			seen.watcher.close();
		}
	});

	it("rejects a wait at its context's abort and at the close; a closed watcher scans nothing", async () => {
		const root = await tempRoot();
		const seen = watcherOf();
		seen.watcher.watchTree(root);
		const controller = new AbortController();
		controller.abort(new Error("cancel Apply"));
		await expect(seen.watcher.sweep(withAbortSignal(controller.signal, context))).rejects.toThrow("cancel Apply");
		const waiting = seen.watcher.verify(context);
		seen.watcher.close();
		await expect(waiting).rejects.toThrow("closed");
		await expect(seen.watcher.sweep(context)).rejects.toThrow("closed");
	});
});

describe("watches, events and waits that cost nothing they need not (round 1)", () => {
	/** A watcher of tree `root` whose stats are counted per path, its first scans and the scans its watches asked for done. */
	async function counted(root: string) {
		const seen = watcherOfCounted();
		seen.watcher.watchTree(root);
		await seen.watcher.sweep(context);
		await seen.watcher.sweep(context);
		seen.stats.clear();
		return seen;
	}

	it("asks for no scan again for an ancestor it may not watch: a skipped watch is no watch made", async () => {
		const root = await tempRoot();
		const tree = join(root, "tree");
		await mkdir(tree);
		watches.denied.set(root, Object.assign(new Error("test: no access"), { code: "EACCES" }));
		// No events (a watch starting may report its own directory on macOS): only the test's sweeps scan.
		watches.deaf = true;
		try {
			// Timers faked while its watches are made: macOS's settling scan of them never comes into the count.
			vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
			let made: Awaited<ReturnType<typeof counted>>;
			try {
				made = await counted(tree);
			} finally {
				vi.useRealTimers();
			}
			const { watcher, stats } = made;
			// A sweep tries the ancestor's watch again; a skipped one asks for no scan after it.
			await andDebounce(() => watcher.sweep(context));
			await watcher.sweep(context);
			expect(stats.get(tree)).toBe(2);
			watcher.close();
		} finally {
			watches.denied.clear();
			watches.deaf = false;
		}
	});

	it("stops watching, reported once, when a watch errs for want of resources", async () => {
		const root = await tempRoot();
		watches.deaf = true;
		try {
			const { watcher, failures } = await counted(root);
			const made = watches.made.findLast(({ dir }) => dir === root)!;
			made.emitter.emit("error", Object.assign(new Error("test: no watches left"), { code: "EMFILE" }));
			made.emitter.emit("error", Object.assign(new Error("test: no watches left"), { code: "EMFILE" }));
			await watcher.verify(context);
			expect(failures).toHaveLength(1);
			watcher.close();
		} finally {
			watches.deaf = false;
		}
	});

	it("asks for no scan for an ancestor's event naming other entries, or for anything under node_modules", async () => {
		const root = await tempRoot();
		const tree = join(root, "tree");
		await mkdir(join(tree, "a"), { recursive: true });
		watches.deaf = true;
		try {
			const { watcher, stats } = await counted(tree);
			await andDebounce(() => {
				const ancestor = watches.made.findLast(({ dir }) => dir === root)!;
				for (let index = 0; index < 5000; index++) ancestor.listener("change", `unrelated-${index}`);
				const own = watches.made.findLast(({ dir }) => dir === tree)!;
				own.listener("change", join("a", "node_modules", "x", "index.js"));
				own.listener("change", "node_modules");
			});
			await watcher.sweep(context);
			expect(stats.get(tree)).toBe(1);
			watcher.close();
		} finally {
			watches.deaf = false;
		}
	});

	// macOS: each batch of watches made gets its own scan once its FSEvents stream is live.
	it.runIf(process.platform === "darwin")(
		"rescans each batch of new watches once they are live, a later batch too",
		async () => {
			const root = await tempRoot();
			const [a, b] = [join(root, "a"), join(root, "b")];
			await mkdir(a);
			await mkdir(b);
			const { watcher, stats } = await counted(a);
			watcher.watchTree(b);
			await watcher.sweep(context);
			stats.clear();
			await waitFor(() => expect([stats.get(a) ?? 0, stats.get(b) ?? 0].every((count) => count > 0)).toBe(true));
			watcher.close();
		},
	);

	it("reads a file wanted while a scan saw it unwanted in the next round", async () => {
		const root = await tempRoot();
		const { watcher } = await counted(root);
		const file = join(root, "file.ts");
		const delay = join(root, "delay.ts");
		await writeFile(file, "B");
		await writeFile(delay, "");
		const stat = watcher.reads.stat.bind(watcher.reads);
		const statted = Promise.withResolvers<void>();
		watcher.reads.stat = async (path, ctx) => {
			const result = await stat(path, ctx);
			if (path === file) statted.resolve();
			if (path === delay) {
				await statted.promise;
				watcher.want(file);
			}
			return result;
		};
		await watcher.sweep(context);
		await waitFor(() => expect(watcher.state(file)).toEqual({ kind: "file", hash: hashOf("B") }));
		watcher.close();
	});

	it("drops the scan of a target let go of before it, and starts no scan for a caller already aborted", async () => {
		const root = await tempRoot();
		const { watcher, stats } = watcherOfCounted();
		await andDebounce(() => {
			watcher.watchTree(root);
			watcher.unwatchTree(root);
		});
		await new Promise((resolve) => setImmediate(resolve));
		expect(stats.size).toBe(0);
		watcher.watchTree(root);
		await watcher.sweep(context);
		await watcher.sweep(context);
		stats.clear();
		const controller = new AbortController();
		controller.abort(new Error("cancel Apply"));
		await expect(watcher.verify(withAbortSignal(controller.signal, context))).rejects.toThrow("cancel Apply");
		expect(stats.size).toBe(0);
		watcher.close();
	});
});

describe("one scan for a start: watches before listings, rescans of parts, skipped directories", () => {
	/** The paths `watcher` lists from now on, in order, each with whether a watch of it was there before its listing. */
	function listings(watcher: FileWatcher): { readonly path: string; readonly watched: boolean }[] {
		const seen: { path: string; watched: boolean }[] = [];
		const list = watcher.reads.list.bind(watcher.reads);
		watcher.reads.list = (path, ctx) => {
			seen.push({ path, watched: watches.made.some(({ dir }) => dir === path) });
			return list(path, ctx);
		};
		return seen;
	}

	it.skipIf(process.platform === "win32" || process.platform === "darwin")(
		"watches each directory of a tree before its first scan lists it, so that scan is the only one: a write right after a listing is its watch's event",
		async () => {
			const root = await tempRoot();
			const sub = join(root, "src");
			await mkdir(sub);
			await writeFile(join(sub, "a.ts"), "");
			const seen = watcherOf();
			try {
				const listed = listings(seen.watcher);
				const list = seen.watcher.reads.list.bind(seen.watcher.reads);
				const late = join(sub, "late.ts");
				// A write right after `src` was listed, before the scan committed: no listing has it, its watch does.
				seen.watcher.reads.list = async (path, ctx) => {
					const answer = await list(path, ctx);
					if (path === sub) await writeFile(late, "");
					return answer;
				};
				seen.watcher.watchTree(root);
				await seen.watcher.scannedOver(root, context);
				expect(listed).toEqual([
					{ path: root, watched: true },
					{ path: sub, watched: true },
				]);
				await waitFor(() => expect(seen.entries()).toContain(late));
				seen.watcher.reads.list = list;
				// Its event's rescan, and nothing for the watches made.
				await settleFileEvents();
				await seen.watcher.sweep(context);
				const counted = listed.length;
				await settleFileEvents();
				expect(listed.length).toBe(counted);
			} finally {
				seen.watcher.close();
			}
		},
	);

	it("rescans the parts asked for, not the trees covering them: a change there is seen, one elsewhere waits for its scan", async () => {
		const root = await tempRoot();
		await mkdir(join(root, "a"));
		await mkdir(join(root, "b"));
		watches.deaf = true;
		try {
			const seen = watcherOf();
			seen.watcher.watchTree(root);
			await seen.watcher.sweep(context);
			const listed = listings(seen.watcher);
			await writeFile(join(root, "a", "x.ts"), "");
			await writeFile(join(root, "b", "y.ts"), "");
			await seen.watcher.rescan([{ kind: "tree", path: join(root, "a") }], context);
			expect([...filesIn(seen.watcher.layout(), root)]).toEqual([join(root, "a", "x.ts")]);
			expect(listed.map(({ path }) => path)).toEqual([join(root, "a")]);
			await seen.watcher.sweep(context);
			expect([...filesIn(seen.watcher.layout(), root)].sort()).toEqual([
				join(root, "a", "x.ts"),
				join(root, "b", "y.ts"),
			]);
			seen.watcher.close();
		} finally {
			watches.deaf = false;
		}
	});

	it("skips a directory's contents: it stays its parent's name, no event beneath it rescans the tree; a directory target there lists it; unskipped, a rescan finds them", async () => {
		const root = await tempRoot();
		const tests = join(root, "p", "test");
		await mkdir(tests, { recursive: true });
		await writeFile(join(root, "p", "worker.ts"), "");
		await writeFile(join(tests, "a.test.ts"), "");
		const seen = watcherOf();
		// No events but those the case sends: on macOS the setup's own come late, and one naming the root makes its watch
		// anew, which asks for scans of the tree the count below would see.
		watches.deaf = true;
		try {
			// Timers faked while its watches are made: macOS's settling scan of them never comes into the count.
			vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
			try {
				seen.watcher.watchTree(root);
				await seen.watcher.sweep(context);
				vi.clearAllTimers();
			} finally {
				vi.useRealTimers();
			}
			// Events as the tree's watches name them: its one recursive watch (Windows, macOS), else its directory's own. One
			// reaching no watch would make the count below pass for nothing.
			const watching = watches.made.findLast(({ dir }) => dir === root)!.recursive ? root : join(root, "p");
			const changed = (path: string) => {
				const at = watches.made.filter(({ dir }) => dir === watching);
				expect(at).not.toHaveLength(0);
				for (const { listener } of at) listener("rename", relative(watching, path));
			};
			expect([...filesIn(seen.watcher.layout(), root)].sort()).toEqual([
				join(tests, "a.test.ts"),
				join(root, "p", "worker.ts"),
			]);
			seen.watcher.skip(new Set([tests]));
			expect([...filesIn(seen.watcher.layout(), root)]).toEqual([join(root, "p", "worker.ts")]);
			// It stays its parent's entry; nothing beneath it is kept: no target covers it, so nothing is known there.
			expect(seen.watcher.layout().names.get(join(root, "p"))?.has("test")).toBe(true);
			expect(seen.watcher.state(tests)).toEqual({ kind: "other" });
			expect(seen.watcher.state(join(tests, "a.test.ts"))).toBeUndefined();
			const listed = listings(seen.watcher);
			// An event beneath it (as a recursive watch names one) asks for no scan: the sweep after it is the only one
			// listing the root.
			await writeFile(join(tests, "b.test.ts"), "");
			await andDebounce(() => changed(join(tests, "b.test.ts")));
			await seen.watcher.sweep(context);
			expect(listed.filter(({ path }) => path === root)).toHaveLength(1);
			// One beside it does.
			await writeFile(join(root, "p", "test-notes.md"), "");
			changed(join(root, "p", "test-notes.md"));
			await waitFor(() => expect(seen.entries()).toContain(join(root, "p", "test-notes.md")));
			expect(seen.entries()).not.toContain(join(tests, "b.test.ts"));
			expect(listed.map(({ path }) => path)).not.toContain(tests);
			// A test file a facet reads: its directory watched alone.
			seen.watcher.watchDirectory(tests);
			await seen.watcher.sweep(context);
			expect([...(seen.watcher.layout().names.get(tests) ?? [])].sort()).toEqual(["a.test.ts", "b.test.ts"]);
			seen.watcher.unwatchDirectory(tests);
			seen.watcher.skip(new Set());
			await seen.watcher.sweep(context);
			expect([...filesIn(seen.watcher.layout(), root)]).toContain(join(tests, "b.test.ts"));
		} finally {
			watches.deaf = false;
			seen.watcher.close();
		}
	});
});

describe("rescans of parts keep a directory's listing true to its entries", () => {
	it("names a file a reread found new in its directory's listing: removed before a verify, it is gone", async () => {
		const root = await tempRoot();
		const file = join(root, "new.ts");
		watches.deaf = true;
		const { watcher } = watcherOf();
		try {
			watcher.watchTree(root);
			watcher.want(file);
			await watcher.verify(context);
			await writeFile(file, "hi");
			await watcher.reread([file], context);
			expect(watcher.state(file)?.kind).toBe("file");
			expect([...filesIn(watcher.layout(), root)]).toEqual([file]);
			await rm(file);
			await watcher.verify(context);
			expect(watcher.state(file)).toEqual({ kind: "gone" });
		} finally {
			watches.deaf = false;
			watcher.close();
		}
	});

	it("drops from its directory's listing a file a reread found gone", async () => {
		const root = await tempRoot();
		const file = join(root, "new.ts");
		await writeFile(file, "hi");
		watches.deaf = true;
		const { watcher } = watcherOf();
		try {
			watcher.watchTree(root);
			watcher.want(file);
			await watcher.verify(context);
			await rm(file);
			await watcher.reread([file], context);
			expect([...filesIn(watcher.layout(), root)]).toEqual([]);
		} finally {
			watches.deaf = false;
			watcher.close();
		}
	});

	it("joins a held directory a tree covers, its parents new, to the listings: removed, a verify finds it gone", async () => {
		const root = await tempRoot();
		const file = join(root, "new", "dir", "x.ts");
		watches.deaf = true;
		const { watcher } = watcherOf();
		try {
			watcher.watchTree(root);
			await watcher.verify(context);
			await mkdir(join(root, "new", "dir"), { recursive: true });
			await writeFile(file, "one");
			watcher.want(file);
			watcher.watchDirectory(join(root, "new", "dir"));
			await watcher.rescan([{ kind: "directory", path: join(root, "new", "dir") }], context);
			expect(watcher.state(file)?.kind).toBe("file");
			await rm(join(root, "new"), { recursive: true });
			await watcher.verify(context);
			expect(watcher.state(file)).toEqual({ kind: "gone" });
		} finally {
			watches.deaf = false;
			watcher.close();
		}
	});

	it("joins a subtree part, its parent new too, to the listings: removed, a verify finds it gone", async () => {
		const root = await tempRoot();
		const file = join(root, "new", "dir", "x.ts");
		watches.deaf = true;
		const { watcher } = watcherOf();
		try {
			watcher.watchTree(root);
			await watcher.verify(context);
			await mkdir(join(root, "new", "dir"), { recursive: true });
			await writeFile(file, "one");
			watcher.want(file);
			await watcher.rescan([{ kind: "tree", path: join(root, "new", "dir") }], context);
			expect(watcher.state(file)?.kind).toBe("file");
			expect([...filesIn(watcher.layout(), root)]).toEqual([file]);
			await rm(join(root, "new"), { recursive: true });
			await watcher.verify(context);
			expect(watcher.state(file)).toEqual({ kind: "gone" });
		} finally {
			watches.deaf = false;
			watcher.close();
		}
	});

	it("keeps a skipped directory its parent's name, held alone and scanned, and nothing beneath it in a tree", async () => {
		const root = await tempRoot();
		const tests = join(root, "p", "test");
		await mkdir(tests, { recursive: true });
		await writeFile(join(tests, "fixture.ts"), "one");
		watches.deaf = true;
		const { watcher } = watcherOf();
		try {
			watcher.watchTree(root);
			await watcher.verify(context);
			watcher.skip(new Set([tests]));
			watcher.watchDirectory(tests);
			await watcher.rescan([{ kind: "directory", path: tests }], context);
			expect(watcher.layout().names.get(join(root, "p"))?.has("test")).toBe(true);
			expect([...(watcher.layout().names.get(tests) ?? [])]).toEqual(["fixture.ts"]);
			watcher.unwatchDirectory(tests);
			expect(watcher.layout().names.get(join(root, "p"))?.has("test")).toBe(true);
			expect(watcher.layout().names.get(tests)).toBeUndefined();
		} finally {
			watches.deaf = false;
			watcher.close();
		}
	});

	it("rescans the new directories on the way to a part as a whole, each named by its parent's listing", async () => {
		const root = await tempRoot();
		watches.deaf = true;
		const seen = watcherOf();
		try {
			seen.watcher.watchTree(root);
			await seen.watcher.sweep(context);
			const file = join(root, "a", "b", "c.ts");
			await mkdir(join(root, "a", "b"), { recursive: true });
			await writeFile(file, "");
			await seen.watcher.rescan([{ kind: "directory", path: join(root, "a", "b") }], context);
			expect([...filesIn(seen.watcher.layout(), root)]).toEqual([file]);
			expect(seen.entries()).toContain(file);
		} finally {
			watches.deaf = false;
			seen.watcher.close();
		}
	});
});

describe("a reread (round 3)", () => {
	it("reads the asked paths whatever their stamps and answers those it read; one whose read finds no descriptor is none", async () => {
		const root = await tempRoot();
		const sub = join(root, "src");
		const file = join(sub, "x.ts");
		await mkdir(sub);
		await writeFile(file, "AAAA");
		await utimes(file, OLD, OLD);
		// No events, and the scans its new watches asked for done: nothing scans between the edit and its old stamp.
		watches.deaf = true;
		try {
			const { watcher } = watcherOf();
			watcher.watchTree(root);
			watcher.want(file);
			await watcher.verify(context);
			await watcher.sweep(context);
			// Same size, the old stamp put back: a sweep trusts it, a reread reads it.
			await writeFile(file, "BBBB");
			await utimes(file, OLD, OLD);
			await watcher.sweep(context);
			expect(watcher.state(file)).toEqual({ kind: "file", hash: hashOf("AAAA") });
			expect([...(await watcher.reread([file], context))]).toEqual([file]);
			expect(watcher.state(file)).toEqual({ kind: "file", hash: hashOf("BBBB") });
			const read = watcher.reads.read.bind(watcher.reads);
			watcher.reads.read = (path, ctx) =>
				path === file
					? Promise.resolve({
							kind: "unknown",
							error: Object.assign(new Error("test: EMFILE"), { code: "EMFILE" }),
						})
					: read(path, ctx);
			expect([...(await watcher.reread([file], context))]).toEqual([]);
			watcher.reads.read = read;
			expect([...(await watcher.reread([file], context))]).toEqual([file]);
			watcher.close();
		} finally {
			watches.deaf = false;
		}
	});
});

describe("a reread's absences and a rejected one (round 4)", () => {
	/** A watcher of tree `root` wanting its `src/package.json`, old enough not to be racy, its first scans done. */
	async function rereading() {
		const root = await tempRoot();
		const sub = join(root, "src");
		const file = join(sub, "package.json");
		await mkdir(sub);
		await writeFile(file, "{}");
		await utimes(file, OLD, OLD);
		const seen = watcherOf();
		seen.watcher.watchTree(root);
		seen.watcher.want(file);
		await seen.watcher.verify(context);
		await seen.watcher.sweep(context);
		return { ...seen, sub, file };
	}

	it("answers a path its scan found absent with no entry changing: a listing already without it, its folder gone", async () => {
		const listed = await rereading();
		await rm(listed.file);
		await listed.watcher.verify(context);
		expect([...(await listed.watcher.reread([listed.file], context))]).toEqual([listed.file]);
		listed.watcher.close();
		const removed = await rereading();
		await rm(removed.sub, { recursive: true });
		expect([...(await removed.watcher.reread([removed.file], context))]).toEqual([removed.file]);
		expect(removed.watcher.state(removed.file)).toEqual({ kind: "gone" });
		removed.watcher.close();
	});

	it("asks for nothing when its caller had already given up: the next sweep reads no old file again", async () => {
		const { watcher, file } = await rereading();
		const before = opened.get(file) ?? 0;
		const controller = new AbortController();
		controller.abort(new Error("test: gave up"));
		await expect(watcher.reread([file], withAbortSignal(controller.signal, context))).rejects.toThrow("gave up");
		await watcher.sweep(context);
		expect(opened.get(file) ?? 0).toBe(before);
		watcher.close();
	});
});

/** A watcher whose stats are counted per path. */
function watcherOfCounted() {
	const seen = watcherOf();
	const stats = new Map<string, number>();
	const stat = seen.watcher.reads.stat.bind(seen.watcher.reads);
	seen.watcher.reads.stat = (path, ctx) => {
		stats.set(path, (stats.get(path) ?? 0) + 1);
		return stat(path, ctx);
	};
	return { ...seen, stats };
}
