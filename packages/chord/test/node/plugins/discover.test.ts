// Tests of discovery (slice 7c §1, slice 12 §1, §2, §4; decision "A plugin is a folder of a repository"): a root of
// repositories or a root that is one, a repository of one plugin (facet files at its top or in `src/`) or of its
// `chord.plugins` folders, scope folders, names as folders' paths, the nearest `package.json` and its install top,
// what is reported, the first root winning a name, overlapping roots, symlinks, required roots, single-file plugins;
// `inside` (a `..x` name lies inside, a `..` component leaves); the app's choice among the plugins (`chooseAmong`).

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, type Stats } from "node:fs";
import type * as FsPromises from "node:fs/promises";
import { mkdir, realpath, symlink } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { BACKGROUND_CONTEXT as context } from "../../../src/context/index.ts";
import { contentHash } from "../../../src/node/plugins/base-inputs.ts";
import {
	chooseAmong,
	type Discovery,
	discoveryIo,
	inside,
	listPluginRoot,
	type Plugin,
	type PluginRoot,
	samePlugin,
} from "../../../src/node/plugins/discover.ts";
import { discoverPlugins, packageHashOf } from "../../../src/node/plugins/index.ts";
import { KINDS, tempRoot, writeFiles, writePlugin } from "./support.ts";

/** The calls that find no descriptor (EMFILE), as `"<call> <path>"`. */
const unavailable = vi.hoisted(() => new Set<string>());

vi.mock("node:fs/promises", async (importOriginal) => {
	const actual = await importOriginal<typeof FsPromises>();
	const failing =
		<A extends unknown[], T>(call: string, original: (path: string, ...rest: A) => Promise<T>) =>
		(path: string, ...rest: A): Promise<T> =>
			unavailable.has(`${call} ${path}`)
				? Promise.reject(Object.assign(new Error(`EMFILE: ${path}`), { code: "EMFILE" }))
				: original(path, ...rest);
	return {
		...actual,
		readFile: failing("readFile", actual.readFile as (path: string) => Promise<Buffer>),
		stat: failing("stat", actual.stat as (path: string) => Promise<Stats>),
	};
});

/** The hash of `dir`'s `package.json` bytes. */
function hashOf(dir: string): string {
	return contentHash(readFileSync(join(dir, "package.json")));
}

/** `plugins`' names with their directories relative to `real`. */
function named(plugins: readonly Plugin[], real: string): string[][] {
	return plugins.map(({ name, dir }) => [name, dir.slice(real.length + 1)]);
}

describe("discovery: a repository of one plugin", () => {
	it("names a plugin by its folder, lists its facet files by kind, and its package: dependencies, externals, hash, install top", async () => {
		const root = await tempRoot(["contracts", "notes"]);
		const dir = await writePlugin(
			root,
			"deps-dir",
			{ "worker.ts": "", "store.ts": "" },
			{ name: "@npm/plays-no-role", dependencies: { marked: "1.0.0" }, chord: { external: ["better-sqlite3"] } },
		);
		const { plugins, problems } = await discoverPlugins([root], { kinds: KINDS }, context);
		expect(problems).toEqual([]);
		const real = await realpath(root);
		const of = (folder: string) => ({ root: real, repo: folder, required: false, layout: "directory" }) as const;
		const own = (folder: string, dependencies: string[] = [], external: string[] = []) => ({
			dir: folder,
			top: folder,
			dependencies,
			external,
			hash: hashOf(folder),
		});
		const contracts = join(real, "contracts");
		const notes = join(real, "notes");
		const deps = await realpath(dir);
		expect(plugins).toEqual([
			{
				name: "contracts",
				dir: contracts,
				...of(contracts),
				facets: { server: join(contracts, "server.ts") },
				package: own(contracts),
			},
			{
				name: "deps-dir",
				dir: deps,
				...of(deps),
				facets: { worker: join(deps, "worker.ts") },
				package: own(deps, ["marked"], ["better-sqlite3"]),
			},
			{
				name: "notes",
				dir: notes,
				...of(notes),
				facets: { server: join(notes, "server.ts"), worker: join(notes, "worker.ts") },
				package: own(notes),
			},
		]);
	});

	it("takes the facet files from src/ when its top has none, the plugin still named by the repository; no package.json: no package", async () => {
		const root = await tempRoot();
		await writeFiles(join(root, "flat"), { "server.ts": "", "src/worker.ts": "" });
		await writeFiles(join(root, "nested"), {
			"package.json": "{}",
			"README.md": "",
			"src/server.ts": "",
			"src/web.tsx": "",
		});
		const { plugins, problems } = await discoverPlugins([root], { kinds: KINDS }, context);
		const real = await realpath(root);
		expect(problems).toEqual([]);
		expect(plugins.map(({ name, facets, package: own }) => [name, facets, own?.dir])).toEqual([
			["flat", { server: join(real, "flat", "server.ts") }, undefined],
			[
				"nested",
				{ server: join(real, "nested", "src", "server.ts"), web: join(real, "nested", "src", "web.tsx") },
				join(real, "nested"),
			],
		]);
		expect(plugins[1]!.dir).toBe(join(real, "nested"));
	});

	it("reports a repository without a plugin, an invalid package.json, a folder named no plugin name and two files of a kind", async () => {
		const root = await tempRoot();
		await mkdir(join(root, "bare"));
		await writeFiles(join(root, "lib"), { "package.json": "{}", "index.ts": "", "nested/server.ts": "" });
		await writeFiles(join(root, "broken"), { "package.json": "{ not json" });
		await writePlugin(root, "two", { "worker.ts": "", "worker.js": "" });
		await writePlugin(root, "has space", { "server.ts": "" });
		await writePlugin(root, "good", { "web.tsx": "" });
		// Not plugins and not reported: hidden directories and a root's own packages.
		await mkdir(join(root, ".git"));
		await mkdir(join(root, "node_modules"));
		const { plugins, problems } = await discoverPlugins([root], { kinds: KINDS }, context);
		expect(plugins.map(({ name }) => name)).toEqual(["good"]);
		const real = await realpath(root);
		const none = "no plugin found: list your plugins in chord.plugins";
		expect(problems.map(({ path, error }) => ({ path, error }))).toEqual([
			{ path: join(real, "bare"), error: none },
			{ path: join(real, "broken"), error: expect.stringMatching(/^package\.json: /) },
			{
				path: join(real, "has space"),
				error: '"has space" is no plugin name: rename the folder (letters, digits, ".", "_", "-")',
			},
			{ path: join(real, "lib"), error: none },
			{ path: join(real, "two"), error: "two worker facets: worker.ts, worker.js" },
		]);
	});

	it("takes the nearest package.json at or above the facet files, its install top the workspace top listing it", async () => {
		const root = await tempRoot();
		await writeFiles(join(root, "suite"), {
			"package.json": JSON.stringify({ workspaces: ["packages/*"], chord: { plugins: ["packages/*", "loose"] } }),
			"packages/polls/package.json": JSON.stringify({ dependencies: { zod: "3.0.0" } }),
			"packages/polls/server.ts": "",
			"packages/stats/server.ts": "",
			"loose/server.ts": "",
		});
		const { plugins, problems } = await discoverPlugins([root], { kinds: KINDS }, context);
		expect(problems).toEqual([]);
		const suite = join(await realpath(root), "suite");
		expect(plugins.map(({ name, package: own }) => [name, own?.dir, own?.top, own?.dependencies])).toEqual([
			["suite/loose", suite, suite, []],
			["suite/packages/polls", join(suite, "packages", "polls"), suite, ["zod"]],
			["suite/packages/stats", suite, suite, []],
		]);
	});

	it("packageHashOf the bytes on disk is the package's hash: its own package.json, with its install top's beside", async () => {
		const root = await tempRoot();
		await writeFiles(join(root, "suite"), {
			"package.json": JSON.stringify({ workspaces: ["polls"], chord: { plugins: ["polls", "loose"] } }),
			"polls/package.json": JSON.stringify({ dependencies: { zod: "3.0.0" } }),
			"polls/server.ts": "",
			"loose/server.ts": "",
		});
		const { plugins } = await discoverPlugins([root], { kinds: KINDS }, context);
		const suite = join(await realpath(root), "suite");
		const bytes = (dir: string) => readFileSync(join(dir, "package.json"));
		expect(plugins.map(({ package: own }) => own?.hash)).toEqual([
			packageHashOf(bytes(suite), undefined),
			packageHashOf(bytes(join(suite, "polls")), bytes(suite)),
		]);
	});
});

describe("discovery: roots", () => {
	it("only selects plugin folders by name, keeping the root and ignoring even broken folders outside the selection", async () => {
		const root = await realpath(await tempRoot());
		await writeFiles(root, {
			"package.json": JSON.stringify({ chord: { plugins: ["*"] } }),
			"notes/server.ts": "",
			"broken/server.ts": "",
			"broken/server.js": "",
			"empty/README.md": "",
		});
		const all = await discoverPlugins([{ path: root, required: true }], { kinds: KINDS }, context);
		expect(all.problems).toHaveLength(2);
		const select = (only: string[]) =>
			discoverPlugins([{ path: root, required: true, only }], { kinds: KINDS }, context);
		expect(await select(["notes"])).toEqual({ plugins: all.plugins, shadowed: [], problems: [] });
		expect(await select([])).toEqual({ plugins: [], shadowed: [], problems: [] });
		expect((await select(["empty"])).problems).toEqual([
			{
				path: join(root, "empty"),
				root,
				required: true,
				error: "listed in chord.plugins, has no facet file",
				claim: { kind: "exact", name: "empty" },
			},
		]);
	});

	it("only reports a missing folder or a single-file name and selects before the first root wins", async () => {
		const root = await realpath(await tempRoot());
		const other = await realpath(await tempRoot());
		await writeFiles(root, {
			"@a/suite/package.json": JSON.stringify({ chord: { plugins: ["*"] } }),
			"@a/suite/polls/worker.ts": "",
			"@a/suite/stats/worker.ts": "",
			"broken/package.json": "{",
			"notes/worker.ts": "",
			"same/worker.ts": "",
			"hello.worker.ts": "",
		});
		await writeFiles(other, { "notes/worker.ts": "", "same/worker.ts": "" });
		const only = ["@a/suite/polls", "same", "missing", "hello"];
		const { plugins, problems } = await discoverPlugins(
			[{ path: root, only, required: true }, other],
			{ kinds: KINDS },
			context,
		);
		expect(plugins.map(({ name, root }) => [name, root])).toEqual([
			["@a/suite/polls", root],
			["notes", other],
			["same", root],
		]);
		expect(problems).toEqual([
			{
				path: root,
				root,
				required: true,
				error: 'only: "missing" is not a plugin folder of this root',
				entry: "missing",
			},
			{
				path: root,
				root,
				required: true,
				error: 'only: "hello" is not a plugin folder of this root',
				entry: "hello",
			},
			{
				path: join(other, "same"),
				root: other,
				required: false,
				error: `plugin "same" is in ${join(root, "same")} already`,
				entry: "same",
			},
		]);
	});

	it("marks the plugins of a required root and records each plugin's root", async () => {
		const app = await tempRoot();
		const user = await tempRoot();
		await writePlugin(app, "core", { "server.ts": "" });
		await writePlugin(user, "extra", { "server.ts": "" });
		const { plugins } = await discoverPlugins([{ path: app, required: true }, user], { kinds: KINDS }, context);
		expect(plugins.map(({ name, root, required }) => [name, root, required])).toEqual([
			["core", await realpath(app), true],
			["extra", await realpath(user), false],
		]);
	});

	it("keeps the first root's plugin of a name and reports the other; a missing root is empty", async () => {
		const first = await tempRoot();
		const second = await tempRoot();
		await writePlugin(first, "same", { "worker.ts": "" });
		await writePlugin(second, "same", { "server.ts": "" });
		const { plugins, problems } = await discoverPlugins(
			[first, join(first, "missing"), second],
			{ kinds: KINDS },
			context,
		);
		expect(plugins.map(({ dir }) => dir)).toEqual([join(await realpath(first), "same")]);
		expect(problems.map(({ path, error }) => ({ path, error }))).toEqual([
			{
				path: join(await realpath(second), "same"),
				error: `plugin "same" is in ${join(await realpath(first), "same")} already`,
			},
		]);
	});

	it("follows a symlinked repository to its real path, named as the link", async () => {
		const elsewhere = await tempRoot();
		const root = await tempRoot();
		const dir = await writePlugin(elsewhere, "linked", { "worker.ts": "" });
		await symlink(dir, join(root, "link"));
		const { plugins } = await discoverPlugins([root], { kinds: KINDS }, context);
		expect(plugins.map((each) => [each.name, each.dir, each.repo])).toEqual([
			["link", await realpath(dir), await realpath(dir)],
		]);
		expect(plugins[0]!.facets).toEqual({ worker: join(await realpath(dir), "worker.ts") });
	});

	it("lists a scope folder's repositories as npm lays scoped packages out", async () => {
		const root = await tempRoot();
		await writePlugin(join(root, "@acme"), "polls", { "server.ts": "" });
		await writePlugin(join(root, "@acme"), "stats", { "server.ts": "" });
		const { plugins, problems } = await discoverPlugins([root], { kinds: KINDS }, context);
		expect(problems).toEqual([]);
		expect(named(plugins, await realpath(root))).toEqual([
			["@acme/polls", "@acme/polls"],
			["@acme/stats", "@acme/stats"],
		]);
	});

	it("reads a root whose own package.json has chord.plugins as one repository, its single-file names no plugins", async () => {
		const root = await tempRoot();
		await writeFiles(root, {
			"package.json": JSON.stringify({ chord: { plugins: ["*"] } }),
			"notes/server.ts": "",
			"things/server.ts": "",
			"hello.server.ts": "",
		});
		const { plugins, problems } = await discoverPlugins([root], { kinds: KINDS }, context);
		const real = await realpath(root);
		expect(problems).toEqual([]);
		expect(named(plugins, real)).toEqual([
			["notes", "notes"],
			["things", "things"],
		]);
		expect(plugins.map(({ repo, package: own }) => [repo, own?.dir])).toEqual([
			[real, real],
			[real, real],
		]);
	});

	it("reports a folder a root's chord.plugins glob matches that links out of the repository", async () => {
		const elsewhere = await realpath(await tempRoot());
		await writeFiles(elsewhere, { "notes/server.ts": "" });
		const root = await tempRoot();
		await writeFiles(root, { "package.json": JSON.stringify({ chord: { plugins: ["*"] } }) });
		await symlink(join(elsewhere, "notes"), join(root, "notes"));
		const { plugins, problems } = await discoverPlugins([root], { kinds: KINDS }, context);
		expect(plugins).toEqual([]);
		expect(problems.map(({ error }) => error)).toEqual(["listed in chord.plugins, links out of the repository"]);
	});

	it("reports a required root that does not exist, and records each problem's root", async () => {
		const root = await tempRoot();
		await writeFiles(join(root, "broken"), { "package.json": "{ not json" });
		const missing = join(root, "missing");
		const { problems } = await discoverPlugins(
			[
				{ path: root, required: true },
				{ path: missing, required: true },
			],
			{ kinds: KINDS },
			context,
		);
		expect(problems).toEqual([
			{
				path: join(await realpath(root), "broken"),
				error: expect.stringMatching(/^package\.json: /),
				root: await realpath(root),
				required: true,
				entry: "broken",
				claim: { kind: "repository", name: "broken" },
			},
			{ path: missing, error: "the required root does not exist", root: missing, required: true },
		]);
	});

	it("reports a root whose own package.json can't be parsed, and takes none of its folders under another rule", async () => {
		const root = await tempRoot();
		await writeFiles(root, {
			"package.json": JSON.stringify({ chord: { plugins: ["a"] } }),
			"a/web.ts": "",
			"draft/web.ts": "",
		});
		expect((await discoverPlugins([root], { kinds: ["web"] }, context)).plugins.map(({ name }) => name)).toEqual([
			"a",
		]);
		await writeFiles(root, { "package.json": "{" });
		const { plugins, problems } = await discoverPlugins(
			[{ path: root, required: true }],
			{ kinds: ["web"] },
			context,
		);
		expect(plugins).toEqual([]);
		expect(problems.map(({ path, error }) => [path, error.startsWith("package.json: ")])).toEqual([
			[await realpath(root), true],
		]);
	});
});

describe("roots in a stack: specificity (ERNDL-1839)", () => {
	/** Two roots of the stack "owner", the Pi's own first. */
	async function stacked(): Promise<{ own: string; shared: string; roots: PluginRoot[] }> {
		const own = await tempRoot();
		const shared = await tempRoot();
		return {
			own,
			shared,
			roots: [
				{ path: own, stack: "owner" },
				{ path: shared, stack: "owner" },
			],
		};
	}

	/** The shadowed plugins as `[name, dir relative to its root, by]`. */
	function shadowsOf(discovery: Discovery): string[][] {
		return discovery.shadowed.map(({ plugin, by }) => [plugin.name, plugin.dir.slice(plugin.root.length + 1), by]);
	}

	it("loads the more specific root's copy and lists the other as shadowed by it, no problem", async () => {
		const { own, shared, roots } = await stacked();
		await writePlugin(own, "acme-polls", { "server.ts": "" });
		await writePlugin(shared, "acme-polls", { "server.ts": "" });
		const found = await discoverPlugins(roots, { kinds: KINDS }, context);
		expect(found.plugins.map(({ dir }) => dir)).toEqual([join(await realpath(own), "acme-polls")]);
		expect(shadowsOf(found)).toEqual([["acme-polls", "acme-polls", join(await realpath(own), "acme-polls")]]);
		expect(found.problems).toEqual([]);
	});

	it("names a single-file winner's file as what shadows", async () => {
		const { own, shared, roots } = await stacked();
		await writeFiles(own, { "hello.server.ts": "" });
		await writePlugin(shared, "hello", { "server.ts": "" });
		const found = await discoverPlugins(roots, { kinds: KINDS }, context);
		expect(shadowsOf(found)).toEqual([["hello", "hello", join(await realpath(own), "hello.server.ts")]]);
		expect(found.problems).toEqual([]);
	});

	it("keeps a broken more specific copy's name: its problem claims it, and the other copy is shadowed by it", async () => {
		const { own, shared, roots } = await stacked();
		await writeFiles(join(own, "acme-polls"), { "package.json": "{ not json", "server.ts": "" });
		await writePlugin(shared, "acme-polls", { "server.ts": "" });
		const found = await discoverPlugins(roots, { kinds: KINDS }, context);
		const broken = join(await realpath(own), "acme-polls");
		expect(found.plugins).toEqual([]);
		expect(found.problems.map(({ path, claim, entry }) => ({ path, claim, entry }))).toEqual([
			{ path: broken, claim: { kind: "repository", name: "acme-polls" }, entry: "acme-polls" },
		]);
		expect(shadowsOf(found)).toEqual([["acme-polls", "acme-polls", broken]]);
	});

	it("claims a broken repository's names and every name below it, a scope's sibling not", async () => {
		const { own, shared, roots } = await stacked();
		await writeFiles(join(own, "suite"), { "package.json": JSON.stringify({ chord: { plugins: "polls" } }) });
		await writeFiles(join(own, "@acme", "polls"), { "package.json": "{" });
		for (const name of ["suite/polls", "@acme/polls", "@acme/polls2"])
			await writeFiles(join(shared, name), { "server.ts": "" });
		await writeFiles(join(shared, "suite"), { "package.json": JSON.stringify({ chord: { plugins: ["polls"] } }) });
		const found = await discoverPlugins(roots, { kinds: KINDS }, context);
		expect(found.plugins.map(({ name }) => name)).toEqual(["@acme/polls2"]);
		expect(found.shadowed.map(({ plugin }) => plugin.name)).toEqual(["@acme/polls", "suite/polls"]);
		expect(found.problems.map(({ claim }) => claim)).toEqual([
			{ kind: "repository", name: "@acme/polls" },
			{ kind: "repository", name: "suite" },
		]);
	});

	it("claims exactly a listed folder that is no plugin, and a single-file group with two files of a kind", async () => {
		const { own, shared, roots } = await stacked();
		await writeFiles(join(own, "suite"), {
			"package.json": JSON.stringify({ chord: { plugins: ["polls", "votes"] } }),
			"votes/server.ts": "",
		});
		await writeFiles(own, { "solo.server.ts": "", "solo.server.js": "" });
		await writeFiles(join(shared, "suite"), {
			"package.json": JSON.stringify({ chord: { plugins: ["polls", "stats"] } }),
			"polls/server.ts": "",
			"stats/server.ts": "",
		});
		await writeFiles(join(shared, "solo"), {
			"package.json": JSON.stringify({ chord: { plugins: ["polls"] } }),
			"polls/server.ts": "",
		});
		await writeFiles(shared, { "solo.server.ts": "" });
		const found = await discoverPlugins(roots, { kinds: KINDS }, context);
		// `suite/polls` (listed in own, no directory) and `solo` (two server files) are claimed exactly; `suite/stats`
		// and `solo/polls` load.
		expect(found.plugins.map(({ name, root }) => [name, root])).toEqual([
			["solo/polls", await realpath(shared)],
			["suite/stats", await realpath(shared)],
			["suite/votes", await realpath(own)],
		]);
		expect(found.shadowed.map(({ plugin }) => plugin.name).sort()).toEqual(["solo", "suite/polls"]);
		expect(found.problems.map(({ claim }) => claim)).toEqual([
			{ kind: "exact", name: "suite/polls" },
			{ kind: "exact", name: "solo" },
		]);
	});

	it("counts a claim for later roots only, never for a neighbour in its own listing", async () => {
		const { own, shared, roots } = await stacked();
		// The broken repository `suite` claims `suite` in the stack; the single-file `suite` beside it still loads.
		await writeFiles(join(own, "suite"), { "package.json": "{" });
		await writeFiles(own, { "suite.server.ts": "" });
		await writePlugin(shared, "suite", { "server.ts": "" });
		const found = await discoverPlugins(roots, { kinds: KINDS }, context);
		expect(found.plugins.map(({ name, layout, root }) => [name, layout, root])).toEqual([
			["suite", "file", await realpath(own)],
		]);
		expect(shadowsOf(found)).toEqual([["suite", "suite", join(await realpath(own), "suite.server.ts")]]);
	});

	it("shadows by the name as listed: a linked folder, a dotted name, a single-file plugin", async () => {
		const { own, shared, roots } = await stacked();
		const elsewhere = await tempRoot();
		const linked = await writePlugin(elsewhere, "linked", { "server.ts": "" });
		await symlink(linked, join(own, "linked"));
		await writePlugin(own, "foo.bar", { "server.ts": "" });
		await writeFiles(own, { "solo.server.ts": "" });
		await writePlugin(shared, "linked", { "server.ts": "" });
		await writePlugin(shared, "foo.bar", { "server.ts": "" });
		await writeFiles(shared, { "solo.server.ts": "" });
		const found = await discoverPlugins(roots, { kinds: KINDS }, context);
		const real = await realpath(own);
		expect(found.plugins.map(({ name, root }) => [name, root])).toEqual([
			["foo.bar", real],
			["linked", real],
			["solo", real],
		]);
		expect(found.shadowed.map(({ plugin }) => plugin.name)).toEqual(["foo.bar", "linked", "solo"]);
		expect(found.problems).toEqual([]);
	});

	it("keeps a taken name a problem across stacks: a root without one, another stack", async () => {
		const builtIn = await tempRoot();
		const { own, roots } = await stacked();
		const other = await tempRoot();
		await writePlugin(builtIn, "chrome", { "server.ts": "" });
		await writePlugin(own, "chrome", { "server.ts": "" });
		await writePlugin(own, "notes", { "server.ts": "" });
		await writePlugin(other, "notes", { "server.ts": "" });
		const found = await discoverPlugins(
			[builtIn, ...roots, { path: other, stack: "other" }],
			{ kinds: KINDS },
			context,
		);
		expect(found.shadowed).toEqual([]);
		expect(found.problems.map(({ path, root, entry }) => [path, root, entry])).toEqual([
			[join(await realpath(own), "chrome"), await realpath(own), "chrome"],
			[join(await realpath(other), "notes"), await realpath(other), "notes"],
		]);
	});

	it("gives one physical path one owner: an own alias of a folder an earlier root loads is the own root's problem", async () => {
		const { own, roots } = await stacked();
		const links = await tempRoot();
		const admin = await tempRoot();
		const source = await writePlugin(admin, "source", { "server.ts": "" });
		await symlink(source, join(links, "npm-source"));
		await symlink(source, join(own, "alias"));
		const found = await discoverPlugins([links, ...roots], { kinds: KINDS }, context);
		expect(found.plugins.map(({ name, root }) => [name, root])).toEqual([["npm-source", await realpath(links)]]);
		expect(found.shadowed).toEqual([]);
		expect(found.problems.map(({ root, entry, error }) => [root, entry, error])).toEqual([
			[await realpath(own), "alias", expect.stringMatching(/^plugin "alias" overlaps plugin "npm-source"/)],
		]);
	});

	it("gives one file reached through a root and a link to it one owner: the later is a problem, never a shadow (Astra M3)", async () => {
		const root = await realpath(await tempRoot());
		const elsewhere = await tempRoot();
		await writeFiles(root, { "p.server.ts": "", "q.server.ts": "" });
		const alias = join(elsewhere, "alias");
		await symlink(root, alias);
		const found = await discoverPlugins(
			[root, alias].map((path) => ({ path, stack: "owner" })),
			{ kinds: KINDS },
			context,
		);
		expect(found.plugins.map(({ name, root: at }) => [name, at])).toEqual([
			["p", root],
			["q", root],
		]);
		expect(found.shadowed).toEqual([]);
		expect(found.problems.map(({ path, error }) => [path, error])).toEqual([
			[join(root, "p.server.ts"), expect.stringMatching(/^plugin "p" overlaps plugin "p"/)],
			[join(root, "q.server.ts"), expect.stringMatching(/^plugin "q" overlaps plugin "q"/)],
		]);
	});

	it("names the earliest claim covering a name as what shadows it, of three roots (Astra)", async () => {
		const [a, b, c] = [await tempRoot(), await tempRoot(), await tempRoot()];
		await writeFiles(join(a, "suite"), { "package.json": "{" });
		await writeFiles(join(b, "suite"), { "package.json": JSON.stringify({ chord: { plugins: ["p"] } }) });
		await writeFiles(join(c, "suite"), {
			"package.json": JSON.stringify({ chord: { plugins: ["p"] } }),
			"p/server.ts": "",
		});
		const found = await discoverPlugins(
			[a, b, c].map((path) => ({ path, stack: "owner" })),
			{ kinds: KINDS },
			context,
		);
		expect(found.plugins).toEqual([]);
		expect(shadowsOf(found)).toEqual([["suite/p", "suite/p", join(await realpath(a), "suite")]]);
	});

	it("names a problem's entry by its listing: a link's name, merge problems too; none in a root that is one repository", async () => {
		const links = await tempRoot();
		const copies = await tempRoot();
		const broken = await tempRoot();
		await writeFiles(broken, { "package.json": "{" });
		await symlink(broken, join(links, "npm-broken-abc"));
		await writePlugin(copies, "polls", { "server.ts": "" });
		await symlink(join(copies, "polls"), join(links, "npm-polls-abc"));
		const repository = await tempRoot();
		await writeFiles(repository, {
			"package.json": JSON.stringify({ chord: { plugins: ["npm-polls-abc", "missing"] } }),
			"npm-polls-abc/server.ts": "",
		});
		const found = await discoverPlugins([links, repository], { kinds: KINDS }, context);
		expect(found.problems.map(({ path, entry }) => [path, entry])).toEqual([
			[await realpath(broken), "npm-broken-abc"],
			[join(await realpath(repository), "missing"), undefined],
			[join(await realpath(repository), "npm-polls-abc"), undefined],
		]);
	});

	it("names a merge problem's entry by the losing plugin's listing: a scope's two segments, a single file's name, a link to a root of one repository's itself", async () => {
		const first = await tempRoot();
		const second = await tempRoot();
		await writePlugin(join(first, "@acme"), "x", { "server.ts": "" });
		await writeFiles(first, { "solo.server.ts": "" });
		await writePlugin(join(second, "@acme"), "x", { "server.ts": "" });
		await writeFiles(second, { "solo.server.ts": "" });
		// `p`, a link to its own root: a repository folder, though its plugin's repository is the root.
		await writePlugin(first, "p", { "server.ts": "" });
		const mixed = await tempRoot();
		await writeFiles(mixed, { "server.ts": "" });
		await symlink(".", join(mixed, "p"));
		const found = await discoverPlugins([first, second, mixed], { kinds: KINDS }, context);
		expect(found.problems.map(({ root, entry }) => [root, entry])).toEqual([
			[await realpath(second), "@acme/x"],
			[await realpath(second), "solo"],
			[await realpath(mixed), "p"],
		]);
	});

	it("names a missing listed folder's entry by the link to its repository in a root of links (Opus)", async () => {
		const links = await tempRoot();
		const copy = await tempRoot();
		await writeFiles(copy, {
			"package.json": JSON.stringify({ chord: { plugins: ["polls", "missing"] } }),
			"polls/server.ts": "",
		});
		await symlink(copy, join(links, "npm-suite-abc"));
		const found = await discoverPlugins([links], { kinds: KINDS }, context);
		expect(found.plugins.map(({ name }) => name)).toEqual(["npm-suite-abc/polls"]);
		expect(found.problems.map(({ path, entry, claim }) => [path, entry, claim])).toEqual([
			[join(await realpath(copy), "missing"), "npm-suite-abc", { kind: "exact", name: "npm-suite-abc/missing" }],
		]);
	});

	it("composes with only: a folder the specific root doesn't select neither shadows nor claims; a selected one does", async () => {
		const { own, shared } = await stacked();
		await writePlugin(own, "a", { "server.ts": "" });
		await writeFiles(join(own, "b"), { "package.json": "{", "server.ts": "" });
		await writePlugin(shared, "a", { "server.ts": "" });
		await writePlugin(shared, "b", { "server.ts": "" });
		await writePlugin(shared, "c", { "server.ts": "" });
		const found = await discoverPlugins(
			[
				{ path: own, stack: "owner", only: ["a", "c"] },
				{ path: shared, stack: "owner" },
			],
			{ kinds: KINDS },
			context,
		);
		const [real, sharedReal] = [await realpath(own), await realpath(shared)];
		expect(found.plugins.map(({ name, root }) => [name, root])).toEqual([
			["a", real],
			["b", sharedReal],
			["c", sharedReal],
		]);
		expect(shadowsOf(found)).toEqual([["a", "a", join(real, "a")]]);
		expect(found.problems.map(({ error, claim }) => [error, claim])).toEqual([
			['only: "c" is not a plugin folder of this root', undefined],
		]);
	});

	it("claims only the selected names a broken repository of a root with only covers; its unselected sibling loads (Astra)", async () => {
		for (const suite of ["suite", "@org/suite"]) {
			const { own, shared } = await stacked();
			await writeFiles(own, { [`${suite}/package.json`]: "{" });
			await writeFiles(shared, {
				[`${suite}/package.json`]: JSON.stringify({ chord: { plugins: ["a", "b"] } }),
				[`${suite}/a/server.ts`]: "",
				[`${suite}/b/server.ts`]: "",
			});
			const found = await discoverPlugins(
				[
					{ path: own, stack: "owner", only: [`${suite}/a`] },
					{ path: shared, stack: "owner" },
				],
				{ kinds: KINDS },
				context,
			);
			// One problem for the broken repository, which accounts for the selected name: no "not a plugin folder" beside it.
			expect(found.problems.map(({ path, entry }) => [path, entry])).toEqual([
				[join(await realpath(own), suite), suite],
			]);
			expect(shadowsOf(found)).toEqual([[`${suite}/a`, `${suite}/a`, join(await realpath(own), suite)]]);
			expect(found.plugins.map(({ name }) => name)).toEqual([`${suite}/b`]);
		}
	});

	it("claims the selected names of a repository broken as a whole whatever only selects of it, never of a valid one (Astra)", async () => {
		const cases = [
			{
				how: "lists nothing",
				own: { "suite/package.json": JSON.stringify({ chord: { plugins: [] } }) },
				only: ["suite/a"],
			},
			{ how: "no plugin", own: { "suite/package.json": "{}" }, only: ["suite/a"] },
			{ how: "no plugin, both selected", own: { "suite/package.json": "{}" }, only: ["suite", "suite/a"] },
			{
				how: "a valid listing without it",
				own: { "suite/package.json": JSON.stringify({ chord: { plugins: ["b"] } }), "suite/b/server.ts": "" },
				only: ["suite/a"],
			},
		] as const;
		for (const { how, own: files, only } of cases) {
			const { own, shared } = await stacked();
			await writeFiles(own, files);
			await writeFiles(shared, {
				"suite/package.json": JSON.stringify({ chord: { plugins: ["a", "b"] } }),
				"suite/a/server.ts": "",
				"suite/b/server.ts": "",
			});
			const found = await discoverPlugins(
				[
					{ path: own, stack: "owner", only },
					{ path: shared, stack: "owner" },
				],
				{ kinds: KINDS },
				context,
			);
			const real = await realpath(own);
			if (how === "a valid listing without it") {
				// The selected name is no folder of a valid repository: a plain problem, no claim.
				expect(found.problems.map(({ error, claim }) => [error, claim])).toEqual([
					['only: "suite/a" is not a plugin folder of this root', undefined],
				]);
				expect([how, found.plugins.map(({ name }) => name)]).toEqual([how, ["suite/a", "suite/b"]]);
				continue;
			}
			// One problem, the repository's, which accounts for every selected name of it.
			expect([how, found.problems.map(({ path, entry }) => [path, entry])]).toEqual([
				how,
				[[join(real, "suite"), "suite"]],
			]);
			expect([how, shadowsOf(found)]).toEqual([how, [["suite/a", "suite/a", join(real, "suite")]]]);
			expect([how, found.plugins.map(({ name }) => name)]).toEqual([how, ["suite/b"]]);
		}
	});

	it("visits no part of a root that is one repository with only []; a selection visiting a broken one claims its names", async () => {
		const { own, shared } = await stacked();
		await writeFiles(own, { "package.json": JSON.stringify({ chord: { plugins: [] } }) });
		const empty = await discoverPlugins([{ path: own, required: true, only: [] }], { kinds: KINDS }, context);
		expect(empty).toEqual({ plugins: [], shadowed: [], problems: [] });
		await writeFiles(own, {
			"package.json": JSON.stringify({ chord: { plugins: ["a", "b", "b/sub"] } }),
			"a/server.ts": "",
			"b/server.ts": "",
			"b/sub/server.ts": "",
		});
		await writePlugin(shared, "a", { "server.ts": "" });
		const found = await discoverPlugins(
			[
				{ path: own, stack: "owner", required: true, only: ["a"] },
				{ path: shared, stack: "owner" },
			],
			{ kinds: KINDS },
			context,
		);
		const real = await realpath(own);
		// The whole listing is broken: the root's problem (fatal at `load`: the root is required) claims the selected `a`.
		expect(found.problems.map(({ path, error, required, entry }) => [path, error, required, entry])).toEqual([
			[real, 'package.json: chord.plugins lists "b/sub" inside the listed "b"', true, undefined],
		]);
		expect(shadowsOf(found)).toEqual([["a", "a", real]]);
		expect(found.plugins).toEqual([]);
	});

	it("is as today without stacks: the first root's plugin wins, the other is a problem", async () => {
		const first = await tempRoot();
		const second = await tempRoot();
		await writePlugin(first, "same", { "server.ts": "" });
		await writePlugin(second, "same", { "server.ts": "" });
		const found = await discoverPlugins([first, second], { kinds: KINDS }, context);
		expect(found.shadowed).toEqual([]);
		expect(found.problems.map(({ entry }) => entry)).toEqual(["same"]);
	});
});

describe("discovery: overlapping roots (ERNDL-1292, D113)", () => {
	it("keeps the earlier root's plugin when another lies inside or around its directory, single-file plugins too", async () => {
		const a = await realpath(await tempRoot());
		const outer = await writePlugin(a, "outer", { "server.ts": "" });
		const nested = join(outer, "user-plugins");
		const inner = await writePlugin(nested, "polls", { "worker.ts": "" });
		await writeFiles(nested, { "hello.server.ts": "" });
		const outerFirst = await discoverPlugins([a, nested], { kinds: KINDS }, context);
		expect(outerFirst.plugins.map(({ name }) => name)).toEqual(["outer"]);
		const overlaps = (name: string, other: string, at: string) =>
			`plugin "${name}" overlaps plugin "${other}" (${at}): plugins never lie inside one another`;
		expect(outerFirst.problems.map(({ path, error }) => [path, error])).toEqual([
			[inner, overlaps("polls", "outer", outer)],
			[join(nested, "hello.server.ts"), overlaps("hello", "outer", outer)],
		]);
		const innerFirst = await discoverPlugins([nested, a], { kinds: KINDS }, context);
		expect(innerFirst.plugins.map(({ name }) => name)).toEqual(["hello", "polls"]);
		expect(innerFirst.problems.map(({ error }) => error)).toEqual([overlaps("outer", "polls", inner)]);
		// Single-file plugins of one root share it, and a directory plugin beside them is no overlap.
		const b = await realpath(await tempRoot());
		await writeFiles(b, { "one.server.ts": "", "two.server.ts": "" });
		await writePlugin(b, "three", { "server.ts": "" });
		expect((await discoverPlugins([b], { kinds: KINDS }, context)).problems).toEqual([]);
	});

	it("keeps both when one lies in the other's node_modules: an app's built-ins installed in a plugin author's folder", async () => {
		const authors = await realpath(await tempRoot());
		const hello = await writePlugin(authors, "hello", { "server.ts": "" });
		const builtIns = join(hello, "node_modules", "@acme", "app", "plugins");
		await writePlugin(builtIns, "chrome", { "server.ts": "" });
		for (const roots of [
			[builtIns, authors],
			[authors, builtIns],
		]) {
			const found = await discoverPlugins(roots, { kinds: KINDS }, context);
			expect(found.problems).toEqual([]);
			expect(found.plugins.map(({ name }) => name).sort()).toEqual(["chrome", "hello"]);
		}
	});
});

describe("discovery: repositories of several plugins (chord.plugins)", () => {
	it("lists the folders chord.plugins names: paths, globs and exclusions; no package.json of their own needed", async () => {
		const root = await tempRoot();
		await writeFiles(join(root, "bob"), {
			"package.json": JSON.stringify({ chord: { plugins: ["./notes/", "extra/*", "!extra/old", "deep/**/p?"] } }),
			"server.ts": "",
			"notes/worker.ts": "",
			"unlisted/worker.ts": "",
			"extra/search/worker.ts": "",
			"extra/old/worker.ts": "",
			"deep/a/b/p1/worker.ts": "",
			"shared/vote.ts": "",
		});
		const { plugins, problems } = await discoverPlugins([root], { kinds: KINDS }, context);
		expect(problems).toEqual([]);
		const real = await realpath(root);
		expect(named(plugins, real)).toEqual([
			["bob/deep/a/b/p1", "bob/deep/a/b/p1"],
			["bob/extra/search", "bob/extra/search"],
			["bob/notes", "bob/notes"],
		]);
		expect(plugins.map(({ repo, package: own }) => [repo, own?.dir])).toEqual(
			plugins.map(() => [join(real, "bob"), join(real, "bob")]),
		);
	});

	it("lists the repository itself as `.`, and reports a listed folder inside another listed one (Opus N5)", async () => {
		const root = await tempRoot();
		await writeFiles(join(root, "one"), {
			"package.json": JSON.stringify({ chord: { plugins: ["."] } }),
			"worker.ts": "",
		});
		await writeFiles(join(root, "two"), {
			"package.json": JSON.stringify({ chord: { plugins: [".", "./sub"] } }),
			"sub/server.ts": "",
		});
		const { plugins, problems } = await discoverPlugins([root], { kinds: KINDS }, context);
		expect(plugins.map(({ name }) => name)).toEqual(["one"]);
		expect(problems.map(({ error }) => error)).toEqual([
			'package.json: chord.plugins lists "sub" inside the listed "."',
		]);
	});

	it("reports a manifest that is no list, lists nothing, leaves the repository, names no directory or a folder without a facet file", async () => {
		const root = await tempRoot();
		const manifest = (plugins: unknown) => JSON.stringify({ chord: { plugins } });
		await writeFiles(root, {
			"a/package.json": manifest({ "@bob/notes": "github:bob/plugins#v1:notes" }),
			"b/package.json": manifest(["nothing/*"]),
			"c/package.json": manifest(["../a"]),
			"d/package.json": manifest(["./file.txt"]),
			"d/file.txt": "",
			"e/package.json": manifest(["contracts"]),
			"e/contracts/contract.ts": "",
		});
		const { plugins, problems } = await discoverPlugins([root], { kinds: KINDS }, context);
		const real = await realpath(root);
		expect(plugins).toEqual([]);
		expect(problems.map(({ path, error }) => [path.slice(real.length + 1), error])).toEqual([
			["a", "package.json: chord.plugins is not a list of plugin folders"],
			["b", "package.json: chord.plugins lists no plugin folder"],
			["c", 'package.json: chord.plugins "../a" leaves the repository'],
			["d/file.txt", "listed in chord.plugins, not a directory"],
			["e/contracts", "listed in chord.plugins, has no facet file"],
		]);
	});

	it("lists a folder whose name starts with `..` (`..generated`): it lies inside the repository (ERNDL-1588)", async () => {
		const root = await tempRoot();
		await writeFiles(join(root, "bob"), {
			"package.json": JSON.stringify({ chord: { plugins: ["..generated", "../a"] } }),
			"..generated/worker.ts": "",
		});
		await writeFiles(join(root, "a"), { "worker.ts": "" });
		const { plugins, problems } = await discoverPlugins([root], { kinds: KINDS }, context);
		const real = await realpath(root);
		expect(problems.map(({ error }) => error)).toEqual(['package.json: chord.plugins "../a" leaves the repository']);
		expect(plugins.map(({ name }) => name)).toEqual(["a"]);
		await writeFiles(join(root, "bob"), { "package.json": JSON.stringify({ chord: { plugins: ["..generated"] } }) });
		// A repository whose workspaces name its `..x` folder: that folder's package installs at the repository's top.
		await writeFiles(join(root, "sue"), {
			"package.json": JSON.stringify({ chord: { plugins: ["..generated"] }, workspaces: ["..generated"] }),
			"..generated/package.json": JSON.stringify({ dependencies: {} }),
			"..generated/worker.ts": "",
		});
		const again = await discoverPlugins([root], { kinds: KINDS }, context);
		expect(again.problems).toEqual([]);
		expect(named(again.plugins, real)).toEqual([
			["a", "a"],
			["bob/..generated", "bob/..generated"],
			["sue/..generated", "sue/..generated"],
		]);
		const [, bob, sue] = again.plugins;
		// Its package is the repository's (the nearest package.json above it, inside the repository).
		expect(bob!.package?.dir).toBe(join(real, "bob"));
		expect(sue!.package).toMatchObject({ dir: join(real, "sue", "..generated"), top: join(real, "sue") });
	});

	it("finds a member's install top as npm's workspaces match it: braces and `!` exclusions", async () => {
		const root = await tempRoot();
		await writeFiles(join(root, "suite"), {
			"package.json": JSON.stringify({
				workspaces: ["{apps,plugins}/*", "!plugins/draft"],
				chord: { plugins: ["plugins/reader", "plugins/draft"] },
			}),
			"plugins/reader/package.json": JSON.stringify({ name: "reader" }),
			"plugins/reader/web.ts": "",
			"plugins/draft/package.json": JSON.stringify({ name: "draft" }),
			"plugins/draft/web.ts": "",
		});
		const real = await realpath(root);
		const { plugins } = await discoverPlugins([root], { kinds: ["web"] }, context);
		expect(plugins.map(({ name, package: own }) => [name, own?.top.slice(real.length)])).toEqual([
			["suite/plugins/draft", "/suite/plugins/draft"],
			["suite/plugins/reader", "/suite"],
		]);
	});

	for (const [layout, workspaces] of [
		["a trailing slash", ["plugins/*/"]],
		["a later inclusion after an exclusion", ["plugins/*", "!plugins/reader", "plugins/reader"]],
	] as const) {
		it(`finds the install top npm links a member at: ${layout}`, async () => {
			const root = await tempRoot();
			const suite = join(await realpath(root), "suite");
			await writeFiles(suite, {
				"package.json": JSON.stringify({
					name: "suite",
					version: "1.0.0",
					workspaces,
					chord: { plugins: ["plugins/reader"] },
				}),
				"plugins/reader/package.json": JSON.stringify({ name: "reader", version: "1.0.0" }),
				"plugins/reader/web.ts": "",
			});
			// npm's own reading: it links the member at the top (offline, no registry).
			execFileSync("npm", ["install", "--offline", "--ignore-scripts", "--no-fund", "--no-audit"], {
				cwd: suite,
				timeout: 60_000,
			});
			expect(JSON.parse(readFileSync(join(suite, "node_modules", "reader", "package.json"), "utf8")).name).toBe(
				"reader",
			);
			const { plugins } = await discoverPlugins([root], { kinds: ["web"] }, context);
			expect(plugins[0]?.package?.top).toBe(suite);
		});
	}

	for (const workspaces of [
		["./plugins/*", "!./plugins/draft"],
		["!plugins/draft", "plugins/*"],
	]) {
		it(`leaves a member npm excludes in its own folder: ${JSON.stringify(workspaces)}`, async () => {
			const root = await tempRoot();
			const suite = join(await realpath(root), "suite");
			await writeFiles(suite, {
				"package.json": JSON.stringify({
					name: "suite",
					version: "1.0.0",
					workspaces,
					chord: { plugins: ["plugins/draft", "plugins/reader"] },
				}),
				...Object.fromEntries(
					["draft", "reader"].flatMap((name) => [
						[`plugins/${name}/package.json`, JSON.stringify({ name, version: "1.0.0" })],
						[`plugins/${name}/web.ts`, ""],
					]),
				),
			});
			execFileSync("npm", ["install", "--offline", "--ignore-scripts", "--no-fund", "--no-audit"], {
				cwd: suite,
				timeout: 60_000,
			});
			const linked = ["draft", "reader"].filter((name) =>
				existsSync(join(suite, "node_modules", name, "package.json")),
			);
			expect(linked).toEqual(["reader"]);
			const { plugins } = await discoverPlugins([root], { kinds: ["web"] }, context);
			expect(
				plugins.filter(({ package: own }) => own?.top === suite).map(({ name }) => name.split("/").pop()),
			).toEqual(linked);
		});
	}

	it("follows an in-repository directory link a glob has segments left to match, named by the path it matched", async () => {
		const root = await tempRoot();
		await writeFiles(join(root, "suite"), {
			"package.json": JSON.stringify({ chord: { plugins: ["plugins/*"] } }),
			"src/reader/web.ts": "",
		});
		await symlink("src", join(root, "suite", "plugins"), "dir");
		const { plugins, problems } = await discoverPlugins([root], { kinds: ["web"] }, context);
		expect([problems.map(({ error }) => error), plugins.map(({ name }) => name)]).toEqual([
			[],
			["suite/plugins/reader"],
		]);
		expect(plugins[0]?.dir).toBe(join(await realpath(root), "suite", "src", "reader"));
	});

	it("reads a folder only while a glob's segments left may match below it: a plain * reads the top alone", async () => {
		const root = await tempRoot();
		await writeFiles(root, {
			"package.json": JSON.stringify({ chord: { plugins: ["*"] } }),
			"reader/web.ts": "",
			"reader/test/fixtures/screens/data/sample.ts": "",
		});
		const real = await realpath(root);
		const io = discoveryIo((call) => call());
		const read: string[] = [];
		const counting = {
			...io,
			readdirTyped: (path: string) => {
				read.push(path.slice(real.length) || "/");
				return io.readdirTyped(path);
			},
		};
		const listed = await listPluginRoot(root, { kinds: ["web"] }, counting, context);
		expect(listed.kind === "listed" ? listed.listing.discovery.plugins.map(({ name }) => name) : listed).toEqual([
			"reader",
		]);
		expect(read).toEqual(["/"]);
	});
});

describe("discovery: single-file plugins (slice 12 §4)", () => {
	it("groups <name>.<kind>.<ext> files at a root's top by name, one facet per file, without package.json", async () => {
		const root = await tempRoot();
		await writeFiles(root, {
			"hello.server.ts": "",
			"hello.web.tsx": "",
			"clock.worker.mjs": "",
			"notes.md": "",
			"helper.ts": "",
			"other.thing.ts": "",
		});
		const { plugins, problems } = await discoverPlugins([root], { kinds: KINDS }, context);
		const real = await realpath(root);
		expect(problems).toEqual([]);
		const of = { dir: real, root: real, repo: real, required: false, layout: "file", package: undefined };
		expect(plugins).toEqual([
			{ name: "clock", ...of, facets: { worker: join(real, "clock.worker.mjs") } },
			{
				name: "hello",
				...of,
				facets: { server: join(real, "hello.server.ts"), web: join(real, "hello.web.tsx") },
			},
		]);
	});

	it("reports an invalid name and two files of a kind; a repository of the same name wins", async () => {
		const root = await tempRoot();
		await writeFiles(root, {
			"B@d.server.ts": "",
			"twice.server.ts": "",
			"twice.server.js": "",
			"notes.server.ts": "",
		});
		const dir = await writePlugin(root, "notes", { "server.ts": "" });
		const { plugins, problems } = await discoverPlugins([root], { kinds: KINDS }, context);
		const real = await realpath(root);
		expect(plugins.map(({ name, layout, dir: at }) => [name, layout, at])).toEqual([
			["notes", "directory", await realpath(dir)],
		]);
		expect(problems.map(({ path, error }) => ({ path, error }))).toEqual([
			{ path: join(real, "B@d.server.ts"), error: '"B@d" is no plugin name' },
			{ path: join(real, "twice.server.js"), error: "two server facets: twice.server.js, twice.server.ts" },
			{ path: join(real, "notes.server.ts"), error: `plugin "notes" is in ${await realpath(dir)} already` },
		]);
	});
});

describe("a call that finds no descriptor (D207)", () => {
	it("rejects with Node's error: no missing entry, no invalid manifest", async () => {
		const root = await realpath(await tempRoot());
		const dir = await writePlugin(root, "p", { "server.ts": "" });
		for (const call of [`readFile ${join(dir, "package.json")}`, `stat ${dir}`]) {
			unavailable.add(call);
			try {
				await expect(discoverPlugins([root], { kinds: KINDS }, context)).rejects.toMatchObject({ code: "EMFILE" });
			} finally {
				unavailable.delete(call);
			}
		}
		expect((await discoverPlugins([root], { kinds: KINDS }, context)).plugins.map(({ name }) => name)).toEqual(["p"]);
	});
});

describe("inside: a `..` component leaves a directory, a name starting with `..` does not (ERNDL-1588)", () => {
	it("counts a path under the directory, a `..x` name included, and nothing else", () => {
		expect(inside("/r", "/r/a/b.ts")).toBe(true);
		expect(inside("/r", "/r/..generated/page.ts")).toBe(true);
		expect(inside("/r", "/r/...")).toBe(true);
		expect(inside("/r", "/r")).toBe(false);
		expect(inside("/r", "/")).toBe(false);
		expect(inside("/r", "/r2/a.ts")).toBe(false);
		expect(inside("/r/a", "/r/b/c.ts")).toBe(false);
	});
});

describe("samePlugin", () => {
	it("tells a plugin that builds otherwise: another root or requiredness, directory, repository, layout, facet files or package folder", () => {
		const own = { dir: "/a/p", top: "/a/p", dependencies: [], external: [], hash: "h" };
		const plugin: Plugin = {
			name: "p",
			dir: "/a/p",
			root: "/a",
			repo: "/a/p",
			required: false,
			layout: "directory",
			facets: { server: "/a/p/server.ts", web: "/a/p/web.ts" },
			package: own,
		};
		expect(samePlugin(plugin, { ...plugin, facets: { web: "/a/p/web.ts", server: "/a/p/server.ts" } })).toBe(true);
		expect(samePlugin(plugin, { ...plugin, package: { ...own, hash: "other", dependencies: ["x"] } })).toBe(true);
		const others: readonly Partial<Plugin>[] = [
			{ root: "/b" },
			{ required: true },
			{ dir: "/b/p" },
			{ repo: "/a" },
			{ layout: "file" as const },
			{ facets: { server: "/a/p/server.ts" } },
			{ facets: { server: "/a/p/server.ts", web: "/a/p/web.tsx" } },
			{ facets: { server: "/a/p/server.ts", worker: "/a/p/web.ts" } },
			{ package: undefined },
			{ package: { ...own, dir: "/a" } },
			{ package: { ...own, top: "/a" } },
		];
		for (const other of others) {
			expect(samePlugin(plugin, { ...plugin, ...other })).toBe(false);
		}
	});
});

describe("choosing among discovered plugins (ERNDL-1839)", () => {
	/** A synthetic plugin `name` of root `/r`, required as `required`. */
	const pluginOf = (name: string, required: boolean): Plugin => ({
		name,
		dir: `/r/${name}`,
		root: "/r",
		repo: `/r/${name}`,
		required,
		layout: "directory",
		facets: { server: `/r/${name}/server.ts` },
		package: undefined,
	});
	const [a, b, c, d] = [pluginOf("a", false), pluginOf("b", true), pluginOf("c", false), pluginOf("d", true)];
	const found: Discovery = { plugins: [a, b, c, d], shadowed: [], problems: [] };

	it("moves an excluded plugin to excluded with its reason, both lists in discovery's order", () => {
		const choices = new Map([
			["c", { kind: "exclude", reason: "Turned off" }],
			["a", { kind: "exclude", reason: "Denied by the admin" }],
		] as const);
		const chosen = chooseAmong(found, choices);
		expect(chosen.plugins).toEqual([b, d]);
		expect(chosen.excluded).toEqual([
			{ plugin: a, reason: "Denied by the admin" },
			{ plugin: c, reason: "Turned off" },
		]);
		expect(chosen.choices).toBe(choices);
	});

	it("gives a plugin loaded with other requiredness a new record, and keeps the record of one loaded as it is or not named", () => {
		const chosen = chooseAmong(
			found,
			new Map([
				["a", { kind: "load", required: true }],
				["b", { kind: "load", required: false }],
				["c", { kind: "load", required: false }],
			] as const),
		);
		expect(chosen.plugins).toEqual([{ ...a, required: true }, { ...b, required: false }, c, d]);
		expect(chosen.plugins[2]).toBe(c);
		expect(chosen.plugins[3]).toBe(d);
		expect(chosen.excluded).toEqual([]);
	});
});
