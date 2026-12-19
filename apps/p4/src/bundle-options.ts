// The esbuild options a process's bundle of p4's base code is built with: the release's (`scripts/build-release.ts`,
// one bundle per process into `dist/`) and a source checkout's session worker (`worker-bundle.ts`), so both run the
// same kind of code.

import { fileURLToPath } from "node:url";
import type { BuildOptions } from "esbuild";

/** p4's directory: where the bundles' entries and the workspace packages resolve from. */
const P4 = fileURLToPath(new URL("../", import.meta.url));

/** The package the bundle leaves to `node_modules`: esbuild runs a binary of its own. */
export const EXTERNAL = ["esbuild"];

/**
 * Imports that may stay unresolved: `ws`'s optional native accelerators, which it does without when absent, and
 * `kerberos`, which a provider SDK's proxy agent imports only for a Negotiate proxy (it says to install it otherwise).
 */
export const OPTIONAL = ["bufferutil", "utf-8-validate", "kerberos"];

/** The esbuild options of one process's bundle in `dist`. */
export function bundleOptions(dist: string) {
	return {
		absWorkingDir: P4,
		outdir: dist,
		bundle: true,
		// Within one process's build only: what an entry imports lazily (`import()`) stays a chunk of its own, loaded
		// when it is asked for, not at the process's start.
		splitting: true,
		chunkNames: "chunks/[name]-[hash]",
		format: "esm",
		platform: "node",
		target: "node26",
		// Workspace packages resolve to their sources, as in development.
		conditions: ["source"],
		// No path alias of the monorepo applies: imports resolve as an installed package's would.
		tsconfigRaw: { compilerOptions: {} },
		external: [...EXTERNAL, ...OPTIONAL],
		// `ws` is CommonJS: its `require` of Node's builtins needs one in an ES module.
		banner: {
			js: 'import { createRequire as __p4CreateRequire } from "node:module"; const require = __p4CreateRequire(import.meta.url);',
		},
		minifySyntax: true,
		minifyWhitespace: true,
		legalComments: "none",
		sourcemap: false,
		metafile: true,
		logLevel: "warning",
	} as const satisfies BuildOptions;
}
