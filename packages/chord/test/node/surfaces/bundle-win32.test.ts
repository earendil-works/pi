// Tests of a base bundle's output paths under Windows' path rules (`bundle.ts`), on any platform: `node:path` is Node's
// `path.win32` in this file, and esbuild answers with the native paths it gives on Windows (backslashes under the
// entry's drive root, the metafile's with forward slashes), so a file of its own. The script, the stylesheet, the chunks
// and the preloaded chunks are each served at the path the bundle names.

import type * as Path from "node:path";
import { expect, it, vi } from "vitest";
import { buildHere } from "../../../src/node/surfaces/bundle.ts";

vi.mock("node:path", async (original) => {
	const path = await original<typeof Path>();
	return { ...path, ...path.win32 };
});

vi.mock("../../../src/node/esbuild.ts", () => ({
	esbuildBuild: async () => ({
		outputFiles: ["C:\\base.js", "C:\\base.css", "C:\\lazy\\chunk.SHARED.js", "C:\\lazy\\draw.ABC.js"].map(
			(path) => ({ path, contents: new Uint8Array([0]) }),
		),
		metafile: {
			inputs: {},
			outputs: {
				"C:/base.js": {
					imports: [
						{ path: "C:/lazy/chunk.SHARED.js", kind: "import-statement" },
						{ path: "C:/lazy/draw.ABC.js", kind: "dynamic-import" },
					],
				},
				"C:/base.css": { imports: [] },
				"C:/lazy/chunk.SHARED.js": { imports: [] },
				"C:/lazy/draw.ABC.js": { imports: [{ path: "C:/lazy/chunk.SHARED.js", kind: "import-statement" }] },
			},
		},
	}),
}));

it("serves the script, stylesheet and chunks it names for native Windows output paths", async () => {
	const bundle = await buildHere({
		kind: "build",
		entry: "C:\\app\\src.ts",
		platform: "browser",
		prefix: "/p/",
		resolution: { conditions: [] },
	});
	expect(bundle.script).toBe(`/p/base.${bundle.hash}.js`);
	expect(bundle.style).toBe(`/p/base.${bundle.hash}.css`);
	expect(bundle.preload).toEqual(["/p/lazy/chunk.SHARED.js"]);
	expect([...bundle.files.keys()].sort()).toEqual(
		[bundle.script, bundle.style, "/p/lazy/chunk.SHARED.js", "/p/lazy/draw.ABC.js"].sort(),
	);
});
