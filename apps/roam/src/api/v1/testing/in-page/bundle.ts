// Component test files bundled for the page: each a module of its own, everything they share (React, Elanor, `/v1/web`,
// the built-ins' page facets) in chunks of their own. The process serves them at one address of its own, each named by
// what is in it, so the browser keeps them, and their compiled code, for every document after the first (`stage.ts` opens
// one a case), whichever test server that is on.

import nodeAssert from "node:assert";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { createServer, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { basename, extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build, type Plugin } from "esbuild";
import { KINDS } from "../../../../app.ts";
import { INSTALLED, PLUGINS, ROOT } from "../../../../install.ts";
import { nodeAssertModule, nodeAssertSources } from "./node-assert.ts";

/** The page's module `name` beside this one: a checkout's source, a release's compiled one, as the page's own build. */
const page = (name: string) => ({
	path: join(import.meta.dirname, `${name}${extname(import.meta.filename)}`),
});

/** A test file in the page: its module's address, the folders of the plugin it is in (its page facets load with it). */
export type BundledFile = { readonly url: string; readonly own: readonly string[] };

/** The bundle, served for this process's pages: each test file's part by its path, the document that starts one. */
export type Bundle = {
	readonly folder: string;
	readonly origin: string;
	readonly files: ReadonlyMap<string, BundledFile>;
	readonly html: string;
	close(): Promise<void>;
};

/** Bundles the test files `files`, each with the folders of the plugins it is in, and serves the bundle until `close`. */
export async function bundleOf(files: ReadonlyMap<string, readonly string[]>): Promise<Bundle> {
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
		const { start, modules } = await bundled(
			[...files.keys()],
			[...new Set([...files.values()].flat())],
			folder,
			origin,
		);
		// A chunk's stylesheet is not loaded with it: the page links every one, beside the test server's own.
		const styles = (await readdir(folder)).filter((name) => name.endsWith(".css")).sort();
		const links = ["/tokens.css", ...styles.map((name) => `${origin}/${name}`)].map(
			(href) => `<link rel="stylesheet" href="${href}">`,
		);
		const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Component tests</title>${links.join("")}</head><body><script type="module" crossorigin src="${origin}/${start}"></script></body></html>`;
		const served = [...files].map(([file, own]) => [file, { url: `${origin}/${modules.get(file)}`, own }] as const);
		return { folder, origin, files: new Map(served), html, close };
	} catch (error) {
		await close();
		throw error;
	}
}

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

/** Bundles `files` into `out`, served at `origin`: the page's first module (`start.ts`), each file's by its path. */
async function bundled(
	files: readonly string[],
	own: readonly string[],
	out: string,
	origin: string,
): Promise<{ readonly start: string; readonly modules: ReadonlyMap<string, string> }> {
	const start = page("start").path;
	const { metafile } = await build({
		entryPoints: [start, ...files.map((file) => resolve(file))],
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
		plugins: [inPage(own)],
		logLevel: "silent",
	});
	const outputs = new Map(
		Object.entries(metafile.outputs).flatMap(([output, { entryPoint }]) =>
			entryPoint === undefined || !output.endsWith(".js") ? [] : [[resolve(entryPoint), basename(output)] as const],
		),
	);
	return {
		start: outputs.get(start)!,
		modules: new Map(files.map((file) => [file, outputs.get(resolve(file))!])),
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
			builder.onResolve({ filter: /^@earendil-works\/pi-roam\// }, ({ path }) => ({
				path: fileURLToPath(import.meta.resolve(path)),
			}));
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
