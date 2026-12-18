// The files the surfaces serve (slice 11 §1, §4): base bundles, plugin scripts, stylesheets and assets, each named by
// its content and so cached by clients forever; their types; and their Brotli copies for clients that accept them.

import { extname } from "node:path";
import { promisify } from "node:util";
import { brotliCompress, constants } from "node:zlib";
import type { HttpResponse } from "../http/index.ts";

/** A file the server serves: its type and bytes. */
export type ServedFile = { readonly mime: string; readonly bytes: Uint8Array };

/**
 * A served file's response, cached by the browser forever (its path names its content); 404 for none. A text file
 * (script, stylesheet, SVG, JSON) or WebAssembly goes Brotli-compressed when `accepts` (the request's
 * `Accept-Encoding`) names `br`: the bundles are megabytes of text, and a Pi reached through a relay or a tunnel sends
 * them over its own uplink.
 */
export async function served(found: ServedFile | undefined, accepts: string | null): Promise<HttpResponse> {
	if (found === undefined) return { kind: "error", status: 404 };
	const { mime } = found;
	const compressible = COMPRESSIBLE.has(mime) && found.bytes.byteLength >= COMPRESS_FROM;
	const bytes = compressible && acceptsBrotli(accepts) ? await brotliOf(found) : found.bytes;
	return {
		kind: "bytes",
		mime,
		size: bytes.length,
		read: async (offset, length) => bytes.subarray(offset, offset + length),
		headers: {
			// Overrides the baseline's `no-store` for these files only.
			"Cache-Control": "private, max-age=31536000, immutable",
			...(compressible ? { Vary: "Accept-Encoding" } : {}),
			...(bytes === found.bytes ? {} : { "Content-Encoding": "br" }),
		},
	};
}

/** The type of a script. */
export const JAVASCRIPT = "text/javascript; charset=utf-8";

/** The type of a stylesheet. */
export const CSS = "text/css; charset=utf-8";

/** The type of a built asset, by extension. */
export function mimeOf(path: string): string {
	return ASSET_TYPES[extname(path).slice(1).toLowerCase()] ?? "application/octet-stream";
}

/** The extensions of files a build collects as assets (fonts, images, WebAssembly): served under the prefix's `assets/`. */
export const ASSET_EXTENSIONS = ["svg", "png", "jpg", "jpeg", "gif", "webp", "woff", "woff2", "ttf", "wasm"] as const;

/** The types of the assets builds collect, by extension. */
const ASSET_TYPES: Readonly<Record<string, string>> = {
	svg: "image/svg+xml",
	png: "image/png",
	jpg: "image/jpeg",
	jpeg: "image/jpeg",
	gif: "image/gif",
	webp: "image/webp",
	woff: "font/woff",
	woff2: "font/woff2",
	ttf: "font/ttf",
	wasm: "application/wasm",
	json: "application/json",
	css: CSS,
	js: JAVASCRIPT,
};

/** The types worth compressing: text and WebAssembly (images and fonts are compressed already). */
const COMPRESSIBLE: ReadonlySet<string> = new Set([
	JAVASCRIPT,
	CSS,
	"image/svg+xml",
	"application/json",
	"application/wasm",
]);

/** Below this size a file goes as it is: the encoding would save less than it costs a client to undo. */
const COMPRESS_FROM = 1024;

/**
 * Whether `accepts` (an `Accept-Encoding` header, wire input) names `br` without refusing it (`q=0`). `*` is not
 * taken as Brotli: a client that wants it names it, as every browser does over HTTPS.
 */
function acceptsBrotli(accepts: string | null): boolean {
	if (accepts === null) return false;
	for (const coding of accepts.split(",")) {
		const [name = "", ...params] = coding.split(";");
		if (name.trim().toLowerCase() !== "br") continue;
		return !params.some((param) => REFUSED.test(param));
	}
	return false;
}

/** A quality of 0 (`q=0`, `q=0.0`, `q=0.000`): the coding refused. */
const REFUSED = /^\s*q\s*=\s*0(?:\.0{0,3})?\s*$/i;

/** Each served file's Brotli copy, made at its first request that accepts it and kept as long as the file is. */
const BROTLI = new WeakMap<ServedFile, Promise<Uint8Array>>();

const compress = promisify(brotliCompress);

/**
 * Quality 5: a three-megabyte bundle to a fifth of its size in about 40 ms off the main thread; quality 11 saves
 * another tenth but takes seconds.
 */
const QUALITY = 5;

/**
 * `file`'s Brotli copy, compressed once (on the thread pool) and shared by every later request; a compression that
 * failed is forgotten, so the next request tries again instead of failing for as long as the file is served.
 */
function brotliOf(file: ServedFile): Promise<Uint8Array> {
	let copy = BROTLI.get(file);
	if (copy === undefined) {
		copy = compress(file.bytes, {
			params: {
				[constants.BROTLI_PARAM_QUALITY]: QUALITY,
				[constants.BROTLI_PARAM_SIZE_HINT]: file.bytes.byteLength,
			},
		});
		BROTLI.set(file, copy);
		copy.catch(() => BROTLI.delete(file));
	}
	return copy;
}
