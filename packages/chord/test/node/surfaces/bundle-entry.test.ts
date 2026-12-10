// Tests of a base bundle's entry resolver (`bundle.ts`, `baseEntry`): esbuild calls it for the script's import of the
// app's entry only, never for the graph's other imports (each call crosses from esbuild's process into JS). A file of
// its own: it wraps the resolver through a mock of Chord's esbuild call and builds in this process (`buildHere`).

import { fileURLToPath } from "node:url";
import type { BuildOptions, Plugin } from "esbuild";
import { expect, it, vi } from "vitest";
import type * as Esbuild from "../../../src/node/esbuild.ts";
import { buildHere } from "../../../src/node/surfaces/bundle.ts";

/** The resolver's calls: for the script's import of the entry, and for any other import. */
const calls = vi.hoisted(() => ({ entry: 0, other: 0 }));

vi.mock("../../../src/node/esbuild.ts", async (original) => {
	const real = await original<typeof Esbuild>();
	/** `plugin` with each of its resolve callbacks counted by importer. */
	const counted = (plugin: Plugin): Plugin => ({
		name: plugin.name,
		setup: (builder) =>
			plugin.setup({
				...builder,
				onResolve: (options, callback) =>
					builder.onResolve(options, (args) => {
						if (args.importer === "<stdin>") calls.entry++;
						else calls.other++;
						return callback(args);
					}),
			}),
	});
	return {
		esbuildBuild: (options: BuildOptions) =>
			real.esbuildBuild({
				...options,
				plugins: options.plugins!.map((plugin) => (plugin.name === "chord-base-entry" ? counted(plugin) : plugin)),
			}),
	};
});

it("calls the entry resolver once per build, for the script's import of the entry only", async () => {
	// The browser tests' page: Chord's sources and React, hundreds of imports.
	const entry = fileURLToPath(new URL("../fixtures/web/main.ts", import.meta.url));
	const base = await buildHere({
		kind: "build",
		entry,
		platform: "browser",
		prefix: "/_chord/web/",
		resolution: { conditions: [] },
	});
	expect(base.inputs.size).toBeGreaterThan(100);
	expect(calls).toEqual({ entry: 1, other: 0 });
});
