// The plugin roots of one start (`src/root-set.ts`): shipped first (required), the admin's folders of repositories
// (required), the sources root (per plugin), a test's own roots (required), then both owner roots as one stack, left
// out under `ownFolder: false`; each plugin's and each discovery problem's source by its root and, in the sources root,
// by its link as the sources' list names it now (also after a flip), never by a path; a discovery listed under a root
// that moved before its judgement is refused; a root that is the same folder as an earlier one of another sort is
// refused, naming both, the owner's two roots at one folder being one stack's.

import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm, symlink, unlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import type { DiscoveryProblem, Plugin } from "@earendil-works/chord/plugins";
// `/v1` first: the base's modules import it, and it re-exports the things layer's (import order).
import "@earendil-works/pi-roam/v1";
import {
	type ConfigSource,
	BACKGROUND_CONTEXT as context,
	type PluginName,
	type PluginSourceKey,
} from "@earendil-works/pi-roam/v1";
import { UntrustedFolder } from "../src/files.ts";
import { NO_PLUGIN_POLICY, type PluginPolicy } from "../src/plugin-policy.ts";
import { type LinkedSource, type LinkedSources, RootMoved, type RootSetInput, rootSetOf } from "../src/root-set.ts";
import { collected } from "./until.ts";

const ADMIN_FILE: ConfigSource = { kind: "file", path: "/etc/pi/pi.json" };

const ACME: PluginPolicy = {
	...NO_PLUGIN_POLICY,
	ownFolder: { on: false, origin: ADMIN_FILE },
	sources: {
		specs: [
			{
				spec: { kind: "dir", path: "/opt/acme/pi-plugins" },
				request: "dir:/opt/acme/pi-plugins",
				label: "/opt/acme/pi-plugins",
				folder: "repositories",
			},
			{
				spec: { kind: "npm", name: "@acme/tools", want: { kind: "version", version: "2.1.0" } },
				request: "npm:@acme/tools@2.1.0",
				label: "npm:@acme/tools@2.1.0",
			},
		],
		origin: ADMIN_FILE,
	},
	required: { names: new Set(["acme.tools" as PluginName]), origin: ADMIN_FILE },
};

/** A sources' list whose entries can change, as the base's does after a flip. */
function sourcesList(entries: LinkedSource[]): { list: () => LinkedSources; entries: LinkedSource[] } {
	const list = (): LinkedSources => ({
		sources: entries,
		byLink: (link) => entries.find((entry) => entry.link === link),
	});
	return { list, entries };
}

function entry(link: string, layer: LinkedSource["layer"], origin: LinkedSource["origin"]): LinkedSource {
	return { link, source: `npm:${link}` as PluginSourceKey, label: `label of ${link}`, layer, origin, admitted: true };
}

function input(policy: PluginPolicy, links: () => LinkedSources, overrides: Partial<RootSetInput> = {}): RootSetInput {
	return {
		policy,
		shipped: [{ path: "/p4/plugins" }],
		installed: false,
		tested: [],
		ownRoots: ["/home/ana/.config/pi/server/default/plugins", "/home/ana/.config/pi/plugins"],
		sourcesRoot: "/data/plugin-sources",
		links,
		...overrides,
	};
}

function plugin(root: string, name: string): Plugin {
	return {
		name,
		dir: `${root}/${name}`,
		root,
		repo: `${root}/${name.split("/")[0]}`,
		required: false,
		layout: "directory",
		facets: {},
		package: undefined,
	};
}

function problem(root: string, entry?: string): DiscoveryProblem {
	return {
		path: `${root}/${entry ?? ""}`,
		error: "broken",
		root,
		required: false,
		...(entry === undefined ? {} : { entry }),
	};
}

describe("the roots", () => {
	it("are shipped, the admin's folders, the sources root, then both owner roots as one stack", () => {
		const { list } = sourcesList([]);
		const set = rootSetOf(input({ ...ACME, ownFolder: { on: true, origin: undefined } }, list));
		assert.deepEqual(set.roots, [
			{ path: "/p4/plugins", origin: "earendil", required: true },
			{ path: "/opt/acme/pi-plugins", origin: "installed", required: true },
			{ path: "/data/plugin-sources", origin: "per_plugin", required: false },
			{
				path: "/home/ana/.config/pi/server/default/plugins",
				origin: "yours",
				required: false,
				layer: "own",
				stack: "owner",
			},
			{ path: "/home/ana/.config/pi/plugins", origin: "yours", required: false, layer: "shared", stack: "owner" },
		]);
	});

	it("leave out both owner roots under ownFolder: false, and --dir's one", () => {
		const { list } = sourcesList([]);
		for (const ownRoots of [["/own", "/shared"], ["/dir/plugins"]]) {
			const set = rootSetOf(input(ACME, list, { ownRoots }));
			assert.deepEqual(
				set.roots.map((root) => root.path),
				["/p4/plugins", "/opt/acme/pi-plugins", "/data/plugin-sources"],
			);
		}
	});

	it("without an admin file: shipped, the sources root and the owner roots", () => {
		const { list } = sourcesList([]);
		const set = rootSetOf(input(NO_PLUGIN_POLICY, list, { ownRoots: ["/dir/plugins"] }));
		assert.deepEqual(
			set.roots.map((root) => root.path),
			["/p4/plugins", "/data/plugin-sources", "/dir/plugins"],
		);
	});

	it("mark an installed release's shipped roots installed, keep a test's chosen built-ins, and a test's own roots required", () => {
		const { list } = sourcesList([]);
		const set = rootSetOf(
			input(NO_PLUGIN_POLICY, list, {
				shipped: [{ path: "/p4/plugins", only: ["chrome", "control"] }, { path: "/tmp/shipped" }],
				installed: true,
				tested: ["/tmp/tested"],
			}),
		);
		assert.deepEqual(set.roots.slice(0, 4), [
			{ path: "/p4/plugins", origin: "earendil", required: true, only: ["chrome", "control"], installed: true },
			{ path: "/tmp/shipped", origin: "earendil", required: true, installed: true },
			{ path: "/data/plugin-sources", origin: "per_plugin", required: false },
			{ path: "/tmp/tested", origin: "yours", required: true },
		]);
	});

	it("give a test server's one owner root the Pi's own layer", () => {
		const { list } = sourcesList([]);
		const set = rootSetOf(input(NO_PLUGIN_POLICY, list, { ownRoots: ["/data/plugins"] }));
		assert.deepEqual(set.roots.at(-1), {
			path: "/data/plugins",
			origin: "yours",
			required: false,
			layer: "own",
			stack: "owner",
		});
	});
});

describe("sourceOf and originOf", () => {
	it("answer by root: shipped, an admin folder, a test's root, an owner root", () => {
		const { list } = sourcesList([]);
		const set = rootSetOf(input({ ...ACME, ownFolder: { on: true, origin: undefined } }, list, { tested: ["/t"] }));
		assert.deepEqual(set.sourceOf(plugin("/p4/plugins", "notes")), { kind: "shipped" });
		assert.equal(set.originOf(plugin("/p4/plugins", "notes")), "earendil");
		assert.deepEqual(set.sourceOf(plugin("/opt/acme/pi-plugins", "tools")), {
			kind: "admin",
			source: "/opt/acme/pi-plugins",
			origin: ADMIN_FILE,
		});
		assert.equal(set.originOf(plugin("/opt/acme/pi-plugins", "tools")), "installed");
		assert.deepEqual(set.sourceOf(plugin("/t", "probe")), { kind: "tested" });
		const own = "/home/ana/.config/pi/plugins";
		assert.deepEqual(set.sourceOf(plugin(own, "mine")), { kind: "own_folder", root: own });
		assert.equal(set.originOf(plugin(own, "mine")), "yours");
	});

	it("answer in the sources root by the link as listed now, after a flip too", () => {
		const { list, entries } = sourcesList([entry("npm-tools-aaaaaaaaaaaaa", "admin", "installed")]);
		const set = rootSetOf(input(ACME, list));
		const tools = plugin("/data/plugin-sources", "npm-tools-aaaaaaaaaaaaa");
		assert.deepEqual(set.sourceOf(tools), {
			kind: "admin",
			source: "label of npm-tools-aaaaaaaaaaaaa",
			origin: ADMIN_FILE,
		});
		assert.equal(set.originOf(tools), "installed");
		// An owner installs a folder source after the start: its link is in the list at its first apply.
		const polls = plugin("/data/plugin-sources", "dir-polls-bbbbbbbbbbbbb/polls");
		entries.push(entry("dir-polls-bbbbbbbbbbbbb", "app", "yours"));
		assert.deepEqual(set.sourceOf(polls), { kind: "owner", source: "label of dir-polls-bbbbbbbbbbbbb" });
		assert.equal(set.originOf(polls), "yours");
	});

	it("take a source's layer as listed at this start", () => {
		const file = sourcesList([entry("npm-tools-aaaaaaaaaaaaa", "file", "installed")]);
		const tools = plugin("/data/plugin-sources", "npm-tools-aaaaaaaaaaaaa");
		assert.deepEqual(rootSetOf(input(NO_PLUGIN_POLICY, file.list)).sourceOf(tools), {
			kind: "owner",
			source: "label of npm-tools-aaaaaaaaaaaaa",
		});
		const admin = sourcesList([entry("npm-tools-aaaaaaaaaaaaa", "admin", "installed")]);
		assert.equal(rootSetOf(input(ACME, admin.list)).sourceOf(tools).kind, "admin");
	});

	it("refuse a plugin of no root of this start", () => {
		const { list } = sourcesList([]);
		assert.throws(
			() => rootSetOf(input(ACME, list)).sourceOf(plugin("/elsewhere", "x")),
			/no plugin root of this start/,
		);
	});
});

describe("problemSource", () => {
	it("answers by the listing root and, in the sources root, the link it came from", () => {
		const { list, entries } = sourcesList([entry("npm-tools-aaaaaaaaaaaaa", "admin", "installed")]);
		const set = rootSetOf(input({ ...ACME, ownFolder: { on: true, origin: undefined } }, list));
		assert.deepEqual(set.problemSource(problem("/p4/plugins", "notes")), { kind: "shipped" });
		assert.equal(set.problemSource(problem("/opt/acme/pi-plugins", "tools"))?.kind, "admin");
		assert.equal(set.problemSource(problem("/data/plugin-sources", "npm-tools-aaaaaaaaaaaaa"))?.kind, "admin");
		assert.equal(set.problemSource(problem("/data/plugin-sources")), undefined);
		assert.deepEqual(set.problemSource(problem("/home/ana/.config/pi/plugins", "mine")), {
			kind: "own_folder",
			root: "/home/ana/.config/pi/plugins",
		});
		assert.equal(set.problemSource(problem("/elsewhere", "x")), undefined);
		// After a flip the link names an owner's source.
		entries.splice(0, 1, entry("npm-tools-aaaaaaaaaaaaa", "app", "installed"));
		assert.equal(set.problemSource(problem("/data/plugin-sources", "npm-tools-aaaaaaaaaaaaa"))?.kind, "owner");
	});
});

describe("expectedAdmin", () => {
	it("lists the admin's links as the sources' list names them now", () => {
		const { list, entries } = sourcesList([
			entry("npm-tools-aaaaaaaaaaaaa", "admin", "installed"),
			entry("npm-polls-ccccccccccccc", "app", "installed"),
		]);
		const set = rootSetOf(input(ACME, list));
		assert.deepEqual(set.expectedAdmin(), [
			{ entry: "npm-tools-aaaaaaaaaaaaa", source: "label of npm-tools-aaaaaaaaaaaaa", origin: ADMIN_FILE },
		]);
		entries.push(entry("git-suite-ddddddddddddd", "admin", "installed"));
		assert.equal(set.expectedAdmin().length, 2);
		assert.deepEqual(rootSetOf(input(NO_PLUGIN_POLICY, list)).expectedAdmin(), []);
	});
});

describe("resolve", () => {
	it("finds an owner's root by its link's target now, as discovery lists it", async (t) => {
		const own = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-root-set-")));
		t.after(() => rm(own, { recursive: true, force: true }));
		for (const name of ["old", "new"]) await mkdir(join(own, name));
		const root = join(own, "plugins");
		await symlink(join(own, "old"), root);
		const { list } = sourcesList([]);
		const set = rootSetOf(input(NO_PLUGIN_POLICY, list, { ownRoots: [root] }));
		await set.resolve(context);
		assert.deepEqual(set.sourceOf(plugin(join(own, "old"), "mine")), { kind: "own_folder", root });
		await unlink(root);
		await symlink(join(own, "new"), root);
		await set.resolve(context);
		assert.deepEqual(set.sourceOf(plugin(join(own, "new"), "mine")), { kind: "own_folder", root });
		assert.throws(() => set.sourceOf(plugin(join(own, "old"), "mine")), /no plugin root of this start/);
	});

	// Astra, carry-over recheck 4: a worker's discovery judged while an Apply's waited to be adopted took its place;
	// recheck 5: adopting the earlier one dropped the later judgement's roots, which it still judged by.
	it("adopts an installed discovery by its own roots, the one judged since keeping its own", async (t) => {
		const own = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-root-set-")));
		t.after(() => rm(own, { recursive: true, force: true }));
		for (const name of ["boot", "applied", "later"]) await mkdir(join(own, name));
		const root = join(own, "plugins");
		const pointAt = async (name: string) => {
			await unlink(root).catch(() => {});
			await symlink(join(own, name), root);
		};
		await pointAt("boot");
		const { list } = sourcesList([]);
		const set = rootSetOf(input(NO_PLUGIN_POLICY, list, { ownRoots: [root] }));
		await set.resolve(context);
		const listing = (name: string) => ({ plugins: [plugin(join(own, name), "mine")], shadowed: [], problems: [] });
		await pointAt("applied");
		const applied = listing("applied");
		await set.judging(applied, context);
		await pointAt("later");
		await set.judging(listing("later"), context);
		set.adopt(applied);
		assert.doesNotThrow(() => set.sourceOf(plugin(join(own, "applied"), "mine")), "the adopted discovery's roots");
		assert.doesNotThrow(() => set.sourceOf(plugin(join(own, "later"), "mine")), "the later judgement's roots");
		assert.throws(() => set.sourceOf(plugin(join(own, "boot"), "mine")), /no plugin root of this start/);
	});

	// Rule 8: the root set keeps a judged discovery's roots by the discovery, weakly.
	it("keeps no judged discovery alive", async () => {
		const { list } = sourcesList([]);
		const set = rootSetOf(input(NO_PLUGIN_POLICY, list));
		const judged = (() => {
			const discovery = { plugins: [], shadowed: [], problems: [] };
			return { discovery: new WeakRef(discovery), judging: set.judging(discovery, context) };
		})();
		await judged.judging;
		assert.ok(await collected([judged.discovery]), "the discovery is dropped with its roots");
		// The root set, the cache's owner, still in use after the collection.
		assert.equal(set.sourceOf(plugin("/p4/plugins", "notes")).kind, "shipped");
	});

	// Astra, carry-over review: a root moved after its listing judged its plugins under no root, with no layer.
	it("refuses a discovery listed under a root that moved before its judgement", async (t) => {
		const own = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-root-set-")));
		t.after(() => rm(own, { recursive: true, force: true }));
		for (const name of ["old", "new"]) await mkdir(join(own, name));
		const root = join(own, "plugins");
		await symlink(join(own, "old"), root);
		const { list } = sourcesList([]);
		const set = rootSetOf(input(NO_PLUGIN_POLICY, list, { ownRoots: [root] }));
		const listed = { plugins: [plugin(join(own, "old"), "mine")], shadowed: [], problems: [] };
		// Listed and judged under the same root: judged.
		await set.judging(listed, context);
		await unlink(root);
		await symlink(join(own, "new"), root);
		await assert.rejects(set.judging(listed, context), RootMoved, "a moved root refuses the discovery");
	});

	it("refuses a root that is the same folder as an earlier root of another sort, naming both", async (t) => {
		const own = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-root-set-")));
		t.after(() => rm(own, { recursive: true, force: true }));
		const acme = join(own, "acme");
		await mkdir(acme);
		const root = join(own, "plugins");
		await symlink(acme, root);
		const { list } = sourcesList([]);
		const admin: PluginPolicy = {
			...NO_PLUGIN_POLICY,
			sources: {
				specs: [{ spec: { kind: "dir", path: acme }, request: `dir:${acme}`, label: acme, folder: "repositories" }],
				origin: ADMIN_FILE,
			},
		};
		const set = rootSetOf(input(admin, list, { ownRoots: [root] }));
		await assert.rejects(
			set.resolve(context),
			(error: unknown) => {
				assert.ok(error instanceof UntrustedFolder);
				assert.equal(error.path, root);
				assert.match(error.reason, new RegExp(`same folder as the plugin root ${acme}`));
				return true;
			},
			"a root at another root's folder refused",
		);
	});

	it("takes the owner's two roots at one folder as one stack's, the Pi's own first", async (t) => {
		const own = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-root-set-")));
		t.after(() => rm(own, { recursive: true, force: true }));
		const shared = join(own, "shared");
		await mkdir(shared);
		const root = join(own, "plugins");
		await symlink(shared, root);
		const { list } = sourcesList([]);
		const set = rootSetOf(input(NO_PLUGIN_POLICY, list, { ownRoots: [root, shared] }));
		await set.resolve(context);
		assert.deepEqual(set.sourceOf(plugin(shared, "mine")), { kind: "own_folder", root });
	});
});
