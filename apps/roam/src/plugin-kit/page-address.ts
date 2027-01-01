// Where a plugin's page code reads the page's address off the browser (`location.pathname`, `location.href`,
// `document.URL`), for `pi-roam plugin check`: Pi's page has hooks for it (`useRoute`, `currentAddress`), which go on
// telling the page's own address when the browser's is another. Read from the code alone, by esbuild, nothing is run: a
// comment, a string (the script of a plugin's own HTML page) or a variable of the plugin's named `location` is none.

import { readFile } from "node:fs/promises";
import type { Context } from "@earendil-works/chord/context";
import { build, type Loader, type Plugin, transform } from "esbuild";

/** A file of page code that reads the page's address off the browser, and what it reads, in the order below. */
export type AddressRead = { readonly path: string; readonly reads: readonly string[] };

/**
 * The files `facet` (a web facet's file) imports by relative paths, itself among them, that read the page's address off
 * the browser, by path. Code esbuild can't read has none: the type check says what is wrong with it.
 */
export async function addressReads(facet: string, context: Context): Promise<AddressRead[]> {
	const found: AddressRead[] = [];
	const files: Plugin = {
		name: "address-reads",
		setup: ({ onLoad }) => {
			onLoad({ filter: /.*/ }, async ({ path }) => {
				context.abortSignal?.throwIfAborted();
				const loader = LOADERS[path.slice(path.lastIndexOf(".") + 1)];
				if (loader === undefined) return { contents: "", loader: "empty" };
				const contents = await readFile(path, "utf8");
				const reads = await readsIn(contents, loader);
				if (reads.length > 0) found.push({ path, reads });
				return { contents, loader };
			});
		},
	};
	await build({
		entryPoints: [facet],
		bundle: true,
		write: false,
		format: "esm",
		jsx: "automatic",
		packages: "external",
		logLevel: "silent",
		tsconfigRaw: {},
		plugins: [files],
	}).catch(() => undefined);
	return found.sort((a, b) => (a.path < b.path ? -1 : 1));
}

/** The files with code, by extension. */
const LOADERS: Readonly<Record<string, Loader>> = { ts: "ts", tsx: "tsx", js: "js", jsx: "jsx", mjs: "js", mts: "ts" };

/** What is looked for, each with the name esbuild writes in its place. */
const READS = [
	{ read: "location.pathname", mark: "PI_ROAM_READS_PATHNAME" },
	{ read: "location.href", mark: "PI_ROAM_READS_HREF" },
	{ read: "document.URL", mark: "PI_ROAM_READS_URL" },
] as const;

/** esbuild's `define`: the browser's own objects only, a variable of the same name left alone. */
const DEFINE: Readonly<Record<string, string>> = Object.fromEntries(
	READS.flatMap(({ read, mark }) =>
		[
			"",
			"window.",
			"globalThis.",
			"self.",
			...(read === "document.URL" ? [] : ["document.", "window.document."]),
		].map((owner) => [owner + read, mark]),
	),
);

/** What `code` reads, of `READS`. */
async function readsIn(code: string, loader: Loader): Promise<string[]> {
	if (!READS.some(({ read }) => code.includes(read.slice(read.indexOf("."))))) return [];
	const marked = await transform(code, {
		loader,
		define: DEFINE,
		jsx: "automatic",
		logLevel: "silent",
		tsconfigRaw: {},
	}).catch(() => undefined);
	if (marked === undefined) return [];
	// A write is no read. A link made whole (`new URL(href, location.href)`) takes only the site from it, and a parsed
	// address is read for its site or its query unless the file asks some address for its path.
	const resolved = marked.code.replace(WRITTEN, "").replace(AS_BASE, ")");
	const judged = resolved.includes(".pathname") ? resolved : resolved.replace(PARSED, "");
	return READS.filter(({ mark }) => new RegExp(`\\b${mark}\\b`).test(judged)).map(({ read }) => read);
}

/** A mark set: `<mark> = to`, no comparison. */
const WRITTEN = /\bPI_ROAM_READS_\w+\s*=(?!=)/g;

/**
 * A mark as the last argument of a call, after another: `new URL(href, <mark>)`, its scheme changed or not
 * (`<mark>.replace(/^http/, "ws")`, a socket's address).
 */
const AS_BASE = /,\s*PI_ROAM_READS_(?:HREF|URL)(?:\.replace\((?:[^()]|\([^()]*\))*\))?\s*\)/g;

/** A mark parsed: `new URL(<mark>)`. */
const PARSED = /new URL\(\s*PI_ROAM_READS_(?:HREF|URL)\s*\)/g;
