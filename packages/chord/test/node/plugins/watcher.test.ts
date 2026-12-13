// Tests of the watcher (slice 7c §5, slice 12 §4, p3 step 0a): dirty marks from the files facets used and from plugin
// directories, `install`, `set`, `base` compared with what the running base artifacts read, a change during a build
// keeping its mark, `node_modules` and `.git` ignored, real file events, the marks as a JSON watchable, and single-file
// plugins' files; the sweep (D136, D154): every save before an apply counts without events, its baselines taken only with
// its marks, every reader's hash, rediscovery of a tree's own directory and of a link renamed over another, the close
// ending it, reads bounded and a want of descriptors never read as a change; an event that changed no plugin's code (a
// file read or touched with the bytes its readers read, a file no build of a built plugin read, a directory still the
// one tracked) marking nothing.

import { execFile } from "node:child_process";
import { EventEmitter } from "node:events";
import type * as Fs from "node:fs";
import { mkdirSync, readdirSync, readFileSync, readlinkSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import type * as FsPromises from "node:fs/promises";
import { chmod, mkdir, readFile, realpath, rename, rm, symlink, utimes, writeFile } from "node:fs/promises";
import type * as Path from "node:path";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { describe, expect, it, vi } from "vitest";
import { BACKGROUND_CONTEXT as context, withAbortSignal } from "../../../src/context/index.ts";
import { contentHash } from "../../../src/node/plugins/base-inputs.ts";
import { type BuiltFacet, createPlugins, discoverPlugins, type PluginRoot } from "../../../src/node/plugins/index.ts";
import { type PluginsState, PluginWatcher } from "../../../src/node/plugins/watcher.ts";
import { Batch } from "../../../src/state/internal.ts";
import { changesOf, delivered } from "../../support.ts";
import { waitFor } from "../../wait-for.ts";
import { makePipe } from "../pipes.ts";
import { KINDS, settleFileEvents, tempRoot, writeFiles, writePlugin } from "./support.ts";

/** The path comparisons against directory `from` (`relative(from, …)`), counted while `from` is set (Astra, ERNDL-1305). */
const comparisons = vi.hoisted(() => ({ from: "", count: 0 }));

vi.mock("node:path", async (importOriginal) => {
	const original = await importOriginal<typeof Path>();
	return {
		...original,
		relative: (from: string, to: string) => {
			if (from === comparisons.from) comparisons.count++;
			return original.relative(from, to);
		},
	};
});

/**
 * Reads the watcher makes held at their open: each `open` of a path in `gates` waits for the next gate the test
 * releases (`hold`), so a test acts while a comparison's read is under way; `opens` counts the opens of each path; an
 * open or a listing (also a synchronous one) of a path in `unavailable` finds no descriptor (`EMFILE`, as when the
 * process is out of them elsewhere); `syncOpens` counts synchronous opens, `syncLists` synchronous listings, `lists`
 * the asynchronous listings of each path (a listing of a path `hold` holds waits too, at its start; one `holdAnswer`
 * holds, once it has its answer); a read of a path in `partial` gives at most 3 bytes at a time.
 */
const reads = vi.hoisted(() => ({
	gates: new Map<string, (() => void)[]>(),
	waiting: new Map<string, Promise<void>[]>(),
	opens: new Map<string, number>(),
	unavailable: new Set<string>(),
	syncOpens: new Map<string, number>(),
	syncLists: new Map<string, number>(),
	lists: new Map<string, number>(),
	partial: new Set<string>(),
	answered: new Map<string, Promise<void>[]>(),
}));

/**
 * The file system as the sweep's tests need it: `deaf` makes `fs.watch` deliver nothing (a watch that works and never
 * reports, as when every event is lost); a stat or lstat of a path in `stats.gates` waits until the test releases it
 * (`statGate`); `stats.counts` counts the stats of each path.
 */
const io = vi.hoisted(() => ({
	deaf: false,
	gates: new Map<string, { readonly entered: () => void; readonly wait: Promise<void> }>(),
	counts: new Map<string, number>(),
}));

vi.mock("node:fs", async (importOriginal) => {
	const actual = await importOriginal<typeof Fs>();
	return {
		...actual,
		watch: (...args: Parameters<typeof Fs.watch>) =>
			io.deaf ? Object.assign(new EventEmitter(), { close() {} }) : actual.watch(...args),
		readdirSync: (...args: Parameters<typeof Fs.readdirSync>) => {
			const path = String(args[0]);
			reads.syncLists.set(path, (reads.syncLists.get(path) ?? 0) + 1);
			if (reads.unavailable.has(path))
				throw Object.assign(new Error("test: no descriptor to spare"), { code: "EMFILE" });
			return actual.readdirSync(...args);
		},
		openSync: (...args: Parameters<typeof Fs.openSync>) => {
			const path = String(args[0]);
			reads.syncOpens.set(path, (reads.syncOpens.get(path) ?? 0) + 1);
			return actual.openSync(...args);
		},
	};
});

vi.mock("node:fs/promises", async (importOriginal) => {
	const actual = await importOriginal<typeof FsPromises>();
	const looked = async (path: string) => {
		io.counts.set(path, (io.counts.get(path) ?? 0) + 1);
		const gate = io.gates.get(path);
		if (gate === undefined) return;
		gate.entered();
		await gate.wait;
	};
	return {
		...actual,
		open: async (path: string, ...rest: [number?]) => {
			reads.opens.set(path, (reads.opens.get(path) ?? 0) + 1);
			const queued = reads.waiting.get(path);
			const gate = queued?.shift();
			if (gate !== undefined) await gate;
			if (reads.unavailable.has(path))
				throw Object.assign(new Error("test: no descriptor to spare"), { code: "EMFILE" });
			const handle = await actual.open(path, ...rest);
			if (reads.partial.has(path)) {
				const read = handle.read.bind(handle) as (...args: unknown[]) => ReturnType<typeof handle.read>;
				// A read gives at most 3 bytes, whatever it asks for (as a read may: only 0 is the end).
				handle.read = ((buffer: Buffer, offset: number, length: number, position: null) =>
					read(buffer, offset, Math.min(length, 3), position)) as typeof handle.read;
			}
			return handle;
		},
		readdir: async (path: string, ...rest: [{ withFileTypes: true }]) => {
			reads.lists.set(path, (reads.lists.get(path) ?? 0) + 1);
			const gate = reads.waiting.get(path)?.shift();
			if (gate !== undefined) await gate;
			if (reads.unavailable.has(path))
				throw Object.assign(new Error("test: no descriptor to spare"), { code: "EMFILE" });
			const listed = await actual.readdir(path, ...rest);
			const after = reads.answered.get(path)?.shift();
			if (after !== undefined) await after;
			return listed;
		},
		stat: async (path: string, ...rest: [Parameters<typeof actual.stat>[1]?]) => {
			await looked(path);
			return actual.stat(path, ...rest);
		},
		lstat: async (path: string, ...rest: [Parameters<typeof actual.lstat>[1]?]) => {
			await looked(path);
			return actual.lstat(path, ...rest);
		},
	};
});

/** Holds the stats of `path` (a sweep's look) until `release`; `entered` resolves once one is held. */
function statGate(path: string): { readonly entered: Promise<void>; release(): void } {
	const entered = Promise.withResolvers<void>();
	const released = Promise.withResolvers<void>();
	io.gates.set(path, { entered: entered.resolve, wait: released.promise });
	return {
		entered: entered.promise,
		release: () => {
			io.gates.delete(path);
			released.resolve();
		},
	};
}

/** Runs `test` with `fs.watch` delivering nothing: only the sweep sees changes. */
async function deaf(test: () => Promise<void>): Promise<void> {
	io.deaf = true;
	try {
		await test();
	} finally {
		io.deaf = false;
	}
}

/** Holds the next `count` reads of `path` at their open; the returned functions release them in order. */
function hold(path: string, count: number): (() => void)[] {
	const releases: (() => void)[] = [];
	const gates: Promise<void>[] = [];
	for (let index = 0; index < count; index++) {
		const gate = Promise.withResolvers<void>();
		gates.push(gate.promise);
		releases.push(gate.resolve);
	}
	reads.waiting.set(path, gates);
	return releases;
}

/** Holds the next listing of `path` once it has its answer; the returned function releases it. */
function holdAnswer(path: string): () => void {
	const gate = Promise.withResolvers<void>();
	reads.answered.set(path, [gate.promise]);
	return gate.resolve;
}

/** How many reads of `path` the watcher opened. */
function opens(path: string): number {
	return reads.opens.get(path) ?? 0;
}

/** A root with plugins `a` (worker), `b` (server) and the contracts fixture, a base directory, and a watcher of both. */
async function watched() {
	const root = await realpath(await tempRoot(["contracts"]));
	const base = await realpath(await tempRoot());
	await writePlugin(root, "a", { "worker.ts": "", "own.ts": "" });
	await writePlugin(root, "b", { "server.ts": "" });
	await settleFileEvents();
	const failures: unknown[] = [];
	const watcher = new PluginWatcher(
		{ roots: [root], base: [base], kinds: KINDS, failed: (error) => failures.push(error), compareFailed: () => {} },
		new Batch(() => {}, undefined),
	);
	const discovery = await discoverPlugins([root], { kinds: KINDS }, context);
	watcher.know(discovery, watcher.discoverySnapshot());
	const contract = join(root, "contracts", "contract.ts");
	const used = (plugin: string, facet: string, files: readonly string[]): BuiltFacet => ({
		kind: "script",
		plugin,
		facet,
		source: "",
		digest: "",
		inputs: files.map((file) => ({ file, hash: "" })),
		copied: [contract],
		tops: [],
		links: [],
		assets: [],
	});
	watcher.built(used("a", "worker", [join(root, "a", "worker.ts"), contract]), watcher.building());
	watcher.built(used("b", "server", [join(root, "b", "server.ts"), contract]), watcher.building());
	await settleFileEvents();
	return { root, base, watcher, failures };
}

describe("the watcher's marks", () => {
	it("dirties every plugin whose facets used a changed file, and the plugin whose directory contains it", async () => {
		const { root, watcher } = await watched();
		watcher.mark(join(root, "contracts", "contract.ts"));
		expect(watcher.value).toEqual({
			dirty: ["a", "b", "contracts"],
			install: [],
			set: false,
			base: [],
		});
		watcher.close();
	});

	it("dirties the plugin of a file in its folder whose name starts with `..`, not the root's set (ERNDL-1588)", async () => {
		const { root, watcher } = await watched();
		watcher.mark(join(root, "a", "..generated", "value.ts"));
		expect(watcher.value).toEqual({ dirty: ["a"], install: [], set: false, base: [] });
		watcher.close();
	});

	it("dirties the plugin of a file no facet read yet; asks for an install for a package.json", async () => {
		const { root, watcher } = await watched();
		watcher.mark(join(root, "a", "new.ts"));
		watcher.mark(join(root, "b", "package.json"));
		expect(watcher.value).toEqual({ dirty: ["a"], install: ["b"], set: false, base: [] });
		// Installed after its discovery (as the component installs): the mark clears, the plugin is dirty (its packages
		// changed).
		const seen = watcher.discoverySnapshot();
		const discovery = await discoverPlugins([root], { kinds: KINDS }, context);
		watcher.know(discovery, seen);
		const b = discovery.plugins.find(({ name }) => name === "b")!;
		watcher.installed(b.package!.top, [b]);
		expect(watcher.value).toEqual({ dirty: ["a", "b"], install: [], set: false, base: [] });
		watcher.close();
	});

	it("asks for discovery for a directory under a root and a facet file at a plugin's top; base for base code", async () => {
		const { root, base, watcher } = await watched();
		watcher.mark(join(root, "c"));
		expect(watcher.value).toMatchObject({ set: true, dirty: [] });
		const seen = watcher.discoverySnapshot();
		watcher.know(await discoverPlugins([root], { kinds: KINDS }, context), seen);
		expect(watcher.value).toMatchObject({ set: false });
		watcher.mark(join(root, "b", "web.tsx"));
		expect(watcher.value).toMatchObject({ set: true, dirty: ["b"] });
		await writeFile(join(base, "core.ts"), "export {};");
		watcher.mark(join(base, "core.ts"));
		await waitFor(() => expect(watcher.value).toMatchObject({ base: [join(base, "core.ts")] }));
		watcher.close();
	});

	it("compares a recorded base file, not its siblings; never under node_modules", async () => {
		const { base, watcher } = await watched();
		const elsewhere = await realpath(await tempRoot());
		await writeFiles(elsewhere, { "entry.ts": "", "sibling.ts": "", "node_modules/react/index.js": "" });
		watcher.recordBase(
			new Map([
				[join(elsewhere, "entry.ts"), hashOf("")],
				[join(elsewhere, "node_modules", "react", "index.js"), hashOf("")],
			]),
		);
		await writeFile(join(elsewhere, "sibling.ts"), "export {};");
		await writeFile(join(elsewhere, "node_modules", "react", "index.js"), "export {};");
		watcher.mark(join(elsewhere, "sibling.ts"));
		watcher.mark(join(elsewhere, "node_modules", "react", "index.js"));
		await new Promise((resolve) => setTimeout(resolve, 100));
		expect(watcher.value).toMatchObject({ base: [] });
		// A real event on the file: its directory is watched.
		await writeFile(join(elsewhere, "entry.ts"), "export {};");
		await settleFileEvents();
		await waitFor(() => expect(watcher.value).toMatchObject({ base: [join(elsewhere, "entry.ts")] }));
		expect(base).not.toBe(elsewhere);
		watcher.close();
	});

	it("asks for the install of every plugin a repository's package.json gives dependencies to; discovery for a facet file in src/", async () => {
		const root = await realpath(await tempRoot());
		await writeFiles(join(root, "suite"), {
			"package.json": JSON.stringify({ chord: { plugins: ["polls", "stats"] } }),
			"polls/server.ts": "",
			"stats/server.ts": "",
		});
		await writeFiles(join(root, "nested"), { "src/server.ts": "", "src/own.ts": "" });
		await settleFileEvents();
		const watcher = new PluginWatcher(
			{ roots: [root], base: [], kinds: KINDS, failed: () => {}, compareFailed: () => {} },
			new Batch(() => {}, undefined),
		);
		watcher.know(await discoverPlugins([root], { kinds: KINDS }, context), watcher.discoverySnapshot());
		// Its repository's metadata: discovery reads it again too.
		watcher.mark(join(root, "suite", "package.json"));
		expect(watcher.value).toMatchObject({ install: ["suite/polls", "suite/stats"], dirty: [], set: true });
		const seen = watcher.discoverySnapshot();
		const discovery = await discoverPlugins([root], { kinds: KINDS }, context);
		watcher.know(discovery, seen);
		const suite = discovery.plugins.filter(({ name }) => name.startsWith("suite/"));
		watcher.installed(suite[0]!.package!.top, suite);
		expect(watcher.value).toMatchObject({ install: [], dirty: ["suite/polls", "suite/stats"] });
		watcher.mark(join(root, "nested", "src", "own.ts"));
		expect(watcher.value).toMatchObject({ set: false, dirty: ["nested", "suite/polls", "suite/stats"] });
		watcher.mark(join(root, "nested", "src", "web.tsx"));
		expect(watcher.value).toMatchObject({ set: true });
		watcher.close();
	});

	it("ignores node_modules and .git", async () => {
		const { root, watcher } = await watched();
		watcher.mark(join(root, "a", "node_modules", "x", "index.js"));
		watcher.mark(join(root, "a", ".git", "HEAD"));
		expect(watcher.value).toEqual({ dirty: [], install: [], set: false, base: [] });
		watcher.close();
	});

	it("keeps the mark of a change during a build: only an unchanged mark clears when applied", async () => {
		const { root, watcher } = await watched();
		watcher.mark(join(root, "a", "own.ts"));
		const snapshot = watcher.snapshot(["a"]);
		// Saved again while the build runs.
		watcher.mark(join(root, "a", "own.ts"));
		watcher.applied(["a"], snapshot);
		expect(watcher.value).toMatchObject({ dirty: ["a"] });
		watcher.applied(["a"], watcher.snapshot(["a"]));
		expect(watcher.value).toMatchObject({ dirty: [] });
		// A discovery that started before a change of the set keeps `set`.
		const seen = watcher.discoverySnapshot();
		watcher.mark(join(root, "d"));
		watcher.know(await discoverPlugins([root], { kinds: KINDS }, context), seen);
		expect(watcher.value).toMatchObject({ set: true });
		watcher.close();
	});

	it("marks from real file events, publishing the marks to a watch", async () => {
		const { root, watcher } = await watched();
		const changes = changesOf(await watcher.watch(context));
		await writeFile(join(root, "a", "node_modules-free.ts"), "export {};");
		await writeFiles(join(root, "b", "node_modules", "pkg"), { "index.js": "" });
		await waitFor(() => expect(watcher.value).toMatchObject({ dirty: ["a"] }));
		await delivered();
		expect(changes.at(-1)).toMatchObject({ kind: "value", value: { dirty: ["a"] } });
		watcher.close();
	});
});

describe("events that change nothing: Windows' reads, attributes, the same bytes, files no build read", () => {
	/**
	 * A root with plugin `a`, its worker facet built from `worker.ts` as it is now, plugin `b` (never built: what it
	 * hears says the events before it were handled), and a watcher of the root.
	 */
	async function builtAsItIs() {
		const root = await realpath(await tempRoot());
		await writePlugin(root, "a", { "worker.ts": "export const a = 1;\n", "lib/util.ts": "export {};\n" });
		await writePlugin(root, "b", { "server.ts": "" });
		await settleFileEvents();
		const watcher = new PluginWatcher(
			{ roots: [root], base: [], kinds: KINDS, failed: () => {}, compareFailed: () => {} },
			new Batch(() => {}, undefined),
		);
		watcher.know(await discoverPlugins([root], { kinds: KINDS }, context), watcher.discoverySnapshot());
		const file = join(root, "a", "worker.ts");
		await builtFrom(watcher, "a", "worker", [file]);
		await handled(root, watcher);
		return { root, file, watcher };
	}

	/**
	 * Waits until the events of the edits so far were handled and their checks ended: a file added to plugin `b` after
	 * them marks `b` (one process's events come in order), then `b`'s mark is cleared.
	 */
	async function handled(root: string, watcher: PluginWatcher): Promise<void> {
		await settleFileEvents();
		await writeFile(join(root, "b", `heard-${crypto.randomUUID()}.ts`), "");
		await waitFor(() => expect(watcher.value).toMatchObject({ dirty: expect.arrayContaining(["b"]) }));
		await watcher.changedBaseNow();
		watcher.applied(["b"], watcher.snapshot(["b"]));
	}

	it("marks nothing for an event of a file its readers read with these bytes; other bytes mark", async () => {
		const { root, file, watcher } = await builtAsItIs();
		// An event whose file keeps its bytes: its times set (as `touch` does; Windows' read sets its access time).
		await utimes(file, new Date(), new Date(Date.now() + 60_000));
		await handled(root, watcher);
		expect(watcher.value).toMatchObject({ dirty: [] });
		await writeFile(file, "export const a = 2;\n");
		await waitFor(() => expect(watcher.value).toMatchObject({ dirty: ["a"] }));
		watcher.close();
	});

	it("reads such a file once while its size and modification time stay", async () => {
		const { root, file, watcher } = await builtAsItIs();
		const before = opens(file);
		await utimes(file, new Date(), new Date(Date.now() + 60_000));
		await handled(root, watcher);
		expect(opens(file)).toBe(before + 1);
		// Only its mode changes: an event, its size and modification time as the check found them.
		await chmod(file, 0o600);
		await handled(root, watcher);
		expect(opens(file)).toBe(before + 1);
		expect(watcher.value).toMatchObject({ dirty: [] });
		watcher.close();
	});

	it("marks nothing for an event of a directory still the one tracked there; a file added in it marks", async () => {
		const { root, watcher } = await builtAsItIs();
		const dir = join(root, "a", "lib");
		await utimes(dir, new Date(), new Date(Date.now() + 60_000));
		await handled(root, watcher);
		expect(watcher.value).toMatchObject({ dirty: [] });
		await writeFile(join(dir, "more.ts"), "export const more = 1;\n");
		await waitFor(() => expect(watcher.value).toMatchObject({ dirty: ["a"] }));
		watcher.close();
	});

	it("marks nothing for a change of a file no build read in a plugin that has builds; one never built marks", async () => {
		const { root, watcher } = await builtAsItIs();
		await writeFile(join(root, "a", "lib", "util.ts"), "export const util = 1;\n");
		await handled(root, watcher);
		expect(watcher.value).toMatchObject({ dirty: [] });
		// Plugin `b` was never built: a change of a file it holds may be what it needs.
		await writeFile(join(root, "b", "server.ts"), "export {};\n");
		await waitFor(() => expect(watcher.value).toMatchObject({ dirty: ["b"] }));
		watcher.close();
	});

	it.skipIf(process.platform !== "win32")("marks nothing for a read, which Windows reports as a change", async () => {
		const { root, file, watcher } = await builtAsItIs();
		readFileSync(file);
		await handled(root, watcher);
		expect(watcher.value).toMatchObject({ dirty: [] });
		watcher.close();
	});
});

describe("install marks: what is installed, compared (ERNDL-1542)", () => {
	for (const later of ["another edit", "the edit taken back"]) {
		it(`keeps the mark when a discovery during the install found ${later}: the install's bytes are no longer the latest`, async () => {
			const root = await tempRoot();
			const snapshot = async (description: string) => {
				await writeFiles(root, { "a/package.json": JSON.stringify({ name: "a", description }), "a/web.ts": "" });
				return discoverPlugins([root], { kinds: ["web"] }, context);
			};
			const [a, b, c] = [
				await snapshot("A"),
				await snapshot("B"),
				await snapshot(later === "another edit" ? "C" : "A"),
			];
			const watcher = new PluginWatcher(
				{ roots: [root], base: [], kinds: ["web"], failed: () => {}, compareFailed: () => {} },
				new Batch(() => {}, undefined),
			);
			watcher.know(a, watcher.discoverySnapshot());
			watcher.mark(join(root, "a", "package.json"));
			expect(watcher.value).toMatchObject({ install: ["a"] });
			// The install's discovery reads B; another discovery reads the later bytes; then the install of B ends.
			watcher.know(b, watcher.discoverySnapshot());
			watcher.know(c, watcher.discoverySnapshot());
			watcher.installed(b.plugins[0]!.package!.top, b.plugins);
			expect(watcher.value).toMatchObject({ install: ["a"] });
			watcher.close();
		});
	}

	it("asks for an install from discoveries alone: a first package.json, an install top's own edit (no event)", async () => {
		const root = await tempRoot();
		const top = { workspaces: ["packages/*"], chord: { plugins: ["packages/*"] } };
		await writeFiles(root, {
			"reader/web.ts": "",
			"suite/package.json": JSON.stringify(top),
			"suite/packages/member/web.ts": "",
			"suite/packages/member/package.json": "{}",
		});
		// An installed root: never watched, so no event comes; only the discoveries compare.
		const watcher = new PluginWatcher(
			{
				roots: [{ path: root, installed: true }],
				base: [],
				kinds: ["web"],
				failed: () => {},
				compareFailed: () => {},
			},
			new Batch(() => {}, undefined),
		);
		const discover = async () => {
			const seen = watcher.discoverySnapshot();
			watcher.know(await discoverPlugins([root], { kinds: ["web"] }, context), seen);
		};
		await discover();
		expect(watcher.value).toMatchObject({ install: [] });
		await writeFiles(root, {
			"reader/package.json": JSON.stringify({ dependencies: { format: "1" } }),
			"suite/package.json": JSON.stringify({ ...top, overrides: { format: "1.1.0" } }),
		});
		await discover();
		expect(watcher.value).toMatchObject({ install: ["reader", "suite/packages/member"] });
		// The edits taken back: the same bytes as installed, nothing to install.
		await writeFiles(root, { "suite/package.json": JSON.stringify(top) });
		await rm(join(root, "reader", "package.json"));
		await discover();
		expect(watcher.value).toMatchObject({ install: [] });
		watcher.close();
	});
});

describe("what a build used, and what a discovery makes stale (ERNDL-1292, ERNDL-1305)", () => {
	/** A built script of `plugin`'s worker facet that read `inputs`. */
	const script = (plugin: string, inputs: readonly string[]): BuiltFacet => ({
		kind: "script",
		plugin,
		facet: "worker",
		source: "",
		digest: "",
		inputs: inputs.map((file) => ({ file, hash: "" })),
		copied: [],
		tops: [],
		links: [],
		assets: [],
	});

	it("marks the readers of a plugin directory no longer discovered; never for a single-file plugin's", async () => {
		const { root, watcher } = await watched();
		await writeFiles(root, { "hello.worker.ts": "" });
		const discovery = await discoverPlugins([root], { kinds: KINDS }, context);
		// A single-file plugin's directory is its root: the files of every plugin there lie in it.
		const withoutHello = discovery.plugins.filter(({ name }) => name !== "hello");
		expect(watcher.markReaders(discovery.plugins, withoutHello)).toEqual([]);
		expect(watcher.value).toMatchObject({ dirty: [] });
		const withoutContracts = discovery.plugins.filter(({ name }) => name !== "contracts");
		expect(watcher.markReaders(discovery.plugins, withoutContracts)).toEqual(["a", "b"]);
		expect(watcher.value).toMatchObject({ dirty: ["a", "b"] });
		watcher.close();
	});

	it("walks no other facet of a plugin one of its facets already marked (Astra, ERNDL-1305 round 1)", async () => {
		const { root, watcher } = await watched();
		const discovery = await discoverPlugins([root], { kinds: KINDS }, context);
		const contracts = join(root, "contracts");
		// a's worker facet copied the contract; its server facet read 1,000 files of its own.
		const own = Array.from({ length: 1_000 }, (_, i) => join(root, "a", `own-${i}.ts`));
		watcher.built({ ...script("a", own), facet: "server" } as BuiltFacet, watcher.building());
		const withoutContracts = discovery.plugins.filter(({ name }) => name !== "contracts");
		comparisons.from = contracts;
		comparisons.count = 0;
		try {
			expect(watcher.markReaders(discovery.plugins, withoutContracts)).toEqual(["a", "b"]);
			// The facets that mark their plugins (a's worker, b's server) compare their two files each; a's server facet,
			// registered after a was marked, is not walked (1,000 comparisons without the skip).
			expect(comparisons.count).toBe(4);
		} finally {
			comparisons.from = "";
		}
		watcher.close();
	});

	it("forgets what a facet used once discovery no longer has it, its plugin's other facets kept", async () => {
		const { root, watcher } = await watched();
		const contract = join(root, "contracts", "contract.ts");
		watcher.built({ ...script("b", [contract]), facet: "server" } as BuiltFacet, watcher.building());
		const found = await discoverPlugins([root], { kinds: KINDS }, context);
		// a's worker facet went (a stays, with no facet), b's server facet stays.
		const discovery = {
			plugins: found.plugins.map((plugin) => (plugin.name === "a" ? { ...plugin, facets: {} } : plugin)),
			problems: [],
		};
		watcher.know(discovery, watcher.discoverySnapshot());
		watcher.applied(["a", "b"], watcher.snapshot(["a", "b"]));
		watcher.mark(contract);
		expect(watcher.value).toMatchObject({ dirty: ["b", "contracts"] });
		watcher.close();
	});

	it("gives a retry mark to a plugin without one, keeping a newer mark it has", async () => {
		const { root, watcher } = await watched();
		watcher.mark(join(root, "b", "server.ts"));
		const snapshot = watcher.snapshot(["a", "b"]);
		watcher.retry(["a", "b"]);
		watcher.applied(["a", "b"], snapshot);
		// a's new mark outlives the snapshot; b's mark is its own change's, which the snapshot covers.
		expect(watcher.value).toMatchObject({ dirty: ["a"] });
		watcher.close();
	});

	it("never marks a build with a change made before it started, while another build ran (Fable FB4)", async () => {
		const { root, watcher } = await watched();
		const contract = join(root, "contracts", "contract.ts");
		const running = watcher.building();
		watcher.mark(contract);
		const later = watcher.snapshot(["d"]);
		watcher.built(script("d", [contract]), watcher.building());
		watcher.applied(["d"], later);
		expect(watcher.value).not.toMatchObject({ dirty: expect.arrayContaining(["d"]) });
		watcher.built(undefined, running);
		watcher.close();
	});

	it("marks a failed build's plugin dirty, a new one's too, and keeps its last successful record", async () => {
		const { root, watcher } = await watched();
		const contract = join(root, "contracts", "contract.ts");
		watcher.built({ kind: "failed", plugin: "f", facet: "worker", errors: ["x"] }, watcher.building());
		expect(watcher.value).toMatchObject({ dirty: ["f"] });
		const snapshot = watcher.snapshot(["f"]);
		watcher.built(script("f", [contract]), watcher.building());
		watcher.applied(["f"], snapshot);
		watcher.built({ kind: "failed", plugin: "f", facet: "worker", errors: ["x"] }, watcher.building());
		watcher.applied(["f"], watcher.snapshot(["f"]));
		watcher.mark(contract);
		expect(watcher.value).toMatchObject({ dirty: ["a", "b", "contracts", "f"] });
		watcher.close();
	});

	it("keeps a change made during a build to a file the build reads first: its mark outlives the build's snapshot", async () => {
		const { root, watcher } = await watched();
		const contract = join(root, "contracts", "contract.ts");
		const snapshot = watcher.snapshot(["c"]);
		const since = watcher.building();
		// Saved after the build read it, before the build said what it read.
		watcher.mark(contract);
		watcher.built(script("c", [contract]), since);
		watcher.applied(["c"], snapshot);
		expect(watcher.value).toMatchObject({ dirty: ["a", "b", "c", "contracts"] });
		// Kept only while a build is under way: a later build is not marked by it.
		const later = watcher.snapshot(["d"]);
		watcher.built(script("d", [contract]), watcher.building());
		watcher.applied(["d"], later);
		expect(watcher.value).not.toMatchObject({ dirty: expect.arrayContaining(["d"]) });
		watcher.close();
	});
});

describe("the watcher and single-file plugins (slice 12 §4)", () => {
	it("dirties a single-file plugin for a change of its file; a file appearing or disappearing at a root's top sets set", async () => {
		const { root, watcher } = await watched();
		await writeFiles(root, { "hello.server.ts": "" });
		// The write's own event is taken before the snapshot (under load it could come during the discovery below and
		// mark `set` after it, as a later change would).
		await waitFor(() => expect(watcher.value).toMatchObject({ set: true }));
		watcher.mark(join(root, "hello.server.ts"));
		expect(watcher.value).toMatchObject({ set: true, dirty: [] });
		const seen = watcher.discoverySnapshot();
		watcher.know(await discoverPlugins([root], { kinds: KINDS }, context), seen);
		expect(watcher.value).toMatchObject({ set: false, dirty: [] });
		// Its own file: only it is dirty (not every plugin of the root its directory is).
		watcher.mark(join(root, "hello.server.ts"));
		expect(watcher.value).toMatchObject({ set: false, dirty: ["hello"] });
		await writeFiles(root, { "hello.web.tsx": "" });
		watcher.mark(join(root, "hello.web.tsx"));
		expect(watcher.value).toMatchObject({ set: true });
		watcher.know(await discoverPlugins([root], { kinds: KINDS }, context), watcher.discoverySnapshot());
		await rm(join(root, "hello.server.ts"));
		watcher.mark(join(root, "hello.server.ts"));
		expect(watcher.value).toMatchObject({ set: true, dirty: ["hello"] });
		watcher.close();
	});
});

describe("the watcher, fix round 1", () => {
	it("never lets an older build's applied snapshot clear a newer edit's mark (Astra)", async () => {
		const { root, watcher } = await watched();
		const file = join(root, "a", "own.ts");
		watcher.mark(file);
		const first = watcher.snapshot(["a"]);
		watcher.mark(file);
		const second = watcher.snapshot(["a"]);
		watcher.applied(["a"], second);
		expect(watcher.value).toMatchObject({ dirty: [] });
		watcher.mark(file);
		watcher.applied(["a"], first);
		expect(watcher.value).toMatchObject({ dirty: ["a"] });
		watcher.close();
	});

	it("drops the install mark of a plugin the next discovery no longer has (example 38)", async () => {
		const { root, watcher } = await watched();
		watcher.mark(join(root, "b", "package.json"));
		expect(watcher.value).toMatchObject({ install: ["b"] });
		await rm(join(root, "b"), { recursive: true });
		const seen = watcher.discoverySnapshot();
		watcher.know(await discoverPlugins([root], { kinds: KINDS }, context), seen);
		expect(watcher.value).toMatchObject({ install: [] });
		watcher.close();
	});

	it.skipIf(process.platform !== "linux")(
		"puts no watch on node_modules or .git (Opus N2): 200 packages add no inotify watch",
		async () => {
			const root = await realpath(await tempRoot());
			const dir = await writePlugin(root, "a", { "worker.ts": "" });
			for (let i = 0; i < 200; i++)
				await writeFiles(join(dir, "node_modules", `pkg${i}`, "lib"), { "index.js": "" });
			await writeFiles(join(dir, ".git", "objects"), { x: "" });
			const before = inotifyWatches();
			const watcher = new PluginWatcher(
				{ roots: [root], base: [], kinds: KINDS, failed: () => {}, compareFailed: () => {} },
				new Batch(() => {}, undefined),
			);
			// The root and the plugin's directory.
			expect(inotifyWatches() - before).toBe(2);
			watcher.close();
		},
	);

	it("watches a directory that appears later, and marks the files in it", async () => {
		const { root, watcher } = await watched();
		await writeFiles(join(root, "a", "lib"), { "first.ts": "" });
		await waitFor(() => expect(watcher.value).toMatchObject({ dirty: ["a"] }));
		// Its watch starts at that event: a write before macOS FSEvents runs it is never reported.
		await settleFileEvents();
		watcher.applied(["a"], watcher.snapshot(["a"]));
		await writeFile(join(root, "a", "lib", "second.ts"), "export {};");
		await settleFileEvents();
		await waitFor(() => expect(watcher.value).toMatchObject({ dirty: ["a"] }));
		watcher.close();
	});
});

describe("the watcher and links", () => {
	it("survives a link loop created under a root (its stat never escapes the callback) and still marks it (Sol)", async () => {
		const { root, watcher } = await watched();
		await symlink("loop", join(root, "a", "loop"));
		await settleFileEvents();
		await waitFor(() => expect(watcher.value).toMatchObject({ dirty: ["a"] }));
		watcher.close();
	});
});

describe("base code compared with what the running bases read (p3 step 0a)", () => {
	/** A watcher of a base directory holding `files` (the server's own code, hashed at its start), and no roots. */
	async function based(files: Readonly<Record<string, string>>) {
		const base = await realpath(await tempRoot());
		await writeFiles(base, files);
		const watcher = new PluginWatcher(
			{ roots: [], base: [base], kinds: KINDS, failed: () => {}, compareFailed: () => {} },
			new Batch(() => {}, undefined),
		);
		await settleFileEvents();
		return { base, watcher };
	}

	/** Waits until the watcher's `base` mark names `files`. */
	async function baseIs(watcher: PluginWatcher, files: readonly string[]): Promise<void> {
		await waitFor(() => expect(watcher.value).toMatchObject({ base: files }));
		await settleFileEvents();
	}

	/** Lets the watch events and the comparisons of the last writes run. */
	async function settled(): Promise<void> {
		await new Promise((resolve) => setTimeout(resolve, 200));
	}

	it("ignores a rewrite with the same bytes; marks a change and clears at its revert", async () => {
		const { base, watcher } = await based({ "core.ts": "export const a = 1;\n" });
		await writeFile(join(base, "core.ts"), "export const a = 1;\n");
		await settled();
		expect(watcher.value).toMatchObject({ base: [] });
		await writeFile(join(base, "core.ts"), "export const a = 2;\n");
		await baseIs(watcher, [join(base, "core.ts")]);
		await writeFile(join(base, "core.ts"), "export const a = 1;\n");
		await baseIs(watcher, []);
		watcher.close();
	});

	it("takes the latest of a burst of writes: a change and its quick revert leave no mark", async () => {
		const { base, watcher } = await based({ "core.ts": "v1" });
		for (let round = 0; round < 20; round++) {
			await writeFile(join(base, "core.ts"), `v${round + 2}`);
			watcher.mark(join(base, "core.ts"));
		}
		await writeFile(join(base, "core.ts"), "v1");
		watcher.mark(join(base, "core.ts"));
		await settled();
		expect(watcher.value).toMatchObject({ base: [] });
		watcher.close();
	});

	it("ignores a swap file; marks a new source file and clears once it is removed", async () => {
		const { base, watcher } = await based({ "core.ts": "" });
		await writeFile(join(base, ".core.ts.swp"), "swap");
		await writeFile(join(base, "notes.md"), "notes");
		await settled();
		expect(watcher.value).toMatchObject({ base: [] });
		await writeFile(join(base, "extra.ts"), "export {};");
		await baseIs(watcher, [join(base, "extra.ts")]);
		await rm(join(base, "extra.ts"));
		await baseIs(watcher, []);
		watcher.close();
	});

	it("finds an edit made between a base build and its watch, with no later event", async () => {
		const { base, watcher } = await based({});
		const elsewhere = await realpath(await tempRoot());
		await writeFiles(elsewhere, { "entry.ts": "edited after the build" });
		watcher.recordBase(new Map([[join(elsewhere, "entry.ts"), hashOf("as built")]]));
		await baseIs(watcher, [join(elsewhere, "entry.ts")]);
		expect(base).not.toBe(elsewhere);
		watcher.close();
	});

	it("watches a base directory removed and recreated, and compares its files", async () => {
		const parent = await realpath(await tempRoot());
		const base = join(parent, "app");
		await writeFiles(base, { "core.ts": "v1", "sub/inner.ts": "inner" });
		const watcher = new PluginWatcher(
			{ roots: [], base: [base], kinds: KINDS, failed: () => {}, compareFailed: () => {} },
			new Batch(() => {}, undefined),
		);
		await settleFileEvents();
		await rename(base, join(parent, "moved"));
		await baseIs(watcher, [join(base, "core.ts"), join(base, "sub", "inner.ts")]);
		await rename(join(parent, "moved"), base);
		await baseIs(watcher, []);
		// Watched again: an edit after it came back is seen, in a subdirectory too.
		await writeFile(join(base, "sub", "inner.ts"), "edited");
		await baseIs(watcher, [join(base, "sub", "inner.ts")]);
		await writeFile(join(base, "sub", "inner.ts"), "inner");
		await baseIs(watcher, []);
		// A subdirectory removed and made again with its file.
		await rm(join(base, "sub"), { recursive: true });
		await baseIs(watcher, [join(base, "sub", "inner.ts")]);
		await mkdir(join(base, "sub"));
		await writeFile(join(base, "sub", "inner.ts"), "inner");
		await baseIs(watcher, []);
		watcher.close();
	});

	it("follows an ancestor of a recorded file moved away and its subtree made again: edit, revert", async () => {
		const { watcher } = await based({});
		const root = await realpath(await tempRoot());
		const file = join(root, "parent", "child", "entry.ts");
		await writeFiles(join(root, "parent", "child"), { "entry.ts": "v1" });
		watcher.recordBase(new Map([[file, hashOf("v1")]]));
		await settled();
		expect(watcher.value).toMatchObject({ base: [] });
		await rename(join(root, "parent"), join(root, "moved"));
		await baseIs(watcher, [file]);
		await writeFiles(join(root, "parent", "child"), { "entry.ts": "v2" });
		await settled();
		expect(watcher.value).toMatchObject({ base: [file] });
		await writeFile(file, "v1");
		await baseIs(watcher, []);
		await writeFile(file, "v3");
		await baseIs(watcher, [file]);
		await writeFile(file, "v1");
		await baseIs(watcher, []);
		watcher.close();
	});

	it("renews the watch of an ancestor removed and made again while the recorded directory is missing", async () => {
		const { watcher } = await based({});
		const root = await realpath(await tempRoot());
		await mkdir(join(root, "a"));
		const file = join(root, "a", "b", "x.ts");
		watcher.recordBase(new Map([[file, hashOf("as built")]]));
		await baseIs(watcher, [file]);
		rmSync(join(root, "a"), { recursive: true });
		mkdirSync(join(root, "a"));
		await settled();
		await writeFiles(join(root, "a", "b"), { "x.ts": "as built" });
		await baseIs(watcher, []);
		await writeFile(file, "edited");
		await baseIs(watcher, [file]);
		watcher.close();
	});

	it.skipIf(process.platform !== "linux")(
		"reads one path in order: a second comparison waits for the first, held at its open, and decides",
		async () => {
			const { watcher } = await based({});
			const root = await realpath(await tempRoot());
			const file = join(root, "held.ts");
			await writeFile(file, "other bytes");
			const [first, second] = hold(file, 2);
			// The first comparison is held at its read; a second one is queued behind it, not reading beside it.
			void watcher.recordBase(new Map([[file, hashOf("as built")]]));
			watcher.mark(file);
			await waitFor(() => expect(opens(file)).toBe(1));
			await settled();
			expect(opens(file)).toBe(1);
			// The first read gets other bytes: marked.
			first!();
			await baseIs(watcher, [file]);
			// Only now does the second read open the file, and it decides: the recorded bytes.
			await waitFor(() => expect(opens(file)).toBe(2));
			await writeFile(file, "as built");
			second!();
			await baseIs(watcher, []);
			watcher.close();
		},
	);

	it.skipIf(process.platform !== "linux")(
		"renews nothing for a burst of attribute changes on an ancestor, and renews at its rename",
		async () => {
			const { watcher } = await based({});
			const root = await realpath(await tempRoot());
			await mkdir(join(root, "ancestor", "dir"), { recursive: true });
			const file = join(root, "ancestor", "dir", "held.ts");
			await writeFile(file, "as built");
			await watcher.recordBase(new Map([[file, hashOf("as built")]]));
			await settled();
			expect(watcher.value).toMatchObject({ base: [] });
			const before = opens(file);
			for (let round = 0; round < 20; round++) {
				await chmod(join(root, "ancestor"), round % 2 === 0 ? 0o700 : 0o755);
				await chmod(join(root, "ancestor", "dir"), round % 2 === 0 ? 0o700 : 0o755);
			}
			await settled();
			// A renewal would compare the file again.
			expect(opens(file)).toBe(before);
			await rename(join(root, "ancestor"), join(root, "moved"));
			await baseIs(watcher, [file]);
			await rename(join(root, "moved"), join(root, "ancestor"));
			await baseIs(watcher, []);
			watcher.close();
		},
	);

	it("keeps a file two bases read with different bytes marked whatever it holds", async () => {
		const { watcher } = await based({});
		const elsewhere = await realpath(await tempRoot());
		const file = join(elsewhere, "shared.ts");
		await writeFiles(elsewhere, { "shared.ts": "first" });
		watcher.recordBase(new Map([[file, hashOf("first")]]));
		watcher.recordBase(new Map([[file, hashOf("second")]]));
		await baseIs(watcher, [file]);
		await writeFile(file, "second");
		await settled();
		expect(watcher.value).toMatchObject({ base: [file] });
		watcher.close();
	});
});

describe('base changes named for a restart (decision "A base change answers restart needed")', () => {
	/** A watcher of the base directory `base` (none: no base directory) and the roots `roots`. */
	function bare(roots: readonly PluginRoot[] = [], base: readonly string[] = []): PluginWatcher {
		return new PluginWatcher(
			{ roots, base, kinds: KINDS, failed: () => {}, compareFailed: () => {} },
			new Batch(() => {}, undefined),
		);
	}

	it("names the files that differ, after the comparisons under way; clears at the revert", async () => {
		const dir = await realpath(await tempRoot());
		await writeFiles(dir, { "main.ts": "v1", "dep.ts": "d1" });
		const watcher = bare();
		await watcher.recordBase(
			new Map([
				[join(dir, "main.ts"), hashOf("v1")],
				[join(dir, "dep.ts"), hashOf("d1")],
			]),
		);
		expect(await watcher.changedBase(context)).toEqual([]);
		await writeFile(join(dir, "dep.ts"), "d2");
		// Asked right after the save: the comparison its event starts (or `mark`'s) is waited for, also by the answer of
		// an apply whose own sweep came first.
		watcher.mark(join(dir, "dep.ts"));
		expect(await watcher.changedBaseNow()).toEqual([join(dir, "dep.ts")]);
		expect(await watcher.changedBase(context)).toEqual([join(dir, "dep.ts")]);
		expect(watcher.value).toMatchObject({ base: [join(dir, "dep.ts")] });
		await writeFile(join(dir, "dep.ts"), "d1");
		watcher.mark(join(dir, "dep.ts"));
		expect(await watcher.changedBaseNow()).toEqual([]);
		expect(await watcher.changedBase(context)).toEqual([]);
		watcher.close();
	});

	it.skipIf(process.platform !== "linux")(
		"waits for a comparison held on a read, and ends at its context's abort; rejects an aborted caller at once",
		async () => {
			const dir = await realpath(await tempRoot());
			const file = join(dir, "main.ts");
			await writeFiles(dir, { "main.ts": "v1" });
			const watcher = bare();
			await watcher.recordBase(new Map([[file, hashOf("v1")]]));
			const [read] = hold(file, 1);
			await writeFile(file, "v2");
			watcher.mark(file);
			await waitFor(() => expect(reads.waiting.get(file)).toEqual([]));
			const controller = new AbortController();
			const aborted = watcher.changedBase(withAbortSignal(controller.signal, context));
			controller.abort(new Error("cancel Apply"));
			await expect(aborted).rejects.toThrow("cancel Apply");
			// An already aborted caller, on the way without a comparison to wait for too (Astra, round 2, must 4).
			await expect(bare().changedBase(withAbortSignal(controller.signal, context))).rejects.toThrow("cancel Apply");
			const waiting = watcher.changedBase(context);
			read!();
			expect(await waiting).toEqual([file]);
			watcher.close();
		},
	);

	it("ends a wait for a comparison under way at the close, answering what it knows (Astra, round 2, must 3)", async () => {
		const dir = await realpath(await tempRoot());
		const file = join(dir, "main.ts");
		await writeFiles(dir, { "main.ts": "v1" });
		const watcher = bare();
		await watcher.recordBase(new Map([[file, hashOf("v1")]]));
		const [read] = hold(file, 1);
		watcher.mark(file);
		await waitFor(() => expect(reads.waiting.get(file)).toEqual([]));
		await writeFile(file, "v2");
		const answer = watcher.changedBaseNow();
		watcher.close();
		expect(await answer).toEqual([]);
		// What the comparison reads after the close is dropped.
		read!();
		await new Promise((resolve) => setTimeout(resolve, 100));
		expect(watcher.value).toMatchObject({ base: [] });
	});

	it.skipIf(process.platform !== "linux")(
		"reads a pipe put where a base file was without waiting for a writer: it differs, no read held (Astra, round 2, must 3)",
		async () => {
			const dir = await realpath(await tempRoot());
			const file = join(dir, "main.ts");
			await writeFiles(dir, { "main.ts": "v1" });
			const watcher = bare();
			await watcher.recordBase(new Map([[file, hashOf("v1")]]));
			makePipe(join(dir, "main.pipe"));
			await rename(join(dir, "main.pipe"), file);
			expect(await watcher.changedBase(context)).toEqual([file]);
			expect(selfHolds(file)).toBe(false);
			watcher.close();
		},
	);

	it("names a source file new in a base directory, also once a later base's record names it (Astra 7, round 1)", async () => {
		const dir = await realpath(await tempRoot());
		const watcher = bare([], [dir]);
		await settleFileEvents();
		const file = join(dir, "new.ts");
		await writeFile(file, "hi");
		await settleFileEvents();
		await waitFor(() => expect(watcher.value).toMatchObject({ base: [file] }));
		await watcher.recordBase(new Map([[file, hashOf("hi")]]));
		expect(watcher.value).toMatchObject({ base: [file] });
		expect(await watcher.changedBase(context)).toEqual([file]);
		watcher.close();
	});

	it("marks both for a file a base read and a plugin owns: the plugin is dirty, the file named", async () => {
		const { root, watcher } = await watched();
		const file = join(root, "a", "own.ts");
		await watcher.recordBase(new Map([[file, hashOf("")]]));
		await writeFile(file, "export const own = 1;");
		watcher.mark(file);
		expect(watcher.value).toMatchObject({ dirty: ["a"] });
		expect(await watcher.changedBase(context)).toEqual([file]);
		watcher.close();
	});

	it.skipIf(process.platform !== "linux")(
		"never watches a root marked installed (an app's shipped plugins, D210); another root is watched",
		async () => {
			const installed = join(await realpath(await tempRoot()), "shipped", "plugins");
			await writePlugin(installed, "a", { "worker.ts": "" });
			const before = inotifyWatches();
			const watcher = bare([{ path: installed, installed: true }]);
			expect(inotifyWatches()).toBe(before);
			watcher.close();
			const own = await realpath(await tempRoot());
			await writePlugin(own, "a", { "worker.ts": "" });
			const watching = bare([own]);
			expect(inotifyWatches()).toBeGreaterThan(before);
			watching.close();
		},
	);

	it("an installed root's plugin linked from outside is built, its target never watched (Astra 8, round 1)", async () => {
		const dir = await realpath(await tempRoot());
		const root = join(dir, "shipped", "plugins");
		await mkdir(root, { recursive: true });
		const external = await writePlugin(dir, "dev-note", { "web.ts": "export default {};" });
		await symlink(external, join(root, "note"), "dir");
		const plugins = createPlugins(
			{
				roots: [{ path: root, installed: true }],
				kinds: { web: { platform: "browser", hostPackages: [] } },
				onError: () => {},
			},
			context,
		);
		try {
			expect((await plugins.scripts("web", context))[0]?.built.kind).toBe("script");
			await writeFile(join(external, "web.ts"), "export default { v: 2 };");
			await new Promise((resolve) => setTimeout(resolve, 250));
			expect(plugins.state.value).toMatchObject({ dirty: [], set: false });
		} finally {
			plugins.close();
		}
	});
});

describe("the marks name the changed base files, kept from comparisons (ERNDL-1315)", () => {
	/** A watcher of the base paths `base` (files or directories) and no roots, whose `fs.watch` delivers nothing. */
	function unwatched(base: readonly string[] = []): PluginWatcher {
		return new PluginWatcher(
			{ roots: [], base, kinds: KINDS, failed: () => {}, compareFailed: () => {} },
			new Batch(() => {}, undefined),
		);
	}

	/** The marks as `PluginsState` (the watcher is a JSON source; `Plugins.state` gives it this type the same way). */
	const marks = (watcher: PluginWatcher) => watcher.value as unknown as PluginsState;

	it("names an edited base file and publishes it to a watch; a second one joins it, in order", async () => {
		await deaf(async () => {
			const dir = await realpath(await tempRoot());
			const [second, first] = [join(dir, "a.ts"), join(dir, "b.ts")];
			await writeFiles(dir, { "a.ts": "a1", "b.ts": "b1" });
			const watcher = unwatched();
			try {
				await watcher.recordBase(
					new Map([
						[first, hashOf("b1")],
						[second, hashOf("a1")],
					]),
				);
				const changes = changesOf(await watcher.watch(context));
				expect(marks(watcher).base).toEqual([]);
				// Each save's event (`mark`) starts its comparison; the list is what the comparisons found.
				await writeFile(first, "b2");
				watcher.mark(first);
				await watcher.changedBaseNow();
				await delivered();
				expect(changes.at(-1)).toMatchObject({ kind: "value", value: { base: [first] } });
				await writeFile(second, "a2");
				watcher.mark(second);
				await watcher.changedBaseNow();
				await delivered();
				expect(changes.at(-1)).toMatchObject({ kind: "value", value: { base: [second, first] } });
			} finally {
				watcher.close();
			}
		});
	});

	it("names a file once that is new in a base directory and differs from a record; a reason gained or lost keeps the list unpublished (round 1)", async () => {
		await deaf(async () => {
			const dir = await realpath(await tempRoot());
			const file = join(dir, "new.ts");
			const watcher = unwatched([dir]);
			try {
				writeFileSync(file, "v1");
				watcher.mark(file);
				expect(await watcher.changedBaseNow()).toEqual([file]);
				const before = marks(watcher).base;
				const changes = changesOf(await watcher.watch(context));
				// A page base read other bytes of it: it is new and it differs (Astra's repro).
				await watcher.recordBase(new Map([[file, hashOf("v0")]]));
				expect(marks(watcher).base).toBe(before);
				expect(await watcher.changedBase(context)).toBe(before);
				// Saved with the bytes the page read: no longer differing, still new.
				writeFileSync(file, "v0");
				watcher.mark(file);
				await watcher.changedBaseNow();
				// Saved again: differing again, still new (Opus's repro).
				writeFileSync(file, "v2");
				watcher.mark(file);
				await watcher.changedBaseNow();
				await delivered();
				expect({ sameArray: marks(watcher).base === before, calls: changes.length }).toEqual({
					sameArray: true,
					calls: 0,
				});
				expect(before).toEqual([file]);
				// Another file new there changes the list: built again, the first (in both sets) still named once.
				const other = join(dir, "other.ts");
				writeFileSync(other, "o1");
				watcher.mark(other);
				await watcher.changedBaseNow();
				await delivered();
				expect(changes).toHaveLength(1);
				expect(changes.at(-1)).toMatchObject({ kind: "value", value: { base: [file, other] } });
			} finally {
				watcher.close();
			}
		});
	});

	it("keeps a file reverted with no event named until the next sweep, which clears it and publishes the empty list", async () => {
		await deaf(async () => {
			const dir = await realpath(await tempRoot());
			const file = join(dir, "main.ts");
			await writeFiles(dir, { "main.ts": "v1" });
			const watcher = unwatched();
			try {
				await watcher.recordBase(new Map([[file, hashOf("v1")]]));
				await writeFile(file, "v2");
				watcher.mark(file);
				await watcher.changedBaseNow();
				const changes = changesOf(await watcher.watch(context));
				await writeFile(file, "v1");
				await new Promise((resolve) => setTimeout(resolve, 100));
				expect(marks(watcher).base).toEqual([file]);
				expect(changes).toEqual([]);
				expect(await watcher.changedBase(context)).toEqual([]);
				await delivered();
				expect(changes.at(-1)).toMatchObject({ kind: "value", value: { base: [] } });
			} finally {
				watcher.close();
			}
		});
	});

	it("reads nothing for a follower: the list stays as the comparisons left it until a sweep finds the edit", async () => {
		await deaf(async () => {
			const dir = await realpath(await tempRoot());
			const file = join(dir, "core.ts");
			await writeFiles(dir, { "core.ts": "v1" });
			const watcher = unwatched([dir]);
			try {
				// Every read of the file and listing of its directory, synchronous ones included.
				const counts = () => ({
					opens: opens(file),
					syncOpens: reads.syncOpens.get(file),
					lists: reads.lists.get(dir),
					syncLists: reads.syncLists.get(dir),
				});
				const before = counts();
				const changes = changesOf(await watcher.watch(context));
				await writeFile(file, "v2");
				for (let look = 0; look < 10; look++) expect(marks(watcher).base).toEqual([]);
				await new Promise((resolve) => setTimeout(resolve, 100));
				expect(counts()).toEqual(before);
				expect(changes).toEqual([]);
				// The sweep reads the file once, for its comparison, and lists its directory once; the follower gets what it
				// found. Its cost is stated, not counted after it: the publication can run before `changedBase` returns.
				expect(await watcher.changedBase(context)).toEqual([file]);
				const swept = { ...before, opens: before.opens + 1, lists: (before.lists ?? 0) + 1 };
				expect(counts()).toEqual(swept);
				await delivered();
				expect(changes.at(-1)).toMatchObject({ kind: "value", value: { base: [file] } });
				// The publication to the follower, and its reads of the marks, read nothing either (round 1).
				for (let look = 0; look < 10; look++) expect(marks(watcher).base).toEqual([file]);
				await new Promise((resolve) => setTimeout(resolve, 100));
				expect(counts()).toEqual(swept);
			} finally {
				watcher.close();
			}
		});
	});

	it("keeps the list's identity while only plugin marks change, and publishes nothing for a comparison that changes no file", async () => {
		await deaf(async () => {
			const { root, base, watcher } = await watched();
			const file = join(base, "core.ts");
			try {
				writeFileSync(file, "v1");
				watcher.mark(file);
				await watcher.changedBaseNow();
				const before = marks(watcher);
				expect(before.base).toEqual([file]);
				watcher.mark(join(root, "a", "own.ts"));
				const after = marks(watcher);
				expect(after).not.toBe(before);
				expect(after.dirty).toEqual(["a"]);
				expect(after.base).toBe(before.base);
				// The answer is the same array.
				expect(await watcher.changedBase(context)).toBe(before.base);
				const changes = changesOf(await watcher.watch(context));
				// A save of the same bytes: its comparison finds what it knew.
				writeFileSync(file, "v1");
				watcher.mark(file);
				await watcher.changedBaseNow();
				await delivered();
				expect(changes).toEqual([]);
				expect(marks(watcher)).toBe(after);
			} finally {
				watcher.close();
			}
		});
	});
});

describe("the sweep: every save before an apply counts, whatever events came (D136)", () => {
	/**
	 * A watcher of `roots` and the base directory `base` that cannot watch: a directory without access in the base
	 * directory makes the first watch fail (`watch_failed`), so only its sweeps see changes. Its failures, and `unlock`
	 * (the directory's access back, for the cleanup).
	 */
	async function blind(roots: readonly string[], base: string) {
		await mkdir(join(base, "locked"));
		await chmod(join(base, "locked"), 0o000);
		const failures: unknown[] = [];
		const watcher = new PluginWatcher(
			{ roots, base: [base], kinds: KINDS, failed: (error) => failures.push(error), compareFailed: () => {} },
			new Batch(() => {}, undefined),
		);
		return { watcher, failures, unlock: () => chmod(join(base, "locked"), 0o700) };
	}

	it("names a base file saved with no event-loop turn before the answer", async () => {
		const base = await realpath(await tempRoot());
		const file = join(base, "core.ts");
		await writeFiles(base, { "core.ts": "export const a = 1;\n" });
		const watcher = new PluginWatcher(
			{ roots: [], base: [base], kinds: KINDS, failed: () => {}, compareFailed: () => {} },
			new Batch(() => {}, undefined),
		);
		await settleFileEvents();
		writeFileSync(file, "export const a = 2;\n");
		expect(await watcher.changedBase(context)).toEqual([file]);
		watcher.close();
	});

	it.skipIf(process.getuid?.() === 0)(
		"with watching failed: a base edit, a source file new in a base directory, a plugin edit and a new facet file are all seen",
		async () => {
			const base = await realpath(await tempRoot());
			const root = await realpath(await tempRoot());
			await writeFiles(base, { "core.ts": "v1" });
			const plugin = await writePlugin(root, "a", { "server.ts": "export default 1;" });
			const { watcher, failures, unlock } = await blind([root], base);
			try {
				expect(failures).toHaveLength(1);
				watcher.know(await discoverPlugins([root], { kinds: KINDS }, context), watcher.discoverySnapshot());
				await builtFrom(watcher, "a", "server", [join(plugin, "server.ts")]);
				await watcher.sweep(context);
				expect(await watcher.changedBase(context)).toEqual([]);
				expect(watcher.value).toMatchObject({ dirty: [], set: false, base: [] });
				await writeFile(join(base, "core.ts"), "v2");
				await writeFile(join(base, "added.ts"), "export {};");
				await writeFile(join(plugin, "server.ts"), "export default 2;");
				await writeFile(join(plugin, "worker.ts"), "export default 3;");
				await writeFile(
					join(plugin, "package.json"),
					JSON.stringify({ name: "a", type: "module", dependencies: { x: "1.0.0" } }),
				);
				await new Promise((resolve) => setTimeout(resolve, 200));
				// No event came: nothing marked until the sweep.
				expect(watcher.value).toMatchObject({ dirty: [], set: false, base: [] });
				await watcher.sweep(context);
				// The package.json edit is discovery's: every build discovers again (D191; plugins: "asks for an install for a
				// package.json edited with no event").
				expect(watcher.value).toMatchObject({ dirty: ["a"], install: [], set: true });
				expect(await watcher.changedBase(context)).toEqual([join(base, "added.ts"), join(base, "core.ts")]);
				expect(watcher.value).toMatchObject({ base: [join(base, "added.ts"), join(base, "core.ts")] });
			} finally {
				watcher.close();
				await unlock();
			}
		},
	);

	it.skipIf(process.getuid?.() === 0)(
		"rebuilds nothing for a plugin file saved with the bytes its build read; other bytes are found at once",
		async () => {
			const root = await realpath(await tempRoot());
			const plugin = await writePlugin(root, "a", { "server.ts": "export default 1;" });
			// Blind: an event would mark the plugin whatever its bytes; this is the sweep's rule alone.
			const { watcher, unlock } = await blind([root], await realpath(await tempRoot()));
			watcher.know(await discoverPlugins([root], { kinds: KINDS }, context), watcher.discoverySnapshot());
			await builtFrom(watcher, "a", "server", [join(plugin, "server.ts")]);
			// Rewritten with the same bytes right after its build: its bytes are compared, not marked.
			writeFileSync(join(plugin, "server.ts"), "export default 1;");
			await watcher.sweep(context);
			expect(watcher.value).toMatchObject({ dirty: [] });
			// The same size, other bytes, right away: found by its bytes, whatever its timestamps say.
			writeFileSync(join(plugin, "server.ts"), "export default 2;");
			await watcher.sweep(context);
			expect(watcher.value).toMatchObject({ dirty: ["a"] });
			watcher.close();
			await unlock();
		},
	);

	it("lets go of the fingerprints of paths no longer tracked: a forgotten facet's files, an unwatched tree's directories", async () => {
		const root = await realpath(await tempRoot());
		const linked = await realpath(await tempRoot());
		const files: Record<string, string> = { "server.ts": "export default 1;" };
		for (let index = 0; index < 50; index++) files[`part${index}.ts`] = `export const v = ${index};`;
		const plugin = await writePlugin(linked, "a", files);
		await mkdir(join(plugin, "nested", "deeper"), { recursive: true });
		await symlink(plugin, join(root, "a"), "dir");
		const watcher = new PluginWatcher(
			{ roots: [root], base: [], kinds: KINDS, failed: () => {}, compareFailed: () => {} },
			new Batch(() => {}, undefined),
		);
		const empty = watcher.tracked;
		watcher.know(await discoverPlugins([root], { kinds: KINDS }, context), watcher.discoverySnapshot());
		await builtFrom(
			watcher,
			"a",
			"server",
			Object.keys(files).map((name) => join(plugin, name)),
		);
		// The facet's 51 files, the linked tree's three directories.
		expect(watcher.tracked).toBe(empty + 51 + 3);
		await rm(join(root, "a"));
		watcher.know(await discoverPlugins([root], { kinds: KINDS }, context), watcher.discoverySnapshot());
		expect(watcher.tracked).toBe(empty);
		watcher.close();
	});
});

describe("the sweep's own mechanics (D154, D172; ERNDL-1294 rounds 3 and 4)", () => {
	/** A watcher of `roots` and `base` (files or directories) whose reads failing for descriptors are kept. */
	function quiet(roots: readonly string[], base: readonly string[]) {
		const unread: { paths: readonly string[]; error: unknown }[] = [];
		const watcher = new PluginWatcher(
			{
				roots,
				base,
				kinds: KINDS,
				failed: () => {},
				compareFailed: (paths, error) => unread.push({ paths, error }),
			},
			new Batch(() => {}, undefined),
		);
		return { watcher, unread };
	}

	it("marks the reader whose bytes are older when another reader of the file was built from newer ones (Opus M2, Astra 2)", async () => {
		await deaf(async () => {
			const root = await realpath(await tempRoot());
			const a = await writePlugin(root, "a", { "server.ts": "export default 1;" });
			await writePlugin(root, "b", { "server.ts": "export default 1;" });
			const shared = join(a, "shared.ts");
			await writeFile(shared, "export const v = 1;");
			const { watcher } = quiet([root], []);
			try {
				watcher.know(await discoverPlugins([root], { kinds: KINDS }, context), watcher.discoverySnapshot());
				await builtFrom(watcher, "a", "server", [join(a, "server.ts"), shared]);
				await builtFrom(watcher, "b", "server", [join(root, "b", "server.ts"), shared]);
				await watcher.sweep(context);
				watcher.applied(["a", "b"], watcher.snapshot(["a", "b"]));
				expect(watcher.value).toMatchObject({ dirty: [] });
				// Saved, then b alone rebuilt from the new bytes: a still runs the old ones.
				await writeFile(shared, "export const v = 2;");
				await builtFrom(watcher, "b", "server", [join(root, "b", "server.ts"), shared]);
				await watcher.sweep(context);
				expect(watcher.value).toMatchObject({ dirty: expect.arrayContaining(["a"]) });
			} finally {
				watcher.close();
			}
		});
	});

	it("marks nothing for a base file a plugin uses that is rewritten with the same bytes (Fable, round 3)", async () => {
		await deaf(async () => {
			const root = await realpath(await tempRoot());
			const base = await realpath(await tempRoot());
			const api = join(base, "api.ts");
			await writeFile(api, "export const v = 1;");
			await writePlugin(root, "a", { "server.ts": "export default 1;" });
			const { watcher } = quiet([root], [api]);
			try {
				watcher.know(await discoverPlugins([root], { kinds: KINDS }, context), watcher.discoverySnapshot());
				await builtFrom(watcher, "a", "server", [join(root, "a", "server.ts"), api]);
				await watcher.sweep(context);
				await writeFile(api, "export const v = 1;");
				await watcher.sweep(context);
				expect(watcher.value).toMatchObject({ dirty: [], base: [] });
			} finally {
				watcher.close();
			}
		});
	});

	it("an aborted sweep consumes nothing: a base edit is found next time (Opus M1, Astra 1)", async () => {
		await deaf(async () => {
			const base = await realpath(await tempRoot());
			const root = await realpath(await tempRoot());
			const file = join(base, "core.ts");
			await writeFiles(base, { "core.ts": "v1" });
			const { watcher } = quiet([root], [file]);
			try {
				await watcher.sweep(context);
				expect(await watcher.changedBaseNow()).toEqual([]);
				await writeFile(file, "v2");
				// The listing of the root is held; the caller leaves before anything is marked.
				const gate = statGate(root);
				const controller = new AbortController();
				const sweeping = watcher.sweep(withAbortSignal(controller.signal, context));
				await gate.entered;
				await new Promise((resolve) => setTimeout(resolve, 50));
				controller.abort(new Error("cancel Apply"));
				await expect(sweeping).rejects.toThrow("cancel Apply");
				gate.release();
				expect(await watcher.changedBase(context)).toEqual([file]);
			} finally {
				watcher.close();
			}
		});
	});

	it("a query beside a sweep that has not marked yet still names the save (Astra 1)", async () => {
		await deaf(async () => {
			const base = await realpath(await tempRoot());
			const root = await realpath(await tempRoot());
			const file = join(base, "core.ts");
			await writeFiles(base, { "core.ts": "v1" });
			const { watcher } = quiet([root], [file]);
			try {
				await watcher.sweep(context);
				await writeFile(file, "v2");
				const gate = statGate(root);
				const sweeping = watcher.sweep(context);
				await gate.entered;
				expect(await watcher.changedBase(context)).toEqual([file]);
				gate.release();
				await sweeping;
				expect(await watcher.changedBase(context)).toEqual([file]);
			} finally {
				watcher.close();
			}
		});
	});

	it("notices a base directory that went and came back (Astra 4)", async () => {
		await deaf(async () => {
			const dir = join(await realpath(await tempRoot()), "base");
			mkdirSync(dir);
			const { watcher } = quiet([], [dir]);
			try {
				expect(await watcher.changedBase(context)).toEqual([]);
				rmSync(dir, { recursive: true });
				expect(await watcher.changedBase(context)).toEqual([]);
				mkdirSync(dir);
				writeFileSync(join(dir, "new.ts"), "added");
				expect(await watcher.changedBase(context)).toEqual([join(dir, "new.ts")]);
			} finally {
				watcher.close();
			}
		});
	});

	it.skipIf(process.platform !== "linux")(
		"takes a pipe put where an empty base file was for a change, also with no writer (Astra 8)",
		async () => {
			const dir = await realpath(await tempRoot());
			const file = join(dir, "empty.ts");
			writeFileSync(file, "");
			const { watcher } = quiet([], [file]);
			try {
				expect(await watcher.changedBase(context)).toEqual([]);
				rmSync(file);
				makePipe(file);
				expect(await watcher.changedBase(context)).toEqual([file]);
			} finally {
				watcher.close();
			}
		},
	);

	it("leaves nothing registered on its close per answer (Astra 7)", async () => {
		const dir = await realpath(await tempRoot());
		const file = join(dir, "f.ts");
		writeFileSync(file, "old");
		const { watcher } = quiet([], [file]);
		const live = new Set<unknown>();
		const add = vi.spyOn(AbortSignal.prototype, "addEventListener").mockImplementation(function (
			this: AbortSignal,
			...args: Parameters<AbortSignal["addEventListener"]>
		) {
			live.add(args[1]);
			return EventTarget.prototype.addEventListener.apply(this, args);
		});
		const remove = vi.spyOn(AbortSignal.prototype, "removeEventListener").mockImplementation(function (
			this: AbortSignal,
			...args: Parameters<AbortSignal["removeEventListener"]>
		) {
			live.delete(args[1]);
			return EventTarget.prototype.removeEventListener.apply(this, args);
		});
		try {
			for (let round = 0; round < 32; round++) {
				writeFileSync(file, String(round));
				expect(await watcher.changedBase(context)).toEqual([file]);
			}
			expect(live.size).toBe(0);
		} finally {
			add.mockRestore();
			remove.mockRestore();
			watcher.close();
		}
	});

	it("lets go of every fingerprint at the close; a closed watcher answers what it knew, reading nothing (Astra 7)", async () => {
		const dir = await realpath(await tempRoot());
		const file = join(dir, "f.ts");
		writeFileSync(file, "abc");
		const { watcher } = quiet([], [dir]);
		expect(watcher.tracked).toBe(2);
		writeFileSync(file, "abcd");
		expect(await watcher.changedBase(context)).toEqual([file]);
		watcher.close();
		io.counts.clear();
		expect(await watcher.changedBase(context)).toEqual([file]);
		expect([watcher.tracked, io.counts.get(file) ?? 0]).toEqual([0, 0]);
	});

	it("holds nothing from a discovery it learns after its close: a linked plugin's tree is not watched (Astra 5, round 5)", async () => {
		const root = await realpath(await tempRoot());
		const dir = await writePlugin(await realpath(await tempRoot()), "p", { "web.ts": "" });
		symlinkSync(dir, join(root, "p"), "dir");
		const discovery = await discoverPlugins([root], { kinds: KINDS }, context);
		const { watcher } = quiet([root], []);
		const seen = watcher.discoverySnapshot();
		watcher.close();
		watcher.know(discovery, seen);
		expect(watcher.tracked).toBe(0);
	});

	it("the close ends a query held in its sweep: it rejects with the close's reason (Astra 5; round 2)", async () => {
		const dir = await realpath(await tempRoot());
		const file = join(dir, "f.ts");
		writeFileSync(file, "v1");
		const { watcher } = quiet([], [file]);
		const [release] = hold(file, 1);
		const before = opens(file);
		try {
			const answer = watcher.changedBase(context).then(
				(files) => ({ files }),
				(error: Error) => ({ error: error.message }),
			);
			await waitFor(() => expect(opens(file)).toBe(before + 1));
			watcher.close();
			const settled = await Promise.race([answer, new Promise((resolve) => setTimeout(() => resolve("held"), 150))]);
			expect(settled).toEqual({ error: "plugins: the watcher closed" });
		} finally {
			release!();
		}
	});

	it("the close ends a query's wait for comparisons after its sweep: it answers what they found (round 2)", async () => {
		await deaf(async () => {
			const dir = await realpath(await tempRoot());
			const file = join(dir, "f.ts");
			writeFileSync(file, "v1");
			const { watcher } = quiet([], [file]);
			// The sweep's read, then an event's comparison queued behind it, held at its open.
			const [sweepRead, eventRead] = hold(file, 2);
			const before = opens(file);
			try {
				writeFileSync(file, "v2");
				const answer = watcher.changedBase(context).then(
					(files) => ({ files }),
					(error: Error) => ({ error: error.message }),
				);
				await waitFor(() => expect(opens(file)).toBe(before + 1));
				watcher.mark(file);
				sweepRead!();
				// The sweep's comparison found the edit and the sweep ended; the event's comparison is held at its read.
				await waitFor(() => expect(opens(file)).toBe(before + 2));
				await new Promise((resolve) => setTimeout(resolve, 50));
				watcher.close();
				const settled = await Promise.race([
					answer,
					new Promise((resolve) => setTimeout(() => resolve("held"), 150)),
				]);
				expect(settled).toEqual({ files: [file] });
			} finally {
				eventRead!();
			}
		});
	});

	it("clears a base file reverted with no event: the sweep's read decides both ways (Astra 1, round 4)", async () => {
		await deaf(async () => {
			const file = join(await realpath(await tempRoot()), "api.ts");
			writeFileSync(file, "old");
			const { watcher } = quiet([], [file]);
			try {
				writeFileSync(file, "changed");
				expect(await watcher.changedBase(context)).toEqual([file]);
				writeFileSync(file, "old");
				expect(await watcher.changedBase(context)).toEqual([]);
			} finally {
				watcher.close();
			}
		});
	});

	it("marks a plugin file saved during its build, after the build read it, with no event (Opus, round 4)", async () => {
		await deaf(async () => {
			const root = await realpath(await tempRoot());
			const plugin = await writePlugin(root, "a", { "server.ts": "export default 1;" });
			const file = join(plugin, "server.ts");
			const { watcher } = quiet([root], []);
			try {
				watcher.know(await discoverPlugins([root], { kinds: KINDS }, context), watcher.discoverySnapshot());
				// The build starts and reads the first bytes; the save comes before it ends, however long after its start.
				const since = watcher.building();
				const read = contentHash(await readFile(file));
				await writeFile(file, "export default 2;");
				watcher.built(
					{
						kind: "script",
						plugin: "a",
						facet: "server",
						source: "",
						digest: "",
						inputs: [{ file, hash: read }],
						copied: [],
						tops: [],
						links: [],
						assets: [],
					},
					since,
				);
				watcher.applied(["a"], watcher.snapshot(["a"]));
				expect(watcher.value).toMatchObject({ dirty: [] });
				await watcher.sweep(context);
				expect(watcher.value).toMatchObject({ dirty: ["a"] });
			} finally {
				watcher.close();
			}
		});
	});

	it("reads an edited base file once per sweep for its comparison and its plugin readers; one it had no descriptor for is read again (Astra 4, round 4)", async () => {
		await deaf(async () => {
			const root = await realpath(await tempRoot());
			const api = join(await realpath(await tempRoot()), "api.ts");
			await writeFile(api, "export const v = 1;");
			await writePlugin(root, "a", { "server.ts": "export default 1;" });
			const { watcher, unread } = quiet([root], [api]);
			try {
				watcher.know(await discoverPlugins([root], { kinds: KINDS }, context), watcher.discoverySnapshot());
				await builtFrom(watcher, "a", "server", [join(root, "a", "server.ts"), api]);
				await watcher.sweep(context);
				expect([watcher.value, await watcher.changedBaseNow()]).toMatchObject([{ dirty: [] }, []]);
				await writeFile(api, "export const v = 2;");
				// No descriptor for it: nothing changes, the sweep reports it.
				reads.unavailable.add(api);
				await watcher.sweep(context);
				expect([watcher.value, await watcher.changedBaseNow()]).toMatchObject([{ dirty: [] }, []]);
				expect(unread.map(({ paths }) => paths)).toEqual([[api]]);
				reads.unavailable.delete(api);
				const before = opens(api);
				await watcher.sweep(context);
				expect(opens(api) - before).toBe(1);
				expect([watcher.value, await watcher.changedBaseNow()]).toMatchObject([{ dirty: ["a"] }, [api]]);
			} finally {
				reads.unavailable.clear();
				watcher.close();
			}
		});
	});

	it("names new base files it had no descriptor for once they can be read, and reports them in one report per sweep (Astra 4, round 4)", async () => {
		await deaf(async () => {
			const dir = await realpath(await tempRoot());
			const { watcher, unread } = quiet([], [dir]);
			const files = ["x.ts", "y.ts", "z.ts"].map((name) => join(dir, name));
			try {
				expect(await watcher.changedBase(context)).toEqual([]);
				for (const file of files) {
					reads.unavailable.add(file);
					writeFileSync(file, "new");
				}
				expect(await watcher.changedBase(context)).toEqual([]);
				expect(unread.map(({ paths }) => paths)).toEqual([files]);
				reads.unavailable.clear();
				expect(await watcher.changedBase(context)).toEqual(files);
				expect(unread).toHaveLength(1);
			} finally {
				reads.unavailable.clear();
				watcher.close();
			}
		});
	});

	it.skipIf(process.platform !== "linux").each(["close", "abort"])(
		"ends the sweep's reads at the %s: reads waiting for a descriptor are dropped, those open closed (Astra 5, round 4)",
		async (how) => {
			await deaf(async () => {
				const dir = await realpath(await tempRoot());
				const files = Array.from({ length: 32 }, (_, index) => join(dir, `${index}.ts`));
				for (const file of files) writeFileSync(file, "old");
				const { watcher } = quiet([], [dir]);
				const releases = files.map((file) => hold(file, 1)[0]!);
				const opened = () => files.reduce((sum, file) => sum + opens(file), 0);
				const controller = new AbortController();
				try {
					for (const file of files) writeFileSync(file, "new");
					const answer = watcher.changedBase(withAbortSignal(controller.signal, context)).then(
						() => "settled",
						() => "settled",
					);
					// Eight reads open (held), the other 24 waiting for a descriptor.
					await waitFor(() => expect(opened()).toBe(8));
					if (how === "close") watcher.close();
					else controller.abort(new Error("cancel Apply"));
					expect(
						await Promise.race([answer, new Promise((resolve) => setTimeout(() => resolve("held"), 150))]),
					).toBe("settled");
					for (const release of releases) release();
					await waitFor(() => expect(files.filter(selfHolds)).toEqual([]));
					expect(opened()).toBe(8);
				} finally {
					for (const release of releases) release();
					for (const file of files) reads.waiting.delete(file);
					watcher.close();
				}
			});
		},
	);

	it("drops an addition removed again with no event: its event's comparison, then the sweep (Astra 1, round 5)", async () => {
		await deaf(async () => {
			const dir = await realpath(await tempRoot());
			const file = join(dir, "new.ts");
			const { watcher } = quiet([], [dir]);
			try {
				writeFileSync(file, "new");
				// Its add event's comparison, its unlink event lost.
				watcher.mark(file);
				expect(await watcher.changedBaseNow()).toEqual([file]);
				rmSync(file);
				expect(await watcher.changedBase(context)).toEqual([]);
			} finally {
				watcher.close();
			}
		});
	});

	it("drops an addition a cancelled sweep compared, removed again before the next (Astra 1, round 5)", async () => {
		await deaf(async () => {
			const dir = await realpath(await tempRoot());
			const [held, fresh] = [join(dir, "held.ts"), join(dir, "new.ts")];
			writeFileSync(held, "v1");
			const { watcher } = quiet([], [dir]);
			try {
				expect(await watcher.changedBase(context)).toEqual([]);
				writeFileSync(fresh, "added");
				const [release] = hold(held, 1);
				const controller = new AbortController();
				const answer = watcher.changedBase(withAbortSignal(controller.signal, context));
				// The new file's comparison finished (base set), the recorded one's read held: the caller leaves.
				await waitFor(() => expect(watcher.value).toMatchObject({ base: [fresh] }));
				controller.abort(new Error("cancel Apply"));
				await expect(answer).rejects.toThrow("cancel Apply");
				rmSync(fresh);
				release!();
				expect(await watcher.changedBase(context)).toEqual([]);
			} finally {
				watcher.close();
			}
		});
	});

	it("tracks a new subtree with the listing its comparison used: a save there after it is named by the next sweep (Astra 2, round 5)", async () => {
		await deaf(async () => {
			const dir = await realpath(await tempRoot());
			const sub = join(dir, "sub");
			const [a, b] = [join(sub, "a.ts"), join(sub, "b.ts")];
			const { watcher } = quiet([], [dir]);
			try {
				expect(await watcher.changedBase(context)).toEqual([]);
				mkdirSync(sub);
				writeFileSync(a, "new A");
				const [release] = hold(a, 1);
				const before = opens(a);
				const first = watcher.changedBase(context);
				await waitFor(() => expect(opens(a)).toBe(before + 1));
				writeFileSync(b, "new B");
				release!();
				expect(await first).toEqual([a]);
				expect(await watcher.changedBase(context)).toEqual([a, b]);
			} finally {
				watcher.close();
			}
		});
	});

	it("tracks a new subtree it could not list unlisted, reports it, and lists it at the next sweep (Astra 2, round 5)", async () => {
		await deaf(async () => {
			const dir = await realpath(await tempRoot());
			const sub = join(dir, "sub");
			const file = join(sub, "a.ts");
			const { watcher, unread } = quiet([], [dir]);
			try {
				expect(await watcher.changedBase(context)).toEqual([]);
				mkdirSync(sub);
				writeFileSync(file, "fresh");
				reads.unavailable.add(sub);
				expect(await watcher.changedBase(context)).toEqual([]);
				expect(unread.map(({ paths }) => paths)).toEqual([[sub]]);
				reads.unavailable.delete(sub);
				expect(await watcher.changedBase(context)).toEqual([file]);
			} finally {
				reads.unavailable.clear();
				watcher.close();
			}
		});
	});

	it("tracks a directory its start's walk could not list unlisted: the next sweep lists it (Astra 2, round 5)", async () => {
		await deaf(async () => {
			const dir = await realpath(await tempRoot());
			const sub = join(dir, "sub");
			const file = join(sub, "a.ts");
			mkdirSync(sub);
			writeFileSync(file, "there");
			reads.unavailable.add(sub);
			const { watcher } = quiet([], [dir]);
			reads.unavailable.delete(sub);
			try {
				// Its start's inventory could not list it either: the file is new to the watcher.
				expect(await watcher.changedBase(context)).toEqual([file]);
			} finally {
				reads.unavailable.clear();
				watcher.close();
			}
		});
	});

	it("sees a file replaced by a directory of the same name, and the files in it (Astra 1, round 6)", async () => {
		await deaf(async () => {
			const dir = await realpath(await tempRoot());
			const feature = join(dir, "feature");
			const file = join(feature, "index.ts");
			writeFileSync(feature, "marker");
			const { watcher } = quiet([], [dir]);
			try {
				expect(await watcher.changedBase(context)).toEqual([]);
				rmSync(feature);
				mkdirSync(feature);
				writeFileSync(file, "added");
				expect([await watcher.changedBase(context), await watcher.changedBase(context)]).toEqual([[file], [file]]);
			} finally {
				watcher.close();
			}
		});
	});

	it("leaves a directory gone before it could be listed out of its parent's listing: made again, it is new (Astra 2, round 6)", async () => {
		await deaf(async () => {
			const dir = await realpath(await tempRoot());
			const feature = join(dir, "feature");
			const file = join(feature, "index.ts");
			const { watcher } = quiet([], [dir]);
			try {
				expect(await watcher.changedBase(context)).toEqual([]);
				mkdirSync(feature);
				const [release] = hold(feature, 1);
				const first = watcher.changedBase(context);
				await waitFor(() => expect(reads.lists.get(feature)).toBe(1));
				rmSync(feature, { recursive: true });
				release!();
				expect(await first).toEqual([]);
				mkdirSync(feature);
				writeFileSync(file, "new");
				expect([await watcher.changedBase(context), await watcher.changedBase(context)]).toEqual([[file], [file]]);
			} finally {
				reads.waiting.delete(feature);
				watcher.close();
			}
		});
	});

	it("leaves a directory gone before it could be listed out of a new parent's listing too (Astra 2, round 6)", async () => {
		await deaf(async () => {
			const dir = await realpath(await tempRoot());
			const feature = join(dir, "outer", "feature");
			const file = join(feature, "index.ts");
			const { watcher } = quiet([], [dir]);
			try {
				expect(await watcher.changedBase(context)).toEqual([]);
				mkdirSync(feature, { recursive: true });
				const [release] = hold(feature, 1);
				const first = watcher.changedBase(context);
				await waitFor(() => expect(reads.lists.get(feature)).toBe(1));
				rmSync(feature, { recursive: true });
				release!();
				expect(await first).toEqual([]);
				mkdirSync(feature);
				writeFileSync(file, "new");
				expect(await watcher.changedBase(context)).toEqual([file]);
			} finally {
				reads.waiting.delete(feature);
				watcher.close();
			}
		});
	});

	it("never lists through a link: a tracked directory replaced by a link into node_modules is gone (Astra 3, round 6)", async () => {
		await deaf(async () => {
			const dir = await realpath(await tempRoot());
			const [feature, dependency] = [join(dir, "feature"), join(dir, "node_modules", "dependency")];
			mkdirSync(dependency, { recursive: true });
			writeFileSync(join(dependency, "index.ts"), "installed");
			mkdirSync(feature);
			const { watcher } = quiet([], [dir]);
			try {
				expect(await watcher.changedBase(context)).toEqual([]);
				rmSync(feature, { recursive: true });
				symlinkSync(dependency, feature, "dir");
				reads.opens.clear();
				reads.lists.clear();
				expect(await watcher.changedBase(context)).toEqual([]);
				expect([opens(join(feature, "index.ts")), reads.lists.get(feature) ?? 0]).toEqual([0, 0]);
			} finally {
				watcher.close();
			}
		});
	});

	it("starts no listing once closed while a directory's check was under way (Astra 5, round 6)", async () => {
		const dir = await realpath(await tempRoot());
		const { watcher } = quiet([], [dir]);
		const gate = statGate(dir);
		try {
			reads.lists.clear();
			const answer = watcher.changedBase(context).then(
				() => "settled",
				() => "settled",
			);
			await gate.entered;
			watcher.close();
			expect(await answer).toBe("settled");
			gate.release();
			// Long past the identity read's end: a listing that went on would have started by then.
			await new Promise((resolve) => setTimeout(resolve, 100));
			expect(reads.lists.get(dir) ?? 0).toBe(0);
		} finally {
			gate.release();
		}
	});

	it("keeps a directory's listing when a second tree's own hold comes (a base directory inside a plugin root; Fable, round 6)", async () => {
		await deaf(async () => {
			const root = await realpath(await tempRoot());
			const lib = join(root, "lib");
			mkdirSync(lib);
			writeFileSync(join(lib, "a.ts"), "export const a = 1;");
			const { watcher } = quiet([root], [lib]);
			try {
				await watcher.sweep(context);
				expect(watcher.value).toMatchObject({ set: false, dirty: [], base: [] });
			} finally {
				watcher.close();
			}
		});
	});

	it("leaves a tracked directory gone between its parent's listing and its own out of the parent's listing (Astra 2, round 7)", async () => {
		await deaf(async () => {
			const dir = await realpath(await tempRoot());
			const feature = join(dir, "feature");
			const file = join(feature, "index.ts");
			mkdirSync(feature);
			const { watcher } = quiet([], [dir]);
			const parent = holdAnswer(dir);
			const [child] = hold(feature, 1);
			try {
				const first = watcher.changedBase(context);
				await waitFor(() => expect([reads.lists.get(dir), reads.lists.get(feature)]).toEqual([1, 1]));
				rmSync(feature, { recursive: true });
				parent();
				child!();
				expect(await first).toEqual([]);
				mkdirSync(feature);
				writeFileSync(file, "export const x = 1;");
				expect([await watcher.changedBase(context), await watcher.changedBase(context)]).toEqual([[file], [file]]);
			} finally {
				parent();
				child!();
				reads.answered.delete(dir);
				reads.waiting.delete(feature);
				watcher.close();
			}
		});
	});

	it.each([
		["an unchanged file read 3 bytes at a time is unchanged", "abcdefghijk", "abcdefghijk", []],
		["bytes appended before the apply are read past a short read", "abc", "abcdefghijk", ["file"]],
	])(
		"ends a file's read at a read of nothing, not a short one: %s (Astra 1, round 7)",
		async (_name, before, now, named) => {
			await deaf(async () => {
				const file = join(await realpath(await tempRoot()), "feature.ts");
				writeFileSync(file, before);
				const { watcher } = quiet([], [file]);
				try {
					writeFileSync(file, now);
					reads.partial.add(file);
					expect(await watcher.changedBase(context)).toEqual(named.map(() => file));
				} finally {
					reads.partial.clear();
					watcher.close();
				}
			});
		},
	);

	it.each(["close", "abort"])(
		"starts no first listing step once the sweep's %s came before its turn (Astra 5, round 7)",
		async (how) => {
			const dir = await realpath(await tempRoot());
			const { watcher } = quiet([], [dir]);
			const controller = new AbortController();
			try {
				io.counts.clear();
				reads.lists.clear();
				const answer = watcher.changedBase(withAbortSignal(controller.signal, context)).catch(() => undefined);
				if (how === "close") watcher.close();
				else controller.abort(new Error("cancel Apply"));
				await answer;
				await new Promise((resolve) => setTimeout(resolve, 50));
				expect([io.counts.get(dir) ?? 0, reads.lists.get(dir) ?? 0]).toEqual([0, 0]);
			} finally {
				watcher.close();
			}
		},
	);

	it("keeps a tracked directory replaced by a file of its name in its parent's listing: one change, not one per sweep (Astra 2, round 7)", async () => {
		await deaf(async () => {
			const root = await realpath(await tempRoot());
			const extra = join(root, "extra");
			mkdirSync(extra);
			const { watcher } = quiet([root], []);
			try {
				watcher.know(await discoverPlugins([root], { kinds: KINDS }, context), watcher.discoverySnapshot());
				rmSync(extra, { recursive: true });
				writeFileSync(extra, "a file now");
				await watcher.sweep(context);
				expect(watcher.value).toMatchObject({ set: true });
				watcher.know(await discoverPlugins([root], { kinds: KINDS }, context), watcher.discoverySnapshot());
				await watcher.sweep(context);
				expect(watcher.value).toMatchObject({ set: false });
			} finally {
				watcher.close();
			}
		});
	});

	it("leaves a child it knows is gone out of what was seen of a parent it could not list (Astra 1, round 8)", async () => {
		await deaf(async () => {
			const dir = await realpath(await tempRoot());
			const sub = join(dir, "sub");
			const file = join(sub, "new.ts");
			mkdirSync(sub);
			const { watcher, unread } = quiet([], [dir]);
			try {
				expect(await watcher.changedBase(context)).toEqual([]);
				rmSync(sub, { recursive: true });
				reads.unavailable.add(dir);
				expect(await watcher.changedBase(context)).toEqual([]);
				expect(unread.map(({ paths }) => paths)).toEqual([[dir]]);
				reads.unavailable.delete(dir);
				mkdirSync(sub);
				writeFileSync(file, "new");
				expect([await watcher.changedBase(context), await watcher.changedBase(context)]).toEqual([[file], [file]]);
			} finally {
				reads.unavailable.clear();
				watcher.close();
			}
		});
	});

	it("never reads base paths given under node_modules or .git (Astra 4, round 5)", async () => {
		await deaf(async () => {
			const dir = await realpath(await tempRoot());
			const [installed, git] = [join(dir, "node_modules", "pkg"), join(dir, ".git")];
			mkdirSync(installed, { recursive: true });
			mkdirSync(git);
			writeFileSync(join(installed, "start.ts"), "a");
			writeFileSync(join(git, "private.js"), "b");
			reads.opens.clear();
			const { watcher } = quiet([], [installed, join(git, "private.js")]);
			try {
				expect(await watcher.changedBase(context)).toEqual([]);
				expect([watcher.tracked, [...reads.opens.keys()].filter((path) => path.startsWith(dir))]).toEqual([0, []]);
			} finally {
				watcher.close();
			}
		});
	});

	it("takes each package.json's hash from discovery: knowing a discovery reads no file (Astra 2, round 4)", async () => {
		const root = await realpath(await tempRoot());
		const plugin = await writePlugin(root, "a", { "server.ts": "export default 1;" });
		const manifest = join(plugin, "package.json");
		const { watcher } = quiet([root], []);
		try {
			const discovery = await discoverPlugins([root], { kinds: KINDS }, context);
			expect(discovery.plugins[0]!.package?.hash).toBe(contentHash(readFileSync(manifest)));
			reads.syncOpens.clear();
			const before = opens(manifest);
			watcher.know(discovery, watcher.discoverySnapshot());
			expect([reads.syncOpens.get(manifest) ?? 0, opens(manifest) - before]).toEqual([0, 0]);
		} finally {
			watcher.close();
		}
	});

	it.skipIf(process.platform !== "linux")(
		"reads with a few descriptors at once: 512 new files at a low descriptor limit are not changes; descriptors exhausted elsewhere are reported, not changes (Astra 6)",
		async () => {
			const dir = await realpath(await tempRoot());
			const script = join(dir, "fds.ts");
			const watcherModule = fileURLToPath(new URL("../../../src/node/plugins/watcher.ts", import.meta.url));
			const state = fileURLToPath(new URL("../../../src/state/internal.ts", import.meta.url));
			const contextModule = fileURLToPath(new URL("../../../src/context/index.ts", import.meta.url));
			await writeFile(
				script,
				[
					'import { closeSync, mkdirSync, openSync, writeFileSync, writeSync } from "node:fs";',
					'import { join } from "node:path";',
					`import { PluginWatcher } from ${JSON.stringify(watcherModule)};`,
					`import { Batch } from ${JSON.stringify(state)};`,
					`import { BACKGROUND_CONTEXT as context } from ${JSON.stringify(contextModule)};`,
					`const base = join(${JSON.stringify(dir)}, "base");`,
					"mkdirSync(base);",
					'for (let index = 0; index < 512; index++) writeFileSync(join(base, index + ".ts"), "same");',
					"const unread = [];",
					"const watcher = new PluginWatcher({ base: [base], roots: [], kinds: [], failed: () => {}, compareFailed: (paths, error) => unread.push([paths.length, error.code]) }, new Batch(() => {}, undefined));",
					"const first = await watcher.changedBase(context);",
					// Every descriptor taken elsewhere in the process, then a real edit: nothing read, no change, reported
					// (by the sweep, and by its event's comparison if that comes first).
					'const edited = openSync(join(base, "0.ts"), "r+");',
					"const taken = [];",
					'try { for (;;) taken.push(openSync("/dev/null", "r")); } catch {}',
					'writeSync(edited, "other", 0);',
					// A directory made needs no descriptor; listing the base directory then finds none.
					'mkdirSync(join(base, "made"));',
					"const exhausted = await watcher.changedBase(context);",
					"for (const fd of [...taken, edited]) closeSync(fd);",
					"const after = await watcher.changedBase(context);",
					"watcher.close();",
					"console.log(JSON.stringify({ first: first.length, exhausted: exhausted.length, unread, after: after.map((path) => path.slice(base.length + 1)) }));",
				].join("\n"),
			);
			const { stdout } = await promisify(execFile)(
				"bash",
				[
					"-c",
					`ulimit -n 256 && ${JSON.stringify(process.execPath)} --conditions=source --experimental-strip-types --no-warnings ${JSON.stringify(script)}`,
				],
				{ timeout: 30_000 },
			);
			const { unread, ...answers } = JSON.parse(stdout.trim());
			expect(answers).toEqual({ first: 0, exhausted: 0, after: ["0.ts"] });
			// The sweep's one report names every path it could not read (the 512 files and the directory); its event's
			// comparison, if that came first, its own (the edited file).
			const sizes = unread.map(([paths]: [number, string]) => paths).sort((a: number, b: number) => a - b);
			expect([[513], [1, 513]]).toContainEqual(sizes);
			expect(unread.every(([, code]: [number, string]) => code === "EMFILE")).toBe(true);
		},
	);
});

/** Marks plugin `name`'s `facet` as built from `files` with their bytes now (a real build's record). */
async function builtFrom(watcher: PluginWatcher, name: string, facet: string, files: readonly string[]) {
	const since = watcher.building();
	const inputs = await Promise.all(files.map(async (file) => ({ file, hash: contentHash(await readFile(file)) })));
	watcher.built(
		{
			kind: "script",
			plugin: name,
			facet,
			source: "",
			digest: "",
			inputs,
			copied: [],
			tops: [],
			links: [],
			assets: [],
		},
		since,
	);
}

/** Whether this process has the file at `path` open (Linux: the links in `/proc/self/fd`). */
function selfHolds(path: string): boolean {
	return readdirSync("/proc/self/fd").some((fd) => {
		try {
			return readlinkSync(`/proc/self/fd/${fd}`) === path;
		} catch {
			return false;
		}
	});
}

/** The hash a base record keeps for a file holding `text`. */
function hashOf(text: string): string {
	return contentHash(new TextEncoder().encode(text));
}

/** The inotify watches this process holds (Linux): one line per watch in its inotify descriptors' fdinfo. */
function inotifyWatches(): number {
	let count = 0;
	for (const fd of readdirSync("/proc/self/fdinfo")) {
		try {
			count += readFileSync(`/proc/self/fdinfo/${fd}`, "utf8")
				.split("\n")
				.filter((line) => line.startsWith("inotify wd:")).length;
		} catch {
			// Closed meanwhile.
		}
	}
	return count;
}
