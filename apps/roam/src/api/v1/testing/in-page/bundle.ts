// Component test files bundled for the page: each a module of its own, everything they share (React, Elanor, `/v1/web`,
// the built-ins' page facets) in chunks of their own. The process serves them at one address of its own, each named by
// what is in it, so the browser keeps them, and their compiled code, for every document after the first (`stage.ts` opens
// one a case), whichever test server that is on. The test runner makes one for all of its run's processes
// (`scripts/component-bundle.ts`): most of a bundle's work is what every file shares.

import nodeAssert from "node:assert";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { basename, dirname, extname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { build, type Plugin } from "esbuild";
import { KINDS } from "../../../../app.ts";
import { INSTALLED, PLUGINS, ROOT } from "../../../../install.ts";
import { CONTRACT, installedContracts } from "../../../../plugin-sources/contract-package.ts";
import { nodeAssertModule, nodeAssertSources } from "./node-assert.ts";

/** The page's module `name` beside this one: a checkout's source, a release's compiled one, as the page's own build. */
const page = (name: string) => ({
	path: join(import.meta.dirname, `${name}${extname(import.meta.filename)}`),
});

/**
 * A test file in the page: its module's address, the folders of the plugin it is in (its page facets load with it), the
 * document its cases start in.
 */
export type BundledFile = { readonly url: string; readonly own: readonly string[]; readonly html: string };

/** A bundle as its maker hands it to another process: where it is and is served, each test file's part by its path. */
export type HandedBundle = {
	readonly folder: string;
	readonly origin: string;
	readonly files: readonly (readonly [file: string, part: BundledFile])[];
};

/** The bundle, served until `close`: each test file's part by its path. */
export type Bundle = {
	readonly folder: string;
	readonly origin: string;
	readonly files: ReadonlyMap<string, BundledFile>;
	close(): Promise<void>;
};

/** Bundles the test files `paths`, each with the folders of the plugin it is in, and serves the bundle until `close`. */
export async function bundleOf(paths: readonly string[]): Promise<Bundle> {
	const files = new Map(paths.map((file) => [file, pluginOf(file)]));
	const folder = await mkdtemp(join(tmpdir(), "pi-roam-in-page-"));
	const server = createServer((request, response) => void answered(folder, request.url ?? "", response));
	const close = async () => {
		server.close();
		server.closeAllConnections();
		await rm(folder, { recursive: true, force: true });
	};
	try {
		await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
		const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
		const { start, modules, styles } = await bundled(files, folder, origin);
		const parts = [...files].map(([file, own]) => {
			const links = ["/tokens.css", ...styles(file)].map((href) => `<link rel="stylesheet" href="${href}">`);
			const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Component tests</title>${NO_ICON}${links.join("")}</head><body><script type="module" crossorigin src="${origin}/${start}"></script></body></html>`;
			return [file, { url: `${origin}/${modules.get(file)}`, own, html }] as const;
		});
		return { folder, origin, files: new Map(parts), close };
	} catch (error) {
		await close();
		throw error;
	}
}

/** The bundle the test runner made for the run, if it made one with all of `files`: its maker serves and removes it. */
export async function handedBundle(files: readonly string[]): Promise<Bundle | undefined> {
	const path = process.env.PI_ROAM_COMPONENT_BUNDLE;
	if (path === undefined) return undefined;
	// Written by the runner of this same checkout.
	const { files: parts, ...where } = JSON.parse(await readFile(path, "utf8")) as HandedBundle;
	const bundle = { ...where, files: new Map(parts), close: async () => {} };
	return files.every((file) => bundle.files.has(file)) ? bundle : undefined;
}

/** The folder of the plugin test file `file` is in, by its `plugin.json`; none for a built-in's (every server has it). */
export function pluginOf(file: string): readonly string[] {
	for (let folder = dirname(resolve(file)); folder !== dirname(folder); folder = dirname(folder)) {
		if (dirname(folder) === PLUGINS) return [];
		if (existsSync(join(folder, "plugin.json"))) return [folder];
	}
	return [];
}

/**
 * An icon that is no request: a browser asks for `/favicon.ico` where a document names none, and a server answers that
 * path with its page, whose build no component test needs (a quarter of a CPU-second for each new server).
 */
export const NO_ICON = '<link rel="icon" href="data:,">';

const MIME: Readonly<Record<string, string>> = {
	".js": "text/javascript",
	".css": "text/css",
	".map": "application/json",
	".woff2": "font/woff2",
	".wasm": "application/wasm",
	".svg": "image/svg+xml",
	".png": "image/png",
};

/** Answers with the bundle's file at `path`, to any test server's page, for good. */
async function answered(folder: string, path: string, response: ServerResponse): Promise<void> {
	const name = basename(path);
	try {
		const bytes = await readFile(join(folder, name));
		response.writeHead(200, {
			"Content-Type": MIME[extname(name)] ?? "application/octet-stream",
			"Cache-Control": "public, max-age=31536000, immutable",
			"Access-Control-Allow-Origin": "*",
		});
		response.end(bytes);
	} catch {
		response.writeHead(404).end();
	}
}

/**
 * Bundles `files` into `out`, served at `origin`: the page's first module (`start.ts`), each file's by its path, and the
 * addresses of the stylesheets a file's document links.
 */
async function bundled(
	files: ReadonlyMap<string, readonly string[]>,
	out: string,
	origin: string,
): Promise<{
	readonly start: string;
	readonly modules: ReadonlyMap<string, string>;
	styles(file: string): readonly string[];
}> {
	const start = page("start").path;
	const { metafile } = await build({
		entryPoints: [start, ...[...files.keys()].map((file) => resolve(file))],
		entryNames: "[name]-[hash]",
		chunkNames: "[name]-[hash]",
		assetNames: "[name]-[hash]",
		metafile: true,
		outdir: out,
		publicPath: origin,
		bundle: true,
		splitting: true,
		format: "esm",
		platform: "browser",
		target: "es2022",
		jsx: "automatic",
		tsconfigRaw: "{}",
		conditions: INSTALLED ? ["module"] : ["source", "module"],
		sourcemap: "linked",
		// Places are looked up, the sources are here.
		sourcesContent: false,
		keepNames: true,
		// React's development build: StrictMode replays each mount, and what React warns of is one of the page's errors.
		define: { "process.env.NODE_ENV": '"development"', "process.env": "{}" },
		loader: Object.fromEntries(
			[".woff2", ".woff", ".ttf", ".png", ".svg", ".wasm", ".webp"].map((extension) => [extension, "file" as const]),
		),
		plugins: [inPage([...new Set([...files.values()].flat())])],
		logLevel: "silent",
	});
	const entries = Object.entries(metafile.outputs).flatMap(([output, { entryPoint, cssBundle }]) =>
		entryPoint === undefined || !output.endsWith(".js")
			? []
			: [{ entry: resolve(entryPoint), output: basename(output), css: cssBundle && basename(cssBundle) }],
	);
	const outputs = new Map(entries.map(({ entry, output }) => [entry, output]));
	// Loading a module loads no stylesheet of it: a document links those of all it may load, which is the page, the
	// facets and the file, but no other test file and no other tested plugin.
	const tests = new Set([...files.keys()].map((file) => resolve(file)));
	const tested = new Set([...files.values()].flat());
	return {
		start: outputs.get(start)!,
		modules: new Map([...files.keys()].map((file) => [file, outputs.get(resolve(file))!])),
		styles: (file) => {
			const own = files.get(file)!;
			const linked = entries.filter(({ entry }) =>
				tests.has(entry) ? entry === resolve(file) : !tested.has(dirname(entry)) || own.includes(dirname(entry)),
			);
			return [...new Set(linked.flatMap(({ css }) => css ?? []))].sort().map((name) => `${origin}/${name}`);
		},
	};
}

/**
 * Why test file `file` can't be in a bundle; `undefined`: nothing in it or what it imports by a relative path says so. The
 * packages are left out, which are every file's and most of a bundle's work.
 */
export async function faultOf(file: string): Promise<Error | undefined> {
	const packagesApart: Plugin = {
		name: "pi-roam-packages-apart",
		setup: (builder) =>
			// Node's own modules are looked up: those the page has none of are the fault.
			builder.onResolve({ filter: /^[^./]/ }, ({ path }) =>
				/^(node:|pi-roam-)/.test(path) ? undefined : { path, external: true },
			),
	};
	try {
		await build({
			entryPoints: [resolve(file)],
			outdir: tmpdir(),
			bundle: true,
			write: false,
			format: "esm",
			platform: "browser",
			jsx: "automatic",
			tsconfigRaw: "{}",
			loader: { ".css": "empty" },
			plugins: [packagesApart, inPage([])],
			logLevel: "silent",
		});
		return undefined;
	} catch (error) {
		return error as Error;
	}
}

/** The packages a page gives its plugins, and the one a component test queries it with (`component-page.tsx` sets it up). */
const HOSTED = new RegExp(`^(${[...KINDS.web.hostPackages, "@testing-library/dom"].join("|")})$`);
/** Marks a resolution as this plugin's own: esbuild's answers it. */
const HERE = Symbol("resolved from Pi Roam's own");

/** What a test file imports of Node and `/v1/testing`, as the page has it; the built-ins' page facets; `?url` assets. */
function inPage(own: readonly string[]): Plugin {
	return {
		name: "pi-roam-in-page",
		setup(builder) {
			builder.onResolve({ filter: /^node:test$/ }, () => page("page-tests"));
			// The one assert of the page, under each of Node's two modules with the names that has (`import { equal } from`).
			builder.onResolve({ filter: /^node:assert(\/strict)?$/ }, ({ path }) => ({ path, namespace: "node-assert" }));
			builder.onResolve({ filter: /^own$/, namespace: "node-assert" }, ({ path }) => ({
				path,
				namespace: "node-assert",
			}));
			builder.onLoad({ filter: /.*/, namespace: "node-assert" }, ({ path }) => {
				if (path === "own") {
					const contents = nodeAssertModule(nodeAssertSources(), page("page-assert").path);
					return { contents, resolveDir: ROOT, loader: "js" };
				}
				const names = Object.keys(nodeAssert).join(", ");
				const own = path === "node:assert" ? "own" : "own.strict";
				const contents = `import own from "own";\nexport default ${own};\nexport const { ${names} } = ${own};`;
				return { contents, resolveDir: ROOT, loader: "js" };
			});
			builder.onResolve({ filter: /^@earendil-works\/pi-roam\/v1\/testing$/ }, () => page("page-testing"));
			// What a page gives every plugin is Pi Roam's own, wherever the plugin is: one copy of each, as on a Pi's page.
			// A built-in plugin's contract is the one of the Pi Roam the plugin was written for, as a Pi builds it, and what a
			// contract imports of its own package is that package's.
			const older = new Set<string>();
			builder.onResolve({ filter: /^@earendil-works\/pi-roam\// }, async ({ path, importer, kind, pluginData }) => {
				if (pluginData === HERE) return undefined;
				const from = dirname(importer);
				const own = CONTRACT.test(path) && importer !== "";
				const dir = own
					? ([...older].find((each) => from.startsWith(each + sep)) ?? (await installedContracts(from)))
					: undefined;
				if (dir === undefined) return { path: fileURLToPath(import.meta.resolve(path)) };
				older.add(dir);
				return builder.resolve(path, { resolveDir: dir, kind, pluginData: HERE });
			});
			builder.onResolve({ filter: HOSTED }, ({ path, kind, pluginData }) =>
				pluginData === HERE ? undefined : builder.resolve(path, { resolveDir: ROOT, kind, pluginData: HERE }),
			);
			// The page facets of plugins, each loaded as a case asks for it: the built-ins', the tested plugins' own.
			const facets = (folders: readonly string[], nameOf: (folder: string) => string) => {
				const lines = folders.flatMap((folder) => {
					const file = ["web.tsx", "web.ts"].map((name) => join(folder, name)).find((path) => existsSync(path));
					return file === undefined
						? []
						: [`${JSON.stringify(nameOf(folder))}: () => import(${JSON.stringify(file)})`];
				});
				return { contents: `export default {${lines.join(",\n")}};`, resolveDir: ROOT, loader: "js" as const };
			};
			const builtIns = readdirSync(PLUGINS).map((name) => join(PLUGINS, name));
			builder.onResolve({ filter: /^pi-roam-test:/ }, ({ path }) => ({ path, namespace: "pi-roam-test" }));
			builder.onLoad({ filter: /.*/, namespace: "pi-roam-test" }, ({ path }) =>
				path === "pi-roam-test:own"
					? facets(own, (folder) => folder)
					: facets(builtIns, (folder) => basename(folder)),
			);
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
					contents: `import { callNode } from ${JSON.stringify(page("node-bridge").path)};\n${calls.join("\n")}`,
					loader: "js",
				};
			});
		},
	};
}
