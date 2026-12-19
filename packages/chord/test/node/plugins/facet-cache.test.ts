// Tests of the facet build cache for test harnesses (`src/node/plugins/facet-cache.ts`; decision "A facet build cache
// for test harnesses"):
// - what it keeps: a second lookup takes the kept facet, also through another cache on its directory (another
//   process), each call its own object; a failed build, one through a link and one that bundled a package never kept;
// - what it bypasses: a plugin whose root, folder, linked repository or API files lie outside the unchanging
//   directories (a test's copy, a root a test made) is built every time, nothing written;
// - what misses: a file it read changed (its own, a copied one), a file it read now a link or reached through one (same
//   bytes), the plugin's record (its package.json), each build option (platform, host packages, public path, the API's
//   versions and files, a repository linked into the root), Node's and esbuild's versions;
// - failures: a plugin folder gone answers its failed build, a kept file without JSON is a miss, the run's directory
//   gone keeps nothing, throws nothing and is not made again (a stopped run's jobs write nothing); a run's directory
//   not writable, a kept file or an input not readable answer the build;
// - builds under way: one build for concurrent lookups, a waiting lookup ended by its own context;
// - retention: a dropped cache is collected.

import { existsSync } from "node:fs";
import type * as FsPromises from "node:fs/promises";
import { readdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type * as Esbuild from "esbuild";
import { describe, expect, it, vi } from "vitest";
import { BACKGROUND_CONTEXT as context, withAbortSignal } from "../../../src/context/index.ts";
import {
	type BuildOptions,
	buildFacet,
	discoverPlugins,
	FacetCache,
	type Plugin,
} from "../../../src/node/plugins/index.ts";
import { expectCollected } from "../../support.ts";
import { KINDS, tempRoot, writePackage, writePlugin } from "./support.ts";

/**
 * The esbuild version the cache reads (the real one unless a case sets another), the facet builds esbuild made (each
 * facet's first build, its imports checked after it, with the import rules' plugin; its second, checked during, when
 * those checks could not vouch for it, CSS modules' own builds and the reads of the host packages' names aside), and a
 * gate a case may hold them at.
 */
const esbuild = vi.hoisted(() => ({
	version: undefined as string | undefined,
	builds: 0,
	gate: undefined as Promise<void> | undefined,
}));

/** The file system calls a case refuses for want of permission (EACCES), and whether one was. */
const denied = vi.hoisted(() => ({
	refuse: undefined as ((call: string, path: string) => boolean) | undefined,
	hit: false,
}));

vi.mock("node:fs/promises", async (importOriginal) => {
	const original = await importOriginal<typeof FsPromises>();
	const check = (call: string, path: unknown): void => {
		if (denied.refuse?.(call, String(path)) !== true) return;
		denied.hit = true;
		throw Object.assign(new Error(`test: ${call} ${String(path)} refused`), { code: "EACCES" });
	};
	return {
		...original,
		readFile: (async (path: string, ...rest: []) => {
			check("readFile", path);
			return original.readFile(path, ...rest);
		}) as typeof original.readFile,
		mkdir: (async (path: string, ...rest: []) => {
			check("mkdir", path);
			return original.mkdir(path, ...rest);
		}) as typeof original.mkdir,
	};
});

vi.mock("esbuild", async (importOriginal) => {
	const original = await importOriginal<typeof Esbuild>();
	return {
		...original,
		get version() {
			return esbuild.version ?? original.version;
		},
		build: async (options: Esbuild.BuildOptions) => {
			if (
				options.metafile === true &&
				options.plugins?.some(({ name }) => name === "chord-plugin-imports") === true
			) {
				esbuild.builds++;
				await esbuild.gate;
			}
			return original.build(options);
		},
	};
});

const NODE: BuildOptions = { hostPackages: ["@earendil-works/chord"], platform: "node" };

/** The plugin named `name` as discovery finds it in `root` now. */
async function discovered(root: string, name: string): Promise<Plugin> {
	const { plugins } = await discoverPlugins([root], { kinds: KINDS }, context);
	return plugins.find((each) => each.name === name)!;
}

/** A root with the `contracts` and `notes` fixtures (`notes`' worker copies `contracts/contract.ts`), a cache over it. */
async function notes(): Promise<{ root: string; dir: string; plugin: Plugin; cache: FacetCache }> {
	const root = await tempRoot(["contracts", "notes"]);
	const dir = await tempRoot();
	return { root, dir, plugin: await discovered(root, "notes"), cache: new FacetCache({ dir, under: [root] }) };
}

/** The facet builds esbuild made while `act` ran. */
async function buildsOf(act: () => Promise<unknown>): Promise<number> {
	const before = esbuild.builds;
	await act();
	return esbuild.builds - before;
}

describe("what it keeps", () => {
	it("takes the kept facet at a second lookup, also through another cache on its directory: each call its own object", async () => {
		const { root, dir, plugin, cache } = await notes();
		const first = await cache.facet(plugin, "worker", NODE, context);
		expect(first.kind).toBe("script");
		let second: unknown;
		let third: unknown;
		const builds = await buildsOf(async () => {
			second = await cache.facet(plugin, "worker", NODE, context);
			third = await new FacetCache({ dir, under: [root] }).facet(plugin, "worker", NODE, context);
		});
		expect(builds).toBe(0);
		expect(second).toEqual(first);
		expect(third).toEqual(first);
		expect(second).not.toBe(first);
		expect(third).not.toBe(second);
	});

	it("never keeps a failed build, one through a link, or one that bundled a package", async () => {
		const root = await tempRoot();
		await writePlugin(root, "broken", { "worker.ts": "export default {" });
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
		const dir = await tempRoot();
		const cache = new FacetCache({ dir, under: [root] });
		for (const name of ["broken", "linked", "deps"]) {
			const plugin = await discovered(root, name);
			expect(await buildsOf(() => cache.facet(plugin, "worker", NODE, context))).toBe(1);
			expect(await buildsOf(() => cache.facet(plugin, "worker", NODE, context))).toBe(1);
		}
		expect(await readdir(dir)).toEqual([]);
	});
});

describe("what it bypasses: a plugin outside the unchanging directories", () => {
	it("builds a test's copy every time and writes nothing; so a root's own plugin linked from elsewhere, or API files elsewhere", async () => {
		const { root, dir, plugin, cache } = await notes();
		await cache.facet(plugin, "worker", NODE, context);
		const copy = await tempRoot(["contracts", "notes"]);
		const copied = await discovered(copy, "notes");
		expect(await buildsOf(() => cache.facet(copied, "worker", NODE, context))).toBe(1);
		expect(await buildsOf(() => cache.facet(copied, "worker", NODE, context))).toBe(1);
		const api = await tempRoot();
		const withApi = { ...NODE, api: { name: "@acme/app", versions: ["v3"], files: { dir: api, modules: [] } } };
		expect(await buildsOf(() => cache.facet(plugin, "worker", withApi, context))).toBe(1);
		expect(await buildsOf(() => cache.facet(plugin, "worker", withApi, context))).toBe(1);
		// Only the one plugin of `root` with NODE was kept.
		expect(await readdir(dir)).toHaveLength(1);
		expect(root).not.toBe(copy);
	});
});

describe("what misses: each input a build depends on, changed", () => {
	it("a file it read: its own, a copied one; the fresh build is what it answers", async () => {
		for (const file of ["notes/label.ts", "contracts/contract.ts"]) {
			const { root, plugin, cache } = await notes();
			await cache.facet(plugin, "worker", NODE, context);
			await writeFile(join(root, file), `${await readFile(join(root, file), "utf8")}\nexport const changed = 1;`);
			let built: unknown;
			const builds = await buildsOf(async () => {
				built = await cache.facet(plugin, "worker", NODE, context);
			});
			expect(builds, file).toBe(1);
			expect(built).toEqual(await buildFacet(plugin, "worker", NODE, context));
		}
	});

	it("a file it read now a link, or reached through a linked directory, with the same bytes", async () => {
		const root = await tempRoot();
		const dir = await writePlugin(root, "p", {
			"worker.ts": 'import { v } from "./a.ts";\nexport default { setup: () => v };',
			"a.ts": 'export { v } from "./v.ts";',
			"v.ts": 'export const v = "one";',
			"sub/a.ts": 'export { v } from "./v.ts";',
			"sub/v.ts": 'export const v = "two";',
		});
		const cache = new FacetCache({ dir: await tempRoot(), under: [root] });
		const plugin = await discovered(root, "p");
		await cache.facet(plugin, "worker", NODE, context);
		await rm(join(dir, "a.ts"));
		await symlink("sub/a.ts", join(dir, "a.ts"));
		let built: unknown;
		const builds = await buildsOf(async () => {
			built = await cache.facet(plugin, "worker", NODE, context);
		});
		expect(builds).toBe(1);
		expect(built).toEqual(await buildFacet(plugin, "worker", NODE, context));
		// A directory on the way made a link: the same bytes through it.
		const other = await tempRoot();
		const lib = await writePlugin(other, "q", {
			"worker.ts": 'import { v } from "./lib/v.ts";\nexport default { setup: () => v };',
			"lib/v.ts": 'export const v = "one";',
			"elsewhere/v.ts": 'export const v = "one";',
		});
		const second = new FacetCache({ dir: await tempRoot(), under: [other] });
		const q = await discovered(other, "q");
		await second.facet(q, "worker", NODE, context);
		await rm(join(lib, "lib"), { recursive: true });
		await symlink(join(lib, "elsewhere"), join(lib, "lib"), "dir");
		expect(await buildsOf(() => second.facet(q, "worker", NODE, context))).toBe(1);
	});

	it("the plugin's record: its package.json, found again by discovery", async () => {
		const { root, plugin, cache } = await notes();
		await cache.facet(plugin, "worker", NODE, context);
		await writeFile(join(root, "notes", "package.json"), JSON.stringify({ type: "module", private: false }));
		const now = await discovered(root, "notes");
		expect(await buildsOf(() => cache.facet(now, "worker", NODE, context))).toBe(1);
	});

	it("each build option: the platform, the host packages, the public path, the API's versions and files, a linked repository", async () => {
		const root = await tempRoot();
		await writePlugin(root, "plain", { "worker.ts": "export default { setup: () => 1 };" });
		const plugin = await discovered(root, "plain");
		const linked = await tempRoot();
		await writePlugin(linked, "far", { "server.ts": "export default {};" });
		const far: Plugin = { ...(await discovered(linked, "far")), root: plugin.root };
		const api = { name: "@acme/app", versions: ["v3"] };
		const options: BuildOptions[] = [
			NODE,
			{ ...NODE, platform: "browser" },
			{ ...NODE, hostPackages: ["@earendil-works/chord", "react"] },
			{ ...NODE, publicPath: "/assets/" },
			{ ...NODE, api },
			{ ...NODE, api: { ...api, versions: ["v3", "v2"] } },
			{ ...NODE, api: { ...api, files: { dir: root, modules: ["worker"] } } },
			{ ...NODE, plugins: [plugin, far] },
		];
		const cache = new FacetCache({ dir: await tempRoot(), under: [root, linked] });
		const first = await buildsOf(async () => {
			for (const each of options) await cache.facet(plugin, "worker", each, context);
		});
		expect(first).toBe(options.length);
		const again = await buildsOf(async () => {
			for (const each of options) await cache.facet(plugin, "worker", each, context);
		});
		expect(again).toBe(0);
	});

	it("Node's version and esbuild's version", async () => {
		const { plugin, cache } = await notes();
		await cache.facet(plugin, "worker", NODE, context);
		const node = Object.getOwnPropertyDescriptor(process, "version")!;
		Object.defineProperty(process, "version", { ...node, value: "v0.0.1" });
		try {
			expect(await buildsOf(() => cache.facet(plugin, "worker", NODE, context))).toBe(1);
		} finally {
			Object.defineProperty(process, "version", node);
		}
		esbuild.version = "0.0.1";
		try {
			expect(await buildsOf(() => cache.facet(plugin, "worker", NODE, context))).toBe(1);
		} finally {
			esbuild.version = undefined;
		}
		expect(await buildsOf(() => cache.facet(plugin, "worker", NODE, context))).toBe(0);
	});
});

describe("failures", () => {
	it("answers a plugin folder gone since its discovery with its failed build, never a throw", async () => {
		const { root, plugin, cache } = await notes();
		await cache.facet(plugin, "worker", NODE, context);
		await rm(join(root, "notes"), { recursive: true });
		const built = await cache.facet(plugin, "worker", NODE, context);
		expect(built).toEqual(await buildFacet(plugin, "worker", NODE, context));
		expect(built.kind).toBe("failed");
	});

	it("takes a kept file without JSON for a miss, and keeps nothing once the run's directory is gone", async () => {
		const { plugin, cache, dir } = await notes();
		await cache.facet(plugin, "worker", NODE, context);
		const [key] = await readdir(dir);
		const [name] = await readdir(join(dir, key!));
		await writeFile(join(dir, key!, name!), "{");
		const other = new FacetCache({ dir, under: [plugin.root] });
		expect(await buildsOf(() => other.facet(plugin, "worker", NODE, context))).toBe(1);
		// A file being written by another process (named to sort first) is no kept facet either.
		await writeFile(join(dir, key!, "0.json.1.tmp"), "{");
		expect(await buildsOf(() => other.facet(plugin, "worker", NODE, context))).toBe(0);
		await rm(dir, { recursive: true });
		const gone = new FacetCache({ dir, under: [plugin.root] });
		expect((await gone.facet(plugin, "worker", NODE, context)).kind).toBe("script");
		expect((await gone.facet(plugin, "worker", NODE, context)).kind).toBe("script");
		// Never made again: a job a stopped run's runner left behind writes nothing.
		expect(existsSync(dir)).toBe(false);
	});
});

describe("failures of the cache's own files", () => {
	/** Runs `act` with every call `refuse` names failing for want of permission (EACCES), then lets them pass again. */
	async function refusing(refuse: (call: string, path: string) => boolean, act: () => Promise<void>): Promise<void> {
		denied.refuse = refuse;
		try {
			await act();
		} finally {
			denied.refuse = undefined;
		}
		expect(denied.hit, "a call was refused").toBe(true);
		denied.hit = false;
	}

	it("answers the build when the run's directory can't be written, a kept file can't be read, or an input can't", async () => {
		const { root, plugin, cache, dir } = await notes();
		const fresh = await buildFacet(plugin, "worker", NODE, context);
		await refusing(
			(call, path) => call === "mkdir" && path.startsWith(dir),
			async () => {
				expect(await new FacetCache({ dir, under: [root] }).facet(plugin, "worker", NODE, context)).toEqual(fresh);
			},
		);
		expect(await readdir(dir)).toEqual([]);
		await cache.facet(plugin, "worker", NODE, context);
		const [key] = await readdir(dir);
		const [name] = await readdir(join(dir, key!));
		await refusing(
			(call, path) => call === "readFile" && path === join(dir, key!, name!),
			async () => {
				const other = new FacetCache({ dir, under: [root] });
				let built: unknown;
				const builds = await buildsOf(async () => {
					built = await other.facet(plugin, "worker", NODE, context);
				});
				expect(builds).toBe(1);
				expect(built).toEqual(fresh);
			},
		);
		const label = join(root, "notes", "label.ts");
		await refusing(
			(call, path) => call === "readFile" && path === label,
			async () => {
				const failed = await buildFacet(plugin, "worker", NODE, context);
				expect(failed.kind).toBe("failed");
				expect(await cache.facet(plugin, "worker", NODE, context)).toEqual(failed);
			},
		);
	});
});

describe("builds under way", () => {
	it("builds once for lookups at once", async () => {
		const { plugin, cache } = await notes();
		let all: unknown[] = [];
		const builds = await buildsOf(async () => {
			all = await Promise.all([1, 2, 3].map(() => cache.facet(plugin, "worker", NODE, context)));
		});
		expect(builds).toBe(1);
		expect(all[1]).toEqual(all[0]);
	});

	it("ends a waiting lookup at its own context's abort; the build goes on and is kept", async () => {
		const { plugin, cache } = await notes();
		const gate = Promise.withResolvers<void>();
		esbuild.gate = gate.promise;
		try {
			const building = cache.facet(plugin, "worker", NODE, context);
			const abort = new AbortController();
			const waiting = cache.facet(plugin, "worker", NODE, withAbortSignal(abort.signal, context));
			abort.abort(new Error("gone"));
			await expect(waiting).rejects.toThrow("gone");
			gate.resolve();
			expect((await building).kind).toBe("script");
		} finally {
			esbuild.gate = undefined;
		}
		expect(await buildsOf(() => cache.facet(plugin, "worker", NODE, context))).toBe(0);
	});
});

describe("retention", () => {
	it("a dropped cache is collected with what it kept", async () => {
		const { plugin, dir, root } = await notes();
		let cache: FacetCache | undefined = new FacetCache({ dir, under: [root] });
		await cache.facet(plugin, "worker", NODE, context);
		const ref = new WeakRef(cache);
		cache = undefined;
		await expectCollected(ref);
	});
});
