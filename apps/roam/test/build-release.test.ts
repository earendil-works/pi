// The release build's guards (`scripts/build-release.ts`), each seen to refuse, and its bundle options keeping what an
// entry imports lazily out of the entry; and the page's base bundle built from what the package ships (the files `npm
// pack` lists, with a fresh `dist/`), as an install builds it, and a plugin's import checked against the API an
// install's hosts load. The whole build into `dist/`, installed, is tested by `test/release/`.

import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { cp, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, relative, sep } from "node:path";
import { describe, it } from "node:test";
import { promisify } from "node:util";
import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import { buildFacet, discoverPlugins, HostExports } from "@earendil-works/chord/plugins";
import { buildBase, WEB_PREFIX } from "@earendil-works/chord/surfaces";
import { build } from "esbuild";
import {
	buildRelease,
	bundleOptions,
	checkCompiledImports,
	checkExternals,
	checkLean,
	checkPlacement,
	checkSharedPins,
	checkVersions,
	ROAM,
} from "../scripts/build-release.ts";
import { API, KINDS } from "../src/app.ts";
import { filesOf, hostsOf, PLUGIN_API_FILES } from "../src/install.ts";

describe("the build's guards", () => {
	/** An input importing `paths`, all left external. */
	const importing = (...paths: string[]) => ({
		inputs: {
			"src/bin.ts": {
				bytes: 1,
				imports: paths.map((path) => ({ path, kind: "import-statement" as const, external: true })),
			},
		},
	});

	it("refuse an import left to node_modules that the package does not ship, naming it", () => {
		checkExternals(importing("node:fs", "fs", "esbuild", "bufferutil", "utf-8-validate", "kerberos"));
		assert.throws(
			() => checkExternals(importing("node:fs", "left-pad", "ws", "left-pad")),
			/the bundle left unexpected external imports: left-pad, ws$/,
		);
	});

	it("refuse `src/install.ts` anywhere but in `main.js` alone: it finds Pi Roam's files from its own place", () => {
		const output = (...inputs: string[]) => ({
			bytes: 1,
			imports: [],
			exports: [],
			inputs: Object.fromEntries(inputs.map((input) => [input, { bytesInOutput: 1 }])),
		});
		checkPlacement(
			{ outputs: { "dist/main.js": output("src/bin.ts", "src/install.ts") } },
			"src/install.ts",
			"main.js",
		);
		const inChunk = {
			"dist/main.js": output("src/bin.ts"),
			"dist/chunks/chunk-A.js": output("src/install.ts"),
		};
		assert.throws(
			() => checkPlacement({ outputs: inChunk }, "src/install.ts", "main.js"),
			/src\/install\.ts must be bundled into main\.js, found in dist\/chunks\/chunk-A\.js$/,
		);
		const inBoth = { "dist/main.js": output("src/install.ts"), "dist/worker.js": output("src/install.ts") };
		assert.throws(
			() => checkPlacement({ outputs: inBoth }, "src/install.ts", "main.js"),
			/found in dist\/main\.js, /,
		);
		assert.throws(() => checkPlacement({ outputs: {} }, "src/install.ts", "main.js"), /found in no output$/);
		// Not a file that merely ends the same.
		const similar = { "dist/not-main.js": output("src/install.ts") };
		assert.throws(() => checkPlacement({ outputs: similar }, "src/install.ts", "main.js"), /found in dist\/not-main/);
	});

	// The owner, 2026-11-16 (the worker-only entry with splitting kept): one build per process, and inside it what an
	// entry imports lazily stays a chunk of its own, not loaded at the process's start.
	it("keep what an entry imports lazily in a chunk of its own, out of the entry", async () => {
		const dir = await mkdtemp(join(tmpdir(), "pi-roam-split-"));
		try {
			await writeFile(join(dir, "eager.ts"), 'export const eager = "the eager module";\n');
			await writeFile(join(dir, "lazy.ts"), 'export const lazy = "the lazy module";\n');
			const entry = ['import { eager } from "./eager.ts";', 'console.log(eager, (await import("./lazy.ts")).lazy);'];
			await writeFile(join(dir, "entry.ts"), entry.join("\n"));
			const dist = join(dir, "dist");
			await build({ ...bundleOptions(dist), entryPoints: { entry: join(dir, "entry.ts") } });
			const main = await readFile(join(dist, "entry.js"), "utf8");
			const chunks = await readdir(join(dist, "chunks"));
			assert.equal(chunks.length, 1);
			const chunk = await readFile(join(dist, "chunks", chunks[0]!), "utf8");
			assert.deepEqual(
				[main.includes("the eager module"), main.includes("the lazy module"), chunk.includes("the lazy module")],
				[true, false, true],
			);
		} finally {
			await rm(dir, { recursive: true, force: true });
		}
	});

	it("refuse a worker's or the supervisor's bundle that imports or holds the server's code, naming it", () => {
		const bundle = (imports: string[], inputs: string[]) => ({
			outputs: {
				"dist/worker.js": {
					bytes: 1,
					exports: [],
					imports: imports.map((path) => ({ path, kind: "import-statement" as const, external: true })),
					inputs: Object.fromEntries(inputs.map((input) => [input, { bytesInOutput: 1 }])),
				},
			},
		});
		const chord = "../../packages/chord/src";
		checkLean(
			bundle(["node:fs", "node:net"], [`${chord}/host/host.ts`, `${chord}/node/http/router.ts`]),
			"worker.js",
		);
		for (const [imports, inputs, named] of [
			[["esbuild"], [], "esbuild"],
			[["node:http"], [], "node:http"],
			[["https"], [], "https"],
			[[], ["../../node_modules/ws/lib/websocket.js"], "ws/lib/websocket.js"],
			[[], [`${chord}/node/http/http.ts`], "http/http.ts"],
			[[], [`${chord}/node/workers/workers.ts`], "workers/workers.ts"],
			[[], [`${chord}/node/workers/base.ts`], "workers/base.ts"],
			[[], [`${chord}/node/plugins/build.ts`], "plugins/build.ts"],
		] as const) {
			assert.throws(
				() => checkLean(bundle([...imports], [...inputs]), "worker.js"),
				new RegExp(`worker\\.js holds the server's .*${named.replace(/[.]/g, "\\.")}`),
			);
		}
		assert.throws(() => checkLean(bundle([], []), "supervisor.js"), /no output supervisor\.js/);
		// A chunk the worker loads lazily may hold Node's HTTP and `ws` (a provider SDK's, loaded on its first request);
		// imported statically it counts as much as its entry; the server's own code counts in any chunk.
		const withChunk = (kind: "import-statement" | "dynamic-import", inputs: string[]) => ({
			outputs: {
				"dist/worker.js": {
					bytes: 1,
					exports: [],
					imports: [{ path: "dist/chunks/sdk-X.js", kind }],
					inputs: {},
				},
				"dist/chunks/sdk-X.js": {
					bytes: 1,
					exports: [],
					imports: [{ path: "node:https", kind: "import-statement" as const, external: true }],
					inputs: Object.fromEntries(inputs.map((input) => [input, { bytesInOutput: 1 }])),
				},
			},
		});
		checkLean(withChunk("dynamic-import", ["../../node_modules/ws/lib/websocket.js"]), "worker.js");
		assert.throws(
			() => checkLean(withChunk("import-statement", ["../../node_modules/ws/lib/websocket.js"]), "worker.js"),
			/worker\.js holds the server's .*ws\/lib\/websocket\.js, node:https/,
		);
		assert.throws(
			() => checkLean(withChunk("dynamic-import", [`${chord}/node/http/http.ts`]), "worker.js"),
			/worker\.js holds the server's .*http\/http\.ts/,
		);
	});

	it("refuse a dependency pinned to another version than the workspace's, which the bundle inlines", () => {
		const manifest = { version: "0.0.1", dependencies: { "@earendil-works/chord": "1.5.2", esbuild: "0.28.2" } };
		checkVersions(manifest, { "@earendil-works/chord": "1.5.2" });
		assert.throws(
			() => checkVersions(manifest, { "@earendil-works/chord": "1.5.3" }),
			/@earendil-works\/chord is pinned to 1\.5\.2, the workspace has 1\.5\.3$/,
		);
	});

	it("refuse a dependency Pi Roam pins to another version than a workspace package it depends on", () => {
		const manifest = {
			version: "0.0.1",
			dependencies: { "@earendil-works/pi-codemode": "1.7.0", "quickjs-wasi": "3.6.2" },
		};
		const codemode = { name: "@earendil-works/pi-codemode", dependencies: { "quickjs-wasi": "3.6.2" } };
		checkSharedPins(manifest, [codemode]);
		assert.throws(
			() => checkSharedPins(manifest, [{ ...codemode, dependencies: { "quickjs-wasi": "3.6.3" } }]),
			/quickjs-wasi is pinned to 3\.6\.2, @earendil-works\/pi-codemode depends on 3\.6\.3$/,
		);
	});

	it("check only workspace packages: a registry dependency is installed as pinned, whatever the root holds", () => {
		const manifest = { version: "0.0.1", dependencies: { "@earendil-works/chord": "1.5.2", react: "19.3.0" } };
		checkVersions(manifest, { "@earendil-works/chord": "1.5.2" });
	});
});

describe("the API's compile", () => {
	it("refuses a compiled module whose relative import names no file in dist, naming it; the bundles aside", async () => {
		const dist = await mkdtemp(join(tmpdir(), "pi-roam-compiled-"));
		try {
			await mkdir(join(dist, "src"));
			await writeFile(
				join(dist, "src", "a.js"),
				'export { b } from "./b.js";\nimport "./c.js";\nconst d = () => import("../d.js");\n',
			);
			await writeFile(join(dist, "src", "b.js"), "export const b = 1;\n");
			// A bundle at dist's top and its chunks are esbuild's, checked by its own metafile.
			await writeFile(join(dist, "main.js"), 'import "./chunks/gone.js";\n');
			await assert.rejects(checkCompiledImports(dist), (error: Error) => {
				assert.match(error.message, /src\/a\.js imports \.\/c\.js/);
				assert.match(error.message, /src\/a\.js imports \.\.\/d\.js/);
				assert.doesNotMatch(error.message, /b\.js|gone/);
				return true;
			});
			await writeFile(join(dist, "src", "c.js"), "");
			await writeFile(join(dist, "d.js"), "");
			await checkCompiledImports(dist);
		} finally {
			await rm(dist, { recursive: true, force: true });
		}
	});

	it("resolves Pi Roam's own API by its package name to the sources package.json exports (tsconfig.build.json's paths)", async () => {
		const manifest = JSON.parse(await readFile(join(ROAM, "package.json"), "utf8")) as {
			exports: Record<string, string | { readonly source: string }>;
		};
		// tsconfig.build.json is JSON with whole-line comments.
		const text = await readFile(join(ROAM, "tsconfig.build.json"), "utf8");
		const config = JSON.parse(
			text
				.split("\n")
				.filter((line) => !line.trim().startsWith("//"))
				.join("\n"),
		) as { compilerOptions: { paths: Record<string, string[]> } };
		// The shipped config bases are files, no module: no build path, each pinned to its file.
		const { "./tsconfig.plugin.json": tsconfig, "./biome.plugin.json": biome, ...code } = manifest.exports;
		assert.deepEqual([tsconfig, biome], ["./config/tsconfig.plugin.json", "./config/biome.plugin.json"]);
		const exported = Object.entries(code).map(([path, target]) => {
			assert.ok(typeof target === "object", path);
			return [`@earendil-works/pi-roam${path.slice(1)}`, [target.source]];
		});
		assert.deepEqual(config.compilerOptions.paths, Object.fromEntries(exported));
	});
});

/**
 * The package as `npm pack` lists it, with a fresh `dist/`, in a new folder inside the checkout (so its dependencies
 * resolve from the repository's node_modules, as from an install's; the package's own name resolves to itself, its
 * `package.json`'s exports): the package's folder.
 */
async function packed(dir: string): Promise<string> {
	const pkg = join(dir, "package");
	await buildRelease(join(pkg, "dist"));
	const listed = await promisify(execFile)("npm", ["pack", "--dry-run", "--json", "--ignore-scripts"], {
		cwd: ROAM,
		timeout: 120_000,
	});
	const [{ files }] = JSON.parse(listed.stdout) as [{ files: readonly { readonly path: string }[] }];
	for (const { path } of files) {
		if (path.split("/")[0] !== "dist") await cp(join(ROAM, path), join(pkg, path));
	}
	return pkg;
}

describe("the packed release's page", () => {
	// An install has no TypeScript source of the base's but the API's and the page's folder: the page's entry is the
	// compiled one, which imports the compiled API modules, so the page holds one history owner and one sheets'
	// coordinator, and nothing of `src/things`.
	it("builds from the package's files alone, with one copy of the route's and the sheets' modules", async () => {
		const dir = await mkdtemp(join(ROAM, ".packed-page-"));
		try {
			const pkg = await packed(dir);
			const base = await buildBase(
				join(pkg, "dist", "src", "web", "page.js"),
				"browser",
				WEB_PREFIX,
				{ conditions: [] },
				BACKGROUND_CONTEXT,
			);
			const inputs = [...base.inputs.keys()].map((file) => relative(pkg, file).split(sep).join("/"));
			for (const module of ["route", "sheet"]) {
				const copies = inputs.filter(
					(file) => file.endsWith(`/api/v1/web/${module}.js`) || file.endsWith(`/api/v1/web/${module}.ts`),
				);
				assert.deepEqual(copies, [`dist/src/api/v1/web/${module}.js`], module);
			}
			assert.deepEqual(
				inputs.filter((file) => file.startsWith("src/")),
				[],
				"no TypeScript source of the base's in the page",
			);
		} finally {
			await rm(dir, { recursive: true, force: true });
		}
	});
});

describe("the packed release's plugin builds", () => {
	// An install's hosts load the compiled API (`dist/`, no `source` condition): a plugin's import is checked against
	// it, so a name `/v1/web` lacks fails the build there as in a checkout.
	it("refuse an import of a name the installed API's module lacks, naming the file and the name", async () => {
		// Use the page test's prefix: `copyApp` skips these transient folders when copying the checkout in parallel.
		const dir = await mkdtemp(join(ROAM, ".packed-page-"));
		try {
			const pkg = await packed(dir);
			const files = filesOf(join(pkg, "dist", "src", "install.js"));
			const root = join(dir, "plugins");
			await mkdir(root);
			await writeFile(
				join(root, "fonts.web.tsx"),
				'import { defineFacet } from "@earendil-works/pi-roam/v1/web";\nexport default defineFacet(() => {});\n',
			);
			const { plugins } = await discoverPlugins([root], { kinds: ["web"] }, BACKGROUND_CONTEXT);
			const built = await buildFacet(
				plugins[0]!,
				"web",
				{
					...KINDS.web,
					api: { ...API, files: { ...PLUGIN_API_FILES, dir: files.root } },
					hostExports: new HostExports(hostsOf(files)),
				},
				BACKGROUND_CONTEXT,
			);
			assert.deepEqual(built.kind === "failed" ? built.errors : [], [
				'fonts.web.tsx:1:10: No matching export in "@earendil-works/pi-roam/v1/web" for import "defineFacet"',
			]);
			assert.deepEqual(hostsOf(files).conditions, [], "an install's hosts run without `source`");
		} finally {
			await rm(dir, { recursive: true, force: true });
		}
	});
});
