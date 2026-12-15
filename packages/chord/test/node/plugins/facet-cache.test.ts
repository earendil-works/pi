// Tests of the facet build cache for test harnesses (`src/node/plugins/facet-cache.ts`; decision "A facet build cache
// for test harnesses"):
// - what it keeps: a second lookup takes the kept facet, also another cache on its directory (another process), each
//   call its own object; a failed build, one that went through a link and one that bundled a package never kept;
// - what misses: each input a build depends on, changed: a file it read (its own, a copied one, an API file), its
//   folder's files (one added, one no build reads, one removed), a file beside a copied one, one resolution now prefers
//   outside the folder, the plugin's package.json, its facet file moved, each build option (platform, host packages,
//   public path, the API's versions and files, a repository linked into the root), Node's and esbuild's versions;
// - copies: a copy of the root at the same depth takes the kept facet, its paths moved there, equal to its own build
//   there (copied files, CSS modules, assets, API files); a copy with a byte changed misses, a copy whose output would
//   name an API file by another path misses, a root that shares a directory with the API's files is never moved from;
// - builds under way: one build for concurrent lookups, a waiting lookup ended by its own context, a change during the
//   build never kept, a file being written in a key's folder no kept facet;
// - retention: a dropped cache is collected.

import { cp, mkdir, readdir, readFile, rename, rm, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type * as Esbuild from "esbuild";
import { describe, expect, it, vi } from "vitest";
import { BACKGROUND_CONTEXT as context, withAbortSignal } from "../../../src/context/index.ts";
import {
	type BuildOptions,
	type BuiltFacet,
	buildFacet,
	discoverPlugins,
	FacetCache,
	type Plugin,
} from "../../../src/node/plugins/index.ts";
import { expectCollected } from "../../support.ts";
import { KINDS, tempRoot, writeFiles, writePackage, writePlugin } from "./support.ts";

/** The esbuild version the cache reads: the real one unless a case sets another. */
const esbuild = vi.hoisted(() => ({ version: undefined as string | undefined }));

vi.mock("esbuild", async (importOriginal) => {
	const original = await importOriginal<typeof Esbuild>();
	return {
		...original,
		get version() {
			return esbuild.version ?? original.version;
		},
	};
});

const NODE: BuildOptions = { hostPackages: ["@earendil-works/chord"], platform: "node" };
const BROWSER: BuildOptions = { hostPackages: ["@earendil-works/chord", "react/jsx-runtime"], platform: "browser" };

/** The plugin named `name` as discovery finds it in `root` now, and the discovery's plugins. */
async function discovered(root: string, name: string): Promise<{ plugin: Plugin; plugins: readonly Plugin[] }> {
	const { plugins } = await discoverPlugins([root], { kinds: KINDS }, context);
	return { plugin: plugins.find((each) => each.name === name)!, plugins };
}

/** A cache over directory `dir` (a new one by default) and a lookup through it that counts its builds. */
async function cacheIn(dir?: string) {
	const cacheDir = dir ?? (await tempRoot());
	const cache = new FacetCache({ dir: cacheDir });
	let builds = 0;
	const facet = (plugin: Plugin, kind = "worker", options: BuildOptions = NODE) =>
		cache.facet(
			plugin,
			kind,
			options,
			() => {
				builds++;
				return buildFacet(plugin, kind, options, context);
			},
			context,
		);
	return { dir: cacheDir, cache, facet, builds: () => builds };
}

/** `built`'s script, failing the test with its errors when it failed. */
function script(built: BuiltFacet): Extract<BuiltFacet, { kind: "script" }> {
	if (built.kind === "failed") throw new Error(`build failed: ${built.errors.join("\n")}`);
	return built;
}

/** A root with the `contracts` and `notes` fixtures: `notes`' worker copies `contracts/contract.ts`. */
async function notesRoot(): Promise<{ root: string; plugin: Plugin }> {
	const root = await tempRoot(["contracts", "notes"]);
	return { root, plugin: (await discovered(root, "notes")).plugin };
}

describe("what it keeps", () => {
	it("takes the kept facet at a second lookup, also through another cache on its directory: each call its own object", async () => {
		const { plugin } = await notesRoot();
		const t = await cacheIn();
		const first = script(await t.facet(plugin));
		const second = await t.facet(plugin);
		const other = await cacheIn(t.dir);
		const third = await other.facet(plugin);
		expect(t.builds() + other.builds()).toBe(1);
		expect(second).toEqual(first);
		expect(third).toEqual(first);
		expect(second).not.toBe(first);
		expect(third).not.toBe(second);
	});

	it("never keeps a failed build", async () => {
		const root = await tempRoot();
		await writePlugin(root, "broken", { "worker.ts": "export default {" });
		const { plugin } = await discovered(root, "broken");
		const t = await cacheIn();
		expect((await t.facet(plugin)).kind).toBe("failed");
		expect((await t.facet(plugin)).kind).toBe("failed");
		expect(t.builds()).toBe(2);
	});

	it("never keeps a facet whose build went through a link or bundled a package", async () => {
		const root = await tempRoot();
		const linked = await writePlugin(root, "linked", {
			"worker.ts": 'import { n } from "./lib/n.ts";\nexport default { setup: () => n };',
			"real/n.ts": "export const n = 1;",
		});
		await symlink(join(linked, "real"), join(linked, "lib"), "dir");
		const deps = await writePlugin(
			root,
			"deps",
			{ "worker.ts": 'import { pad } from "pad-dep";\nexport default { setup: () => pad };' },
			{ dependencies: { "pad-dep": "1.0.0" } },
		);
		await writePackage(deps, "pad-dep", { "index.js": "exports.pad = 1;" });
		const t = await cacheIn();
		for (const name of ["linked", "deps"]) {
			const { plugin } = await discovered(root, name);
			const built = script(await t.facet(plugin));
			expect(built.links.length + built.tops.length).toBeGreaterThan(0);
			await t.facet(plugin);
		}
		expect(t.builds()).toBe(4);
	});
});

describe("what misses: each input a build depends on, changed", () => {
	/** Builds `plugin` through a new cache, runs `change`, and gives what a lookup with what it returns builds then. */
	async function afterChange(plugin: Plugin, change: () => Promise<Plugin | undefined>, kind = "worker") {
		const t = await cacheIn();
		await t.facet(plugin, kind);
		const now = (await change()) ?? plugin;
		const built = await t.facet(now, kind);
		return { builds: t.builds(), built, fresh: await buildFacet(now, kind, NODE, context) };
	}

	it("a file it read: its own, a copied one", async () => {
		for (const file of ["notes/label.ts", "contracts/contract.ts"]) {
			const { root, plugin } = await notesRoot();
			const changed = await afterChange(plugin, async () => {
				await writeFile(join(root, file), `${await readFile(join(root, file), "utf8")}\nexport const changed = 1;`);
				return undefined;
			});
			expect(changed.builds, file).toBe(2);
			expect(changed.built).toEqual(changed.fresh);
		}
	});

	it("its folder's files: one added (also one no build reads), one removed", async () => {
		const edits: ((root: string) => Promise<unknown>)[] = [
			(root) => writeFile(join(root, "notes", "README.md"), "notes"),
			(root) => writeFiles(root, { "notes/test/notes.test.ts": "" }),
			(root) => rm(join(root, "notes", "package.json")),
		];
		for (const edit of edits) {
			const { root, plugin } = await notesRoot();
			const changed = await afterChange(plugin, async () => {
				await edit(root);
				return (await discovered(root, "notes")).plugin;
			});
			expect(changed.builds).toBe(2);
		}
	});

	it("a directory a copied file lies in: a file added beside it, one resolution now prefers", async () => {
		const root = await tempRoot();
		await writePlugin(root, "lib", {
			"server.ts": "export default {};",
			"names/index.ts": 'export const n = "index";',
		});
		await writePlugin(root, "mine", {
			"worker.ts": 'import { n } from "../lib/names";\nexport default { setup: () => n };',
		});
		const { plugin } = await discovered(root, "mine");
		const beside = await afterChange(plugin, async () => {
			await writeFile(join(root, "lib", "names", "other.ts"), "");
			return undefined;
		});
		expect(beside.builds).toBe(2);
		const preferred = await afterChange(plugin, async () => {
			await writeFile(join(root, "lib", "names.ts"), 'export const n = "names";');
			return undefined;
		});
		expect(preferred.builds).toBe(2);
		expect(script(preferred.built).source).toContain('"names"');
	});

	it("the plugin's package.json, and its facet file moved", async () => {
		const { root, plugin } = await notesRoot();
		const manifest = await afterChange(plugin, async () => {
			await writeFile(join(root, "notes", "package.json"), JSON.stringify({ type: "module", private: false }));
			return (await discovered(root, "notes")).plugin;
		});
		expect(manifest.builds).toBe(2);
		const moved = await afterChange((await discovered(root, "notes")).plugin, async () => {
			await mkdir(join(root, "notes", "src"));
			for (const file of ["worker.ts", "label.ts", "server.ts"]) {
				await rename(join(root, "notes", file), join(root, "notes", "src", file));
			}
			await writeFile(
				join(root, "notes", "src", "worker.ts"),
				(await readFile(join(root, "notes", "src", "worker.ts"), "utf8")).replace(
					"../contracts/",
					"../../contracts/",
				),
			);
			return (await discovered(root, "notes")).plugin;
		});
		expect(moved.builds).toBe(2);
	});

	it("each build option: the platform, the host packages, the public path, the API's versions and files, a linked repository", async () => {
		const root = await tempRoot();
		await writePlugin(root, "plain", { "worker.ts": "export default { setup: () => 1 };" });
		const { plugin } = await discovered(root, "plain");
		const linked = await tempRoot();
		await writePlugin(linked, "far", { "server.ts": "export default {};" });
		const far: Plugin = { ...(await discovered(linked, "far")).plugin, root: plugin.root };
		const api = { name: "@acme/app", versions: ["v3"] };
		const options: BuildOptions[] = [
			NODE,
			{ ...NODE, platform: "browser" },
			{ ...NODE, hostPackages: ["@earendil-works/chord", "react"] },
			{ ...NODE, publicPath: "/assets/" },
			{ ...NODE, api },
			{ ...NODE, api: { ...api, versions: ["v3", "v2"] } },
			{ ...NODE, api: { ...api, files: { dir: linked, modules: ["worker"] } } },
			{ ...NODE, plugins: [plugin, far] },
		];
		const t = await cacheIn();
		for (const each of options) await t.facet(plugin, "worker", each);
		expect(t.builds()).toBe(options.length);
		for (const each of options) await t.facet(plugin, "worker", each);
		expect(t.builds()).toBe(options.length);
	});

	it("Node's version and esbuild's version", async () => {
		const { plugin } = await notesRoot();
		const t = await cacheIn();
		await t.facet(plugin);
		const node = Object.getOwnPropertyDescriptor(process, "version")!;
		Object.defineProperty(process, "version", { ...node, value: "v0.0.1" });
		try {
			await t.facet(plugin);
		} finally {
			Object.defineProperty(process, "version", node);
		}
		esbuild.version = "0.0.1";
		try {
			await t.facet(plugin);
		} finally {
			esbuild.version = undefined;
		}
		expect(t.builds()).toBe(3);
		await t.facet(plugin);
		expect(t.builds()).toBe(3);
	});
});

describe("copies: a kept facet taken in another root", () => {
	/** A root with a plugin whose web facet copies another plugin's file and has a CSS module and an asset. */
	async function webRoot(): Promise<string> {
		const root = await tempRoot(["contracts"]);
		await writePlugin(root, "web", {
			"web.tsx": [
				'import { Index } from "../contracts/contract.ts";',
				'import styles from "./web.module.css";',
				'import icon from "./icon.svg?url";',
				"export default { setup: () => [Index, styles.card, icon] };",
			].join("\n"),
			"web.module.css": ".card { color: red; }",
			"icon.svg": "<svg></svg>",
		});
		return root;
	}

	it("a copy of the root at the same depth takes it, its paths moved there: what its own build there makes", async () => {
		const t = await cacheIn();
		const first = (await discovered(await webRoot(), "web")).plugin;
		await t.facet(first, "web", BROWSER);
		const copy = (await discovered(await webRoot(), "web")).plugin;
		const moved = script(await t.facet(copy, "web", BROWSER));
		expect(t.builds()).toBe(1);
		expect(moved).toEqual(await buildFacet(copy, "web", BROWSER, context));
		expect(moved.inputs.every(({ file }) => file.startsWith(copy.root))).toBe(true);
		expect(moved.css).toBeDefined();
		expect(moved.assets).toHaveLength(1);
	});

	it("a copy with a byte changed misses", async () => {
		const t = await cacheIn();
		await t.facet((await discovered(await webRoot(), "web")).plugin, "web", BROWSER);
		const root = await webRoot();
		await writeFile(join(root, "web", "web.module.css"), ".card { color: blue; }");
		const copy = (await discovered(root, "web")).plugin;
		expect(await t.facet(copy, "web", BROWSER)).toEqual(await buildFacet(copy, "web", BROWSER, context));
		expect(t.builds()).toBe(2);
	});

	/** An API package publishing `notes`' contract from its own directory, and a plugin of `root` importing it. */
	async function apiRoot(api: string, root: string): Promise<{ plugin: Plugin; options: BuildOptions }> {
		await writeFiles(api, {
			"package.json": JSON.stringify({
				name: "@acme/app",
				type: "module",
				exports: { "./v3": "./api/index.js", "./v3/*": { source: "./plugins/*/contract.ts" } },
			}),
			"plugins/notes/contract.ts": 'export const Notes = "acme.notes";',
		});
		await writePlugin(root, "mine", {
			"worker.ts": 'import { Notes } from "@acme/app/v3/notes";\nexport default { setup: () => Notes };',
		});
		const files = { dir: api, modules: ["worker"], conditions: ["source"] };
		const options = {
			hostPackages: ["@acme/app/v3"],
			platform: "node",
			api: { name: "@acme/app", versions: ["v3"], files },
		} as const;
		return { plugin: (await discovered(root, "mine")).plugin, options };
	}

	it("a copy whose output would name an API file by another path misses; one at the same depth takes it", async () => {
		const api = await tempRoot();
		const t = await cacheIn();
		const first = await apiRoot(api, await tempRoot());
		await t.facet(first.plugin, "worker", first.options);
		const same = await apiRoot(api, await tempRoot());
		await t.facet(same.plugin, "worker", same.options);
		expect(t.builds()).toBe(1);
		const deeper = join(await tempRoot(), "deeper");
		const other = await apiRoot(api, deeper);
		const built = await t.facet(other.plugin, "worker", other.options);
		expect(t.builds()).toBe(2);
		expect(built).toEqual(await buildFacet(other.plugin, "worker", other.options, context));
	});

	it("never moves a facet built in a root that shares a directory with the API's files: an API file there stays where it is", async () => {
		// The API's directory holds the plugins' root, as an app's checkout does: its published contract lies in the root.
		const api = await tempRoot();
		const t = await cacheIn();
		const inside = await apiRoot(api, join(api, "plugins"));
		await t.facet(inside.plugin, "worker", inside.options);
		// A copy of that root elsewhere, at the same depth: moved, the contract's path would be the copy's.
		const copy = join(await tempRoot(), "plugins");
		await cp(join(api, "plugins"), copy, { recursive: true });
		const copied = (await discovered(copy, "mine")).plugin;
		const built = await t.facet(copied, "worker", inside.options);
		expect(t.builds()).toBe(2);
		expect(built).toEqual(await buildFacet(copied, "worker", inside.options, context));
	});
});

describe("builds under way", () => {
	it("builds once for lookups at once", async () => {
		const { plugin } = await notesRoot();
		const t = await cacheIn();
		const all = await Promise.all([t.facet(plugin), t.facet(plugin), t.facet(plugin)]);
		expect(t.builds()).toBe(1);
		expect(all[1]).toEqual(all[0]);
	});

	it("ends a waiting lookup at its own context's abort; the build goes on and is kept", async () => {
		const { plugin } = await notesRoot();
		const cache = new FacetCache({ dir: await tempRoot() });
		const gate = Promise.withResolvers<void>();
		const building = cache.facet(
			plugin,
			"worker",
			NODE,
			async () => {
				await gate.promise;
				return buildFacet(plugin, "worker", NODE, context);
			},
			context,
		);
		const abort = new AbortController();
		const waiting = cache.facet(
			plugin,
			"worker",
			NODE,
			() => buildFacet(plugin, "worker", NODE, context),
			withAbortSignal(abort.signal, context),
		);
		abort.abort(new Error("gone"));
		await expect(waiting).rejects.toThrow("gone");
		gate.resolve();
		const built = await building;
		let later = 0;
		await cache.facet(
			plugin,
			"worker",
			NODE,
			() => {
				later++;
				return buildFacet(plugin, "worker", NODE, context);
			},
			context,
		);
		expect(later).toBe(0);
		expect(built.kind).toBe("script");
	});

	it("never keeps a build a directory it copied from changed during", async () => {
		const { root, plugin } = await notesRoot();
		const cache = new FacetCache({ dir: await tempRoot() });
		let builds = 0;
		const build = async () => {
			if (++builds === 1) await writeFile(join(root, "contracts", "late.ts"), "");
			return buildFacet(plugin, "worker", NODE, context);
		};
		await cache.facet(plugin, "worker", NODE, build, context);
		await cache.facet(plugin, "worker", NODE, build, context);
		expect(builds).toBe(2);
	});

	it("never keeps a build its folder changed during", async () => {
		const { root, plugin } = await notesRoot();
		const cache = new FacetCache({ dir: await tempRoot() });
		let builds = 0;
		const build = async () => {
			if (++builds === 1) await writeFile(join(root, "notes", "late.ts"), "");
			return buildFacet(plugin, "worker", NODE, context);
		};
		await cache.facet(plugin, "worker", NODE, build, context);
		await cache.facet(plugin, "worker", NODE, build, context);
		expect(builds).toBe(2);
	});

	it("takes no file being written in a key's folder for a kept facet", async () => {
		const { plugin } = await notesRoot();
		const t = await cacheIn();
		await t.facet(plugin);
		const [key] = await readdir(t.dir);
		await writeFile(join(t.dir, key!, "0.json.1.tmp"), "{");
		const other = await cacheIn(t.dir);
		await other.facet(plugin);
		expect(other.builds()).toBe(0);
	});
});

describe("retention", () => {
	it("a dropped cache is collected with what it kept", async () => {
		const { plugin } = await notesRoot();
		let t: Awaited<ReturnType<typeof cacheIn>> | undefined = await cacheIn();
		await t.facet(plugin);
		const cache = new WeakRef(t.cache);
		t = undefined;
		await expectCollected(cache);
	});
});
