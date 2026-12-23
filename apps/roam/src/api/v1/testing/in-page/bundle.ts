// Component test files bundled for the page: each a module of its own, everything they share (React, Elanor, `/v1/web`,
// the built-ins' page facets) in chunks the page loads once, so a file costs its own code alone.

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build, type Plugin } from "esbuild";
import { PLUGINS, ROOT } from "../../../../install.ts";

const HERE = dirname(fileURLToPath(import.meta.url));

/** Bundles `files` into `out`, the page facets of the plugins `own` they test with them: each file's module by its path. */
export async function bundled(
	files: readonly string[],
	own: readonly string[],
	out: string,
): Promise<ReadonlyMap<string, string>> {
	await mkdir(out, { recursive: true });
	const names = new Map(files.map((file, at) => [file, `t${at}-${basename(file).replace(/\W+/g, "-")}`]));
	await build({
		entryPoints: {
			start: join(HERE, "start.ts"),
			...Object.fromEntries([...names].map(([file, name]) => [name, resolve(file)])),
		},
		outdir: out,
		bundle: true,
		splitting: true,
		format: "esm",
		platform: "browser",
		target: "es2022",
		jsx: "automatic",
		tsconfigRaw: "{}",
		conditions: ["source", "module"],
		sourcemap: "linked",
		keepNames: true,
		// React's development build: StrictMode replays each mount, and what React warns of is one of the page's errors.
		define: { "process.env.NODE_ENV": '"development"', "process.env": "{}" },
		loader: Object.fromEntries(
			[".woff2", ".woff", ".ttf", ".png", ".svg", ".wasm", ".webp"].map((extension) => [extension, "file" as const]),
		),
		plugins: [inPage(own)],
		logLevel: "error",
	});
	return new Map([...names].map(([file, name]) => [file, `${name}.js`]));
}

/** What a test file imports of Node and `/v1/testing`, as the page has it; the built-ins' page facets; `?url` assets. */
function inPage(own: readonly string[]): Plugin {
	const page = (name: string) => ({ path: join(HERE, name) });
	return {
		name: "pi-roam-in-page",
		setup(builder) {
			builder.onResolve({ filter: /^node:test$/ }, () => page("page-tests.ts"));
			builder.onResolve({ filter: /^node:assert(\/strict)?$/ }, () => page("page-assert.ts"));
			builder.onResolve({ filter: /^@earendil-works\/pi-roam\/v1\/testing$/ }, () => page("page-testing.ts"));
			// The page facets of plugins, each loaded as a case asks for it: the built-ins', the tested plugins' own.
			const facets = (folders: readonly string[]) => {
				const lines = folders.flatMap((folder) => {
					const file = ["web.tsx", "web.ts"].map((name) => join(folder, name)).find((path) => existsSync(path));
					return file === undefined
						? []
						: [`${JSON.stringify(basename(folder))}: () => import(${JSON.stringify(file)})`];
				});
				return { contents: `export default {${lines.join(",\n")}};`, resolveDir: ROOT, loader: "js" as const };
			};
			const made: Readonly<Record<string, readonly string[]>> = {
				"pi-roam-test:built-ins": readdirSync(PLUGINS).map((name) => join(PLUGINS, name)),
				"pi-roam-test:own": own,
			};
			builder.onResolve({ filter: /^pi-roam-test:/ }, ({ path }) => ({ path, namespace: "pi-roam-test" }));
			builder.onLoad({ filter: /.*/, namespace: "pi-roam-test" }, ({ path }) => facets(made[path]!));
			builder.onResolve({ filter: /\?url$/ }, async ({ path, resolveDir, kind }) => {
				const found = await builder.resolve(path.slice(0, -4), { resolveDir, kind });
				return { path: found.path, namespace: "pi-roam-url" };
			});
			builder.onLoad({ filter: /.*/, namespace: "pi-roam-url" }, async ({ path }) => ({
				contents: readFileSync(path),
				loader: "file",
			}));
			// A module of the test's own for the test process (`<name>.node.ts`): the page gets its functions as calls there.
			builder.onLoad({ filter: /\.node\.ts$/ }, ({ path }) => {
				const names = [...readFileSync(path, "utf8").matchAll(/^export async function (\w+)/gm)].map(
					([, name]) => name,
				);
				const calls = names.map(
					(name) =>
						`export const ${name} = (...args) => callNode("module", ${JSON.stringify(path)}, ${JSON.stringify(name)}, ...args);`,
				);
				return {
					contents: `import { callNode } from ${JSON.stringify(join(HERE, "node-bridge.ts"))};\n${calls.join("\n")}`,
					loader: "js",
				};
			});
		},
	};
}
