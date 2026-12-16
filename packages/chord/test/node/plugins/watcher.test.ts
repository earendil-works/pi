// Tests of the plugins' marks (`watcher.ts`; the file watcher's decision): a plugin dirty while what runs of it differs
// from disk, both ways (a read, a touch, a chmod and a same-bytes save mark nothing; an edit marks; its revert clears;
// an edit during a build of what the build read is dirty after its rollout; a file added anywhere in its folder; a
// quick same-size rewrite); nothing for a plugin's test folder, but a test file its facet imports; a repository of two
// plugins sharing a lib; a file added in a shared directory a facet reads from; never built only once its kind's set
// exists; another plugin record than it was built as; the latched marks (a failed build, a superseded facet, readers of
// a removed plugin directory, an install's rebuild) and their count; `set` raised where discovery looks (a changed
// `package.json` too) and cleared by a discovery after it; base code through the marks and `changedBase`; an installed
// root never watched; the marks published once per change; the close; and what a build keeps until it runs.

import { chmod, readFile, realpath, rm, symlink, utimes, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { BACKGROUND_CONTEXT as context } from "../../../src/context/index.ts";
import { contentHash } from "../../../src/node/plugins/base-inputs.ts";
import { type BuiltFacet, buildFacet } from "../../../src/node/plugins/build.ts";
import {
	chooseAmong,
	discoverPlugins,
	type Plugin,
	type PluginChoice,
	type PluginRoot,
} from "../../../src/node/plugins/discover.ts";
import { type PluginsState, PluginWatcher } from "../../../src/node/plugins/watcher.ts";
import { Batch } from "../../../src/state/internal.ts";
import { changesOf, delivered, expectCollected } from "../../support.ts";
import { waitFor } from "../../wait-for.ts";
import { KINDS, settleFileEvents, tempRoot, writeFiles, writePlugin } from "./support.ts";

/** The marks `watcher` holds now (its value is a `PluginsState`). */
function marksOf(watcher: PluginWatcher): PluginsState {
	return watcher.value as unknown as PluginsState;
}

/** A watcher of `roots` (and `base`), driven as the plugins component drives it. */
function watcherOf(roots: readonly PluginRoot[], base: readonly string[] = []) {
	const watcher = new PluginWatcher(
		{ roots, base, kinds: KINDS, failed: () => {}, compareFailed: () => {} },
		new Batch(() => {}, undefined),
	);
	const paths = roots.map((root) => (typeof root === "string" ? root : root.path));
	/**
	 * Discovers the roots again, after their first scans, chooses among the plugins by `choices` (none: every one loads)
	 * and hands the result to the watcher.
	 */
	const discover = async (choices: ReadonlyMap<string, PluginChoice> = new Map()) => {
		await watcher.treesScanned(context);
		const seen = watcher.discoverySnapshot();
		const discovery = chooseAmong(await discoverPlugins(roots, { kinds: KINDS }, context), choices);
		watcher.know(discovery, seen);
		return discovery;
	};
	/** Plugin `name` as the last discovery found it. */
	const plugin = async (name: string): Promise<Plugin> => {
		const found = (await discoverPlugins(roots, { kinds: KINDS }, context)).plugins.find(
			(each) => each.name === name,
		);
		if (found === undefined) throw new Error(`no plugin ${name}`);
		return found;
	};
	/**
	 * A build of `name`'s `kind` facet that reads `files` (now, or as `read` gives their bytes) and copies `copied`:
	 * `building` before, `built` after, as `#buildOne` does (again when `built` asks for it).
	 */
	const build = async (
		name: string,
		kind: string,
		files: readonly string[],
		options: { copied?: readonly string[]; links?: readonly string[]; read?: () => Promise<void> } = {},
	): Promise<BuiltFacet> => {
		const at = await plugin(name);
		for (;;) {
			const start = await watcher.building(at, context);
			await options.read?.();
			const inputs = await Promise.all(
				files.map(async (file) => ({ file, hash: contentHash(await readFile(file)) })),
			);
			const built: BuiltFacet = {
				kind: "script",
				plugin: name,
				facet: kind,
				source: "",
				digest: "",
				inputs,
				copied: options.copied ?? [],
				tops: [],
				links: options.links ?? [],
				assets: [],
			};
			if ((await watcher.built(at, built, start, context)) === "kept") return built;
		}
	};
	/** `facets` run everywhere (`kinds`: their first sets made). */
	const run = async (facets: readonly BuiltFacet[], kinds: readonly string[] = []) => {
		const plugins = await Promise.all(facets.map(({ plugin: name }) => plugin(name)));
		const scripts = facets.map((built, index) => ({ plugin: plugins[index]!, built }));
		for (const kind of kinds) watcher.firstSet(kind, []);
		watcher.adopted(scripts);
	};
	/** The marks after a verify: every save before it counts. */
	const marks = async (): Promise<PluginsState> => {
		await watcher.verify(context);
		return marksOf(watcher);
	};
	return { watcher, discover, plugin, build, run, marks, paths };
}

describe("a plugin compared with what runs of it", () => {
	it("marks nothing for a read, a touch, a chmod or a same-bytes save; marks an edit and clears at its revert", async () => {
		const root = await realpath(await tempRoot());
		await writePlugin(root, "notes", { "worker.ts": 'import "./messages.ts";', "messages.ts": "A" });
		const { watcher, discover, build, run, marks } = watcherOf([root]);
		await discover();
		const messages = join(root, "notes", "messages.ts");
		await run([await build("notes", "worker", [join(root, "notes", "worker.ts"), messages])], ["worker"]);
		expect((await marks()).dirty).toEqual([]);
		await settleFileEvents();
		await readFile(messages);
		await utimes(messages, new Date(), new Date());
		await chmod(messages, 0o600);
		await writeFile(messages, "A");
		expect((await marks()).dirty).toEqual([]);
		await writeFile(messages, "B");
		expect((await marks()).dirty).toEqual(["notes"]);
		// Live too, without a verify: the event's rescan.
		await writeFile(messages, "A");
		await waitFor(() => expect(marksOf(watcher).dirty).toEqual([]));
		watcher.close();
	});

	it("is dirty after the rollout of a build that read B while the file went back to A (A, B, A during an apply)", async () => {
		const root = await realpath(await tempRoot());
		await writePlugin(root, "notes", { "worker.ts": "A" });
		const { watcher, discover, build, run, marks } = watcherOf([root]);
		await discover();
		const file = join(root, "notes", "worker.ts");
		await run([await build("notes", "worker", [file])], ["worker"]);
		await writeFile(file, "B");
		expect((await marks()).dirty).toEqual(["notes"]);
		const built = await build("notes", "worker", [file]);
		await writeFile(file, "A");
		expect((await marks()).dirty).toEqual([]);
		await run([built]);
		expect((await marks()).dirty).toEqual(["notes"]);
		watcher.close();
	});

	it("marks a file added or removed anywhere in its folder, an asset too, and clears at the undo", async () => {
		const root = await realpath(await tempRoot());
		await writePlugin(root, "notes", { "worker.ts": "", "assets/logo.svg": "<svg/>" });
		const { watcher, discover, build, run, marks } = watcherOf([root]);
		await discover();
		await run([await build("notes", "worker", [join(root, "notes", "worker.ts")])], ["worker"]);
		await writeFiles(join(root, "notes"), { "foo.ts": "" });
		expect((await marks()).dirty).toEqual(["notes"]);
		await rm(join(root, "notes", "foo.ts"));
		expect((await marks()).dirty).toEqual([]);
		await rm(join(root, "notes", "assets", "logo.svg"));
		expect((await marks()).dirty).toEqual(["notes"]);
		watcher.close();
	});

	it("marks nothing for a test file of its test folder added, edited or removed; a test file its facet imports marks it", async () => {
		const root = await realpath(await tempRoot());
		await writePlugin(root, "notes", { "worker.ts": "", "test/notes.test.ts": "A", "test/fixture.ts": "A" });
		await writePlugin(root, "probe", { "worker.ts": 'import "./test/fixture.ts";', "test/fixture.ts": "A" });
		const { watcher, discover, build, run, marks } = watcherOf([root]);
		await discover();
		const fixture = join(root, "probe", "test", "fixture.ts");
		await run(
			[
				await build("notes", "worker", [join(root, "notes", "worker.ts")]),
				await build("probe", "worker", [join(root, "probe", "worker.ts"), fixture]),
			],
			["worker"],
		);
		expect((await marks()).dirty).toEqual([]);
		const tests = join(root, "notes", "test");
		await writeFile(join(tests, "notes.test.ts"), "B");
		await writeFiles(tests, { "more.test.ts": "", "deeper/case.ts": "" });
		await rm(join(tests, "fixture.ts"));
		expect((await marks()).dirty).toEqual([]);
		await rm(tests, { recursive: true });
		expect((await marks()).dirty).toEqual([]);
		await writeFile(fixture, "B");
		expect((await marks()).dirty).toEqual(["probe"]);
		// Live too: its directory is watched alone.
		await writeFile(fixture, "A");
		await waitFor(() => expect(marksOf(watcher).dirty).toEqual([]));
		watcher.close();
	});

	it("marks a quick rewrite of the same size that kept the file's stamp", async () => {
		const root = await realpath(await tempRoot());
		await writePlugin(root, "notes", { "worker.ts": "AAAA" });
		const { watcher, discover, build, run, marks } = watcherOf([root]);
		await discover();
		const file = join(root, "notes", "worker.ts");
		const now = new Date();
		await utimes(file, now, now);
		await run([await build("notes", "worker", [file])], ["worker"]);
		await watcher.verify(context);
		await writeFile(file, "BBBB");
		await utimes(file, now, now);
		// The event's rescan, not a verify: the racy rule reads it again.
		await waitFor(() => expect(marksOf(watcher).dirty).toEqual(["notes"]));
		expect((await marks()).dirty).toEqual(["notes"]);
		watcher.close();
	});

	it("marks both plugins of a repository for an edit of the lib they share, and one for a file added in its folder", async () => {
		const root = await realpath(await tempRoot());
		await writeFiles(root, {
			"suite/package.json": JSON.stringify({ chord: { plugins: ["polls", "stats"] } }),
			"suite/lib/format.ts": "v1",
			"suite/polls/worker.ts": 'import "../lib/format.ts";',
			"suite/stats/worker.ts": 'import "../lib/format.ts";',
		});
		const { watcher, discover, build, run, marks } = watcherOf([root]);
		await discover();
		const lib = join(root, "suite", "lib", "format.ts");
		await run(
			[
				await build("suite/polls", "worker", [join(root, "suite", "polls", "worker.ts"), lib], { copied: [lib] }),
				await build("suite/stats", "worker", [join(root, "suite", "stats", "worker.ts"), lib], { copied: [lib] }),
			],
			["worker"],
		);
		expect((await marks()).dirty).toEqual([]);
		await writeFile(lib, "v2");
		expect((await marks()).dirty).toEqual(["suite/polls", "suite/stats"]);
		await writeFile(lib, "v1");
		await writeFiles(join(root, "suite", "polls"), { "extra.ts": "" });
		expect((await marks()).dirty).toEqual(["suite/polls"]);
		watcher.close();
	});

	it("marks a facet reading from a shared directory a file was added to: shared/foo.ts beside shared/foo/index.ts", async () => {
		const root = await realpath(await tempRoot());
		await writeFiles(root, {
			"package.json": JSON.stringify({ chord: { plugins: ["reader"] } }),
			"reader/worker.ts": 'import "../shared/foo";',
			"shared/foo/index.ts": "f",
		});
		const { watcher, discover, build, run, marks } = watcherOf([root]);
		await discover();
		const index = join(root, "shared", "foo", "index.ts");
		await run(
			[await build("reader", "worker", [join(root, "reader", "worker.ts"), index], { copied: [index] })],
			["worker"],
		);
		await writeFile(join(root, "shared", "foo.ts"), "export {};");
		expect((await marks()).dirty).toEqual(["reader"]);
		await rm(join(root, "shared", "foo.ts"));
		expect((await marks()).dirty).toEqual([]);
		watcher.close();
	});

	it("counts a facet as never built only once its kind's set exists; marks one built as another plugin record", async () => {
		const root = await realpath(await tempRoot());
		await writePlugin(root, "a", { "worker.ts": "" });
		const { watcher, discover, build, run, marks } = watcherOf([root]);
		await discover();
		expect((await marks()).dirty).toEqual([]);
		await run([], ["worker"]);
		expect((await marks()).dirty).toEqual(["a"]);
		await run([await build("a", "worker", [join(root, "a", "worker.ts")])]);
		expect((await marks()).dirty).toEqual([]);
		// Its facet file moved into src/: discovery finds another record of it.
		await rm(join(root, "a", "worker.ts"));
		await writeFiles(join(root, "a"), { "src/worker.ts": "" });
		await discover();
		expect((await marks()).dirty).toEqual(["a"]);
		watcher.close();
	});
});

describe("the latched marks", () => {
	/** A watcher of one plugin `a` whose worker facet runs. */
	async function running() {
		const root = await realpath(await tempRoot());
		await writePlugin(root, "a", { "worker.ts": "" });
		const driven = watcherOf([root]);
		await driven.discover();
		const file = join(root, "a", "worker.ts");
		await driven.run([await driven.build("a", "worker", [file])], ["worker"]);
		return { root, file, ...driven };
	}

	it("keeps a failed build's plugin dirty until a successful build of it runs, whatever disk holds", async () => {
		const { watcher, file, plugin, build, run, marks } = await running();
		const start = await watcher.building(await plugin("a"), context);
		await watcher.built(
			await plugin("a"),
			{ kind: "failed", plugin: "a", facet: "worker", errors: ["x"] },
			start,
			context,
		);
		expect((await marks()).dirty).toEqual(["a"]);
		await run([await build("a", "worker", [file])]);
		expect((await marks()).dirty).toEqual([]);
		watcher.close();
	});

	it("keeps a mark set while a build ran through that build's rollout: only builds started after it clear it", async () => {
		const { watcher, file, build, run, marks } = await running();
		const built = await build("a", "worker", [file], { read: async () => watcher.retry(["a"]) });
		await run([built]);
		expect((await marks()).dirty).toEqual(["a"]);
		watcher.retry(["a"]);
		await run([await build("a", "worker", [file])]);
		expect((await marks()).dirty).toEqual([]);
		watcher.close();
	});

	it("latches the readers of a plugin directory discovery no longer has", async () => {
		const root = await realpath(await tempRoot());
		await writePlugin(root, "polls", { "contract.ts": "", "worker.ts": "" });
		await writePlugin(root, "reader", { "worker.ts": 'import "../polls/contract.ts";' });
		const { watcher, discover, build, run, marks } = watcherOf([root]);
		const before = await discover();
		const contract = join(root, "polls", "contract.ts");
		await run(
			[await build("reader", "worker", [join(root, "reader", "worker.ts"), contract], { copied: [contract] })],
			["worker"],
		);
		// The facet file went: polls is no plugin any more, its contract stays.
		await rm(join(root, "polls", "worker.ts"));
		const now = await discover();
		watcher.markReaders(before.plugins, now.plugins);
		expect(watcher.readers()).toEqual(["reader"]);
		expect((await marks()).dirty).toContain("reader");
		watcher.close();
	});

	it("latches the plugins an install rebuilds, and counts the bytes it read as installed", async () => {
		const root = await realpath(await tempRoot());
		await writePlugin(root, "a", { "worker.ts": "" }, { dependencies: {} });
		const { watcher, discover, build, run, marks, plugin } = watcherOf([root]);
		await discover();
		await run([await build("a", "worker", [join(root, "a", "worker.ts")])], ["worker"]);
		const manifest = join(root, "a", "package.json");
		await writeFile(manifest, JSON.stringify({ type: "module", dependencies: { x: "1" } }));
		expect((await marks()).install).toEqual(["a"]);
		await discover();
		watcher.installed(join(root, "a"), [await plugin("a")]);
		expect(await marks()).toMatchObject({ install: [], dirty: ["a"] });
		watcher.close();
	});
});

describe("the plugin set", () => {
	it("only ignores other folders for discovery but tracks a contract copied from one by API or relative path", async () => {
		const root = await realpath(await tempRoot());
		await writeFiles(root, {
			"package.json": JSON.stringify({ chord: { plugins: ["*"] }, exports: { "./v1/*": "./*/contract.ts" } }),
			"reader/worker.ts": 'import "@acme/app/v1/notes"; import "../notes/helper.ts";',
			"notes/worker.ts": "",
			"notes/contract.ts": "export const value = 1;",
			"notes/helper.ts": "",
			"unused/worker.ts": "",
		});
		const { watcher, discover, marks } = watcherOf([{ path: root, only: ["reader"] }]);
		try {
			const { plugins } = await discover();
			const reader = plugins[0]!;
			const start = await watcher.building(reader, context);
			const api = { name: "@acme/app", versions: ["v1"], files: { dir: root, modules: [] } };
			const built = await buildFacet(
				reader,
				"worker",
				{ api, plugins, platform: "node", hostPackages: [] },
				context,
			);
			const contract = join(root, "notes", "contract.ts");
			expect(built).toMatchObject({ kind: "script", copied: [contract, join(root, "notes", "helper.ts")] });
			await watcher.built(reader, built, start, context);
			watcher.firstSet("worker", [{ plugin: reader, built }]);
			await writeFiles(root, { "unused/worker.ts": "edited", "unused/server.ts": "", "new/worker.ts": "" });
			expect(await marks()).toEqual({ dirty: [], install: [], set: false, base: [] });
			await rm(join(root, "unused"), { recursive: true });
			expect(await marks()).toMatchObject({ dirty: [], set: false });
			await writeFile(contract, "export const value = 2;");
			expect(await marks()).toMatchObject({ dirty: ["reader"], set: false });
			await writeFile(contract, "export const value = 1;");
			expect((await marks()).dirty).toEqual([]);
			await writeFiles(root, { "notes/server.ts": "" });
			expect(await marks()).toMatchObject({ dirty: ["reader"], set: false });
			await writeFiles(root, { "reader/server.ts": "" });
			expect((await marks()).set).toBe(true);
		} finally {
			watcher.close();
		}
	});

	it("only follows a selected folder through a linked repository without asking for its siblings", async () => {
		const root = await realpath(await tempRoot());
		const suite = await realpath(await tempRoot());
		await writeFiles(suite, {
			"package.json": JSON.stringify({ chord: { plugins: ["*"] } }),
			"polls/worker.ts": "",
			"stats/worker.ts": "",
		});
		const { watcher, discover, marks } = watcherOf([{ path: root, only: ["suite/polls"] }]);
		try {
			await discover();
			await symlink(suite, join(root, "suite"), "dir");
			expect((await marks()).set).toBe(true);
			expect((await discover()).plugins.map(({ name }) => name)).toEqual(["suite/polls"]);
			await watcher.treesScanned(context);
			await writeFiles(suite, { "stats/server.ts": "" });
			expect((await marks()).set).toBe(false);
			await writeFiles(suite, { "polls/server.ts": "" });
			expect((await marks()).set).toBe(true);
		} finally {
			watcher.close();
		}
	});

	it("raises set for an entry where discovery looks and a changed package.json; a discovery after it clears it", async () => {
		const root = await realpath(await tempRoot());
		await writeFiles(root, {
			"suite/package.json": JSON.stringify({ chord: { plugins: ["polls"] } }),
			"suite/polls/worker.ts": "",
			"suite/stats/worker.ts": "",
		});
		const { watcher, discover, marks } = watcherOf([root]);
		await discover();
		// Inside a plugin's folder, no facet file: nothing to discover.
		await writeFiles(join(root, "suite", "polls"), { "helper.ts": "" });
		expect((await marks()).set).toBe(false);
		await writeFiles(join(root, "suite", "polls"), { "server.ts": "" });
		expect((await marks()).set).toBe(true);
		await discover();
		expect((await marks()).set).toBe(false);
		await writeFile(join(root, "suite", "package.json"), JSON.stringify({ chord: { plugins: ["polls", "stats"] } }));
		expect((await marks()).set).toBe(true);
		const seen = watcher.discoverySnapshot();
		const discovery = chooseAmong(await discoverPlugins([root], { kinds: KINDS }, context), new Map());
		await writeFiles(root, { "other/worker.ts": "" });
		await watcher.verify(context);
		// A discovery that started before the latest raise leaves it.
		watcher.know(discovery, seen);
		expect((await marks()).set).toBe(true);
		await discover();
		expect((await marks()).set).toBe(false);
		watcher.close();
	});
});

describe("shadowed plugins own their paths (ERNDL-1839)", () => {
	it("raises nothing for an edit in a shadowed plugin's folder; a facet file added there raises set", async () => {
		const own = await realpath(await tempRoot());
		const shared = await realpath(await tempRoot());
		await writeFiles(own, { "a/worker.ts": "" });
		await writeFiles(shared, { "a/worker.ts": "", "a/lib.ts": "" });
		const { watcher, discover, build, run, marks } = watcherOf([
			{ path: own, stack: "owner" },
			{ path: shared, stack: "owner" },
		]);
		expect((await discover()).shadowed.map(({ plugin }) => plugin.dir)).toEqual([join(shared, "a")]);
		await run([await build("a", "worker", [join(own, "a", "worker.ts")])], ["worker"]);
		await writeFile(join(shared, "a", "lib.ts"), "export const edited = 1;");
		await writeFiles(join(shared, "a"), { "notes.md": "" });
		expect(await marks()).toMatchObject({ dirty: [], set: false });
		await writeFiles(join(shared, "a"), { "server.ts": "" });
		expect(await marks()).toMatchObject({ dirty: [], set: true });
		watcher.close();
	});
});

describe("excluded plugins own their paths (ERNDL-1839)", () => {
	const off = new Map<string, PluginChoice>([["a", { kind: "exclude", reason: "Turned off" }]]);

	it("raises nothing for an edit in an excluded plugin's folder; a facet file added there, or the folder removed, raises set", async () => {
		const root = await realpath(await tempRoot());
		await writeFiles(root, { "a/worker.ts": "", "a/lib.ts": "", "b/worker.ts": "" });
		const { watcher, discover, build, run, marks } = watcherOf([root]);
		expect((await discover(off)).excluded.map(({ plugin }) => plugin.name)).toEqual(["a"]);
		await run([await build("b", "worker", [join(root, "b", "worker.ts")])], ["worker"]);
		await writeFile(join(root, "a", "lib.ts"), "export const edited = 1;");
		await writeFiles(join(root, "a"), { "notes.md": "" });
		expect(await marks()).toMatchObject({ dirty: [], set: false });
		await writeFiles(join(root, "a"), { "server.ts": "" });
		expect(await marks()).toMatchObject({ dirty: [], set: true });
		await discover(off);
		expect(await marks()).toMatchObject({ dirty: [], set: false });
		await rm(join(root, "a"), { recursive: true });
		expect(await marks()).toMatchObject({ dirty: [], set: true });
		watcher.close();
	});

	it("asks for no install while a plugin is excluded; chosen again, an edit of its package.json made meanwhile asks", async () => {
		const root = await realpath(await tempRoot());
		await writePlugin(root, "a", { "worker.ts": "" }, { dependencies: {} });
		const { watcher, discover, marks } = watcherOf([root]);
		await discover(off);
		await writeFile(join(root, "a", "package.json"), JSON.stringify({ type: "module", dependencies: { x: "1" } }));
		expect((await marks()).install).toEqual([]);
		await discover(off);
		expect((await marks()).install).toEqual([]);
		await discover();
		expect((await marks()).install).toEqual(["a"]);
		watcher.close();
	});

	it("keeps watching an excluded plugin linked into a root from outside it", async () => {
		const root = await realpath(await tempRoot());
		const elsewhere = await realpath(await tempRoot());
		await writeFiles(elsewhere, { "a/worker.ts": "" });
		await symlink(join(elsewhere, "a"), join(root, "a"));
		const { watcher, discover, marks } = watcherOf([root]);
		await discover(off);
		await discover(off);
		expect((await marks()).set).toBe(false);
		await writeFiles(join(elsewhere, "a"), { "server.ts": "" });
		expect((await marks()).set).toBe(true);
		watcher.close();
	});

	it("counts an excluded plugin's folder as present for a build started before the discovery that excluded it", async () => {
		const root = await realpath(await tempRoot());
		await writePlugin(root, "a", { "contract.ts": "", "worker.ts": "" });
		await writePlugin(root, "b", { "worker.ts": 'import "../a/contract.ts";' });
		const { watcher, discover, build, run, marks } = watcherOf([root]);
		await discover();
		const contract = join(root, "a", "contract.ts");
		// `a` is excluded while `b`'s build runs: its contract is still its root's file.
		const built = await build("b", "worker", [join(root, "b", "worker.ts"), contract], {
			copied: [contract],
			read: async () => void (await discover(off)),
		});
		await run([built], ["worker"]);
		expect(watcher.readers()).toEqual([]);
		expect((await marks()).dirty).toEqual([]);
		watcher.close();
	});
});

describe("base code through the marks", () => {
	it("names an edited base file in the marks and in changedBase, clears at its revert, keeps the array for plugin-only changes", async () => {
		const base = await realpath(await tempRoot());
		await writeFiles(base, { "core.ts": "v1" });
		const root = await realpath(await tempRoot());
		await writePlugin(root, "a", { "worker.ts": "" });
		const { watcher, discover, build, run } = watcherOf([root], [base]);
		await discover();
		await run([await build("a", "worker", [join(root, "a", "worker.ts")])], ["worker"]);
		const calls = changesOf(await watcher.watch(context));
		const file = join(base, "core.ts");
		await writeFile(file, "v2");
		expect(await watcher.changedBase(context)).toEqual([file]);
		const named = marksOf(watcher).base;
		expect(named).toEqual([file]);
		await delivered();
		const published = calls.length;
		await writeFile(join(root, "a", "worker.ts"), "edited");
		await watcher.verify(context);
		await delivered();
		const marks = marksOf(watcher);
		expect([marks.dirty, marks.base]).toEqual([["a"], named]);
		expect(marks.base).toBe(named);
		expect(calls.length).toBe(published + 1);
		// A verify that changes nothing publishes nothing.
		await watcher.verify(context);
		await delivered();
		expect(calls.length).toBe(published + 1);
		await writeFile(file, "v1");
		expect(await watcher.changedBase(context)).toEqual([]);
		watcher.close();
	});

	it("marks both for a file a base read and a plugin uses: the plugin is dirty, the file named", async () => {
		const root = await realpath(await tempRoot());
		await writePlugin(root, "a", { "worker.ts": "", "own.ts": "" });
		const { watcher, discover, build, run, marks } = watcherOf([root]);
		await discover();
		const own = join(root, "a", "own.ts");
		await run([await build("a", "worker", [join(root, "a", "worker.ts"), own])], ["worker"]);
		await watcher.recordBase(new Map([[own, contentHash(new Uint8Array())]]));
		await writeFile(own, "export const own = 1;");
		expect(await marks()).toMatchObject({ dirty: ["a"], base: [own] });
		watcher.close();
	});

	it("answers what it knew once closed, reading nothing; a verify after the close rejects", async () => {
		const base = await realpath(await tempRoot());
		await writeFiles(base, { "core.ts": "v1" });
		const { watcher } = watcherOf([], [base]);
		await writeFile(join(base, "core.ts"), "v2");
		expect(await watcher.changedBase(context)).toEqual([join(base, "core.ts")]);
		watcher.close();
		await writeFile(join(base, "core.ts"), "v1");
		expect(await watcher.changedBase(context)).toEqual([join(base, "core.ts")]);
		await expect(watcher.verify(context)).rejects.toThrow("closed");
	});
});

describe("installed roots", () => {
	it("never watches a root marked installed: its plugins' records are never compared", async () => {
		const root = await realpath(await tempRoot());
		await writePlugin(root, "a", { "worker.ts": "v1" });
		const { watcher, discover, build, run, marks } = watcherOf([{ path: root, installed: true }]);
		await discover();
		await run([await build("a", "worker", [join(root, "a", "worker.ts")])], ["worker"]);
		await writeFile(join(root, "a", "worker.ts"), "v2");
		expect((await marks()).dirty).toEqual([]);
		expect(watcher.tracked).toBe(0);
		watcher.close();
	});
});

describe("what a build keeps", () => {
	it("keeps nothing of a build that never runs: its start is collected with it", async () => {
		const root = await realpath(await tempRoot());
		await writePlugin(root, "a", { "worker.ts": "" });
		const { watcher, discover, build } = watcherOf([root]);
		await discover();
		let built: BuiltFacet | undefined = await build("a", "worker", [join(root, "a", "worker.ts")]);
		const ref = new WeakRef(built);
		built = undefined;
		await expectCollected(ref);
		watcher.close();
	});
});
