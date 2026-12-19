// Tests of the host packages' names (`host-exports.ts`): an ES module's names read as the app's hosts load it (its
// default, names through an `export *`, past a stylesheet and a `?url` asset it imports), resolved as the page's base
// build resolves (the browser's `module` condition, the app's conditions, no tsconfig); none for CommonJS, for an
// `export *` of CommonJS, and for a package that doesn't resolve; each package read once per platform, also by plugins
// components sharing one owner; a Node host package the process loaded read from its namespace, bundling nothing; the
// reads going with their owner.

import { realpath } from "node:fs/promises";
import { describe, expect, it, vi } from "vitest";
import { BACKGROUND_CONTEXT as context } from "../../../src/context/index.ts";
import type * as Esbuild from "../../../src/node/esbuild.ts";
import { createPlugins, HostExports } from "../../../src/node/plugins/index.ts";
import { expectCollected } from "../../support.ts";
import * as esmHost from "../fixtures/esm-host.ts";
import { tempRoot, writeFiles, writePackage, writePlugin } from "./support.ts";

/**
 * The reads esbuild made: the builds with a metafile and an entry and without the import rules' plugin (a facet
 * build's).
 */
const reads = vi.hoisted(() => ({ count: 0 }));

vi.mock("../../../src/node/esbuild.ts", async (importOriginal) => {
	const original = await importOriginal<typeof Esbuild>();
	return {
		...original,
		esbuildBuild: (options: Parameters<typeof original.esbuildBuild>[0]) => {
			const facet = options.plugins?.some(({ name }) => name === "chord-plugin-imports") === true;
			if (options.metafile === true && options.entryPoints !== undefined && !facet) reads.count++;
			return original.esbuildBuild(options);
		},
	};
});

/**
 * A directory with an app's packages in its `node_modules`: `esm` (an ES module with a default, a stylesheet, a `?url`
 * asset and an `export *`), `cjs` (CommonJS), `mixed` (an ES module re-exporting all of `cjs`) and `picked` (another
 * module under each of `module`, `source` and the default), and a tsconfig whose `paths` would send `esm` elsewhere.
 */
async function app(): Promise<string> {
	const dir = await realpath(await tempRoot());
	await writePackage(
		dir,
		"esm",
		{
			"index.js": [
				'import "./look.css";',
				'import icon from "./icon.svg?url";',
				'export * from "./more.js";',
				"export const one = 1;",
				"export default icon;",
			].join("\n"),
			"more.js": "export const two = 2;",
			"look.css": ".a { color: red; }",
			"icon.svg": "<svg/>",
		},
		{ type: "module" },
	);
	await writePackage(dir, "cjs", { "index.js": "exports.three = 3;" });
	await writePackage(dir, "mixed", { "index.js": 'export * from "cjs";\nexport const four = 4;' }, { type: "module" });
	await writePackage(
		dir,
		"picked",
		{
			"default.js": "export const byDefault = 1;",
			"module.js": "export const byModule = 1;",
			"source.js": "export const bySource = 1;",
		},
		{
			type: "module",
			exports: { source: "./source.js", module: "./module.js", default: "./default.js" },
		},
	);
	await writeFiles(dir, {
		"tsconfig.json": JSON.stringify({ compilerOptions: { paths: { esm: ["./elsewhere.js"] } } }),
		"elsewhere.js": "export const wrong = 1;",
	});
	return dir;
}

/** The names `specifier` exports on `platform` as read over `dir` with `conditions`, sorted. */
async function namesOf(
	dir: string,
	specifier: string,
	platform: "node" | "browser" = "browser",
	conditions: readonly string[] = [],
): Promise<string[] | undefined> {
	const names = await new HostExports({ dir, conditions }).names(specifier, platform);
	return names === undefined ? undefined : [...names].sort();
}

describe("a host package's names", () => {
	it("are an ES module's: its default and what an export * reaches, past a stylesheet and an asset", async () => {
		expect(await namesOf(await app(), "esm")).toEqual(["default", "one", "two"]);
	});

	it("are none for CommonJS, for an export * of CommonJS, and for a package that doesn't resolve", async () => {
		const dir = await app();
		expect(await namesOf(dir, "cjs")).toBeUndefined();
		expect(await namesOf(dir, "mixed")).toBeUndefined();
		expect(await namesOf(dir, "absent")).toBeUndefined();
	});

	it("are read as the page's base build resolves: a browser's `module`, the app's conditions, no tsconfig", async () => {
		const dir = await app();
		expect(await namesOf(dir, "picked", "browser")).toEqual(["byModule"]);
		expect(await namesOf(dir, "picked", "node")).toEqual(["byDefault"]);
		expect(await namesOf(dir, "picked", "browser", ["source"])).toEqual(["bySource"]);
		// The tsconfig's `paths` beside the app would answer `wrong`.
		expect(await namesOf(dir, "esm", "node")).toEqual(["default", "one", "two"]);
	});
});

describe("reading a host package's names", () => {
	it("happens once per package and platform", async () => {
		const exports = new HostExports({ dir: await app(), conditions: [] });
		const first = exports.names("esm", "browser");
		expect(exports.names("esm", "browser")).toBe(first);
		expect(exports.names("esm", "node")).not.toBe(first);
		expect(await exports.names("esm", "node")).not.toBe(await first);
	});

	it("bundles nothing for a Node host package this process loaded: its namespace's names; a browser's is read", async () => {
		const dir = await app();
		const exports = new HostExports({ dir, conditions: [] }, { esm: esmHost });
		const before = reads.count;
		expect([...((await exports.names("esm", "node")) ?? [])].sort()).toEqual(Object.keys(esmHost).sort());
		expect(reads.count - before).toBe(0);
		expect([...((await exports.names("esm", "browser")) ?? [])].sort()).toEqual(["default", "one", "two"]);
		expect(reads.count - before).toBe(1);
	});

	it("happens once for plugins components sharing one owner", async () => {
		const dir = await app();
		const exports = new HostExports({ dir, conditions: [] });
		const before = reads.count;
		for (const name of ["first", "second"]) {
			const root = await tempRoot();
			await writePlugin(root, name, {
				"web.ts": 'import { one } from "esm";\nexport default { setup: () => one };',
			});
			const plugins = createPlugins(
				{
					roots: [root],
					kinds: { web: { platform: "browser", hostPackages: ["esm"] } },
					hostExports: exports,
					onError: (error) => {
						throw error;
					},
				},
				context,
			);
			try {
				const built = await plugins.build([name], context);
				expect(built.facets.map(({ kind }) => kind)).toEqual(["script"]);
			} finally {
				plugins.close();
			}
		}
		expect(reads.count - before).toBe(1);
	});

	it("keeps its reads only as long as their owner", async () => {
		let exports: HostExports | undefined = new HostExports({ dir: await app(), conditions: [] });
		const names = new WeakRef((await exports.names("esm", "browser"))!);
		const owner = new WeakRef(exports);
		exports = undefined;
		await expectCollected(owner, names);
	});
});
