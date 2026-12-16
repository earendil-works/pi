// Tests of the plugins' path checks under Windows' path rules (`discover.ts` `inside` and `within`, ERNDL-1588), on any
// platform: `node:path` is Node's `path.win32` in this file, so a file of its own. A directory spelled another way (a
// case Windows ignores) is the directory itself: `pluginFile` may name it and `chord.plugins` may list it; strict
// inside-ness across drive letters, UNC shares and `..` components.

import { stat } from "node:fs/promises";
import type * as Path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { BACKGROUND_CONTEXT as context } from "../../../src/context/index.ts";
import { type DiscoveryIo, inside, listPluginRoot, type Plugin, within } from "../../../src/node/plugins/discover.ts";
import { type BuiltScript, evaluateFacet } from "../../../src/node/plugins/evaluate.ts";

vi.mock("node:path", async (original) => {
	const path = await original<typeof Path>();
	return { ...path, ...path.win32 };
});

/** The plugin directory `C:\work\Notes` and its root. */
const ROOT = "C:\\work";
const NOTES = `${ROOT}\\Notes`;

describe("the plugins' path checks under Windows' path rules (ERNDL-1588, Astra round 1)", () => {
	it("counts strict descendants across drive letters, UNC shares and `..` components", () => {
		const cases: readonly (readonly [string, string, boolean])[] = [
			["D:\\P", "d:\\p\\..g\\file", true],
			["D:\\P", "D:\\P\\a\\..\\..g", true],
			["D:\\P", "D:\\P\\..\\q", false],
			["C:\\P", "D:\\P\\..g", false],
			["\\\\s1\\a\\p", "\\\\s2\\a\\p\\..g", false],
			["D:\\P", "d:\\p", false],
		];
		for (const [dir, path, expected] of cases) expect(inside(dir, path), `${path} in ${dir}`).toBe(expected);
		expect(within("D:\\P", "d:\\p")).toBe(true);
		expect(within("D:\\P", "D:\\P\\..\\q")).toBe(false);
	});

	it("lets pluginFile name the plugin's directory itself, also spelled another way", () => {
		const plugin: Plugin = {
			name: "Notes",
			dir: NOTES,
			repo: NOTES,
			root: ROOT,
			required: false,
			layout: "directory",
			facets: {},
			package: undefined,
		};
		const built: BuiltScript = {
			kind: "script",
			plugin: "Notes",
			facet: "worker",
			inputs: [],
			copied: [],
			links: [],
			tops: [],
			assets: [],
			digest: "x",
			source:
				'(function (require, module) { module.exports.default = { setup() {}, file: require("@earendil-works/chord/plugins").pluginFile }; })',
		};
		const { file } = evaluateFacet(built, { plugin, hostPackages: {} }) as unknown as {
			file(path: string): string;
		};
		expect(file(".")).toBe(NOTES);
		expect(file("../notes")).toBe(`${ROOT}\\notes`);
	});

	it("lets chord.plugins list the repository itself, also spelled another way", async () => {
		// A root of one repository, `Notes`, whose package.json lists itself as `../notes`; read from no file system.
		const io: DiscoveryIo = {
			readdir: async (path) => (path === ROOT ? ["Notes"] : ["worker.ts", "package.json"]),
			readdirTyped: async () => [],
			stat: () => stat(process.cwd()),
			realpath: async (path) => (path === ROOT ? ROOT : NOTES),
			readFile: async (path) => {
				if (path !== `${NOTES}\\package.json`) throw Object.assign(new Error("missing"), { code: "ENOENT" });
				return Buffer.from(JSON.stringify({ chord: { plugins: ["../notes"] } }));
			},
		};
		expect(await listPluginRoot(ROOT, { kinds: ["worker"] }, io, context)).toMatchObject({
			kind: "listed",
			listing: { discovery: { plugins: [{ name: "Notes", dir: NOTES }], problems: [] }, oneRepository: false },
		});
	});
});
