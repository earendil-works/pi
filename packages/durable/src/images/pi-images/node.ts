// `@earendil-works/pi-durable/images/pi-images/node`: `createPiImages()` for Node and Bun, with the library's
// WebAssembly read from the installed `@earendil-works/pi-images`, on the calling thread or in a worker thread.
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { compileImages } from "@earendil-works/pi-images";
import type { ImageProcessor } from "../../tools/image-processor.ts";
import { threadedImages } from "../thread.ts";
import { createPiImages } from "./index.ts";

/** Where `createNodePiImages` prepares images, and how long it keeps what it holds for them. */
export type NodePiImagesOptions = {
	/**
	 * Prepare images in a worker thread, so a large photo does not block the event loop for the 0.2 to 0.8 s it takes.
	 * Default `true`; `false` prepares them on the calling thread, with no thread to start or keep.
	 */
	readonly worker?: boolean;
	/**
	 * How long what holds the memory stays after the last image: on the calling thread the library's instance (default
	 * 1 s), in a worker the thread (default 30 s). The next image opens a new one.
	 */
	readonly idleMs?: number;
};

/**
 * `createPiImages()` for Node and Bun, by default in a worker thread that keeps the process alive only while it
 * prepares an image; a worker that cannot start falls back to the calling thread. A single-file binary cannot resolve
 * the package: compile its own copy of `pi-images.wasm` and call `createPiImages()`.
 */
export async function createNodePiImages(options: NodePiImagesOptions = {}): Promise<ImageProcessor> {
	if (options.worker === false) return inProcess(options.idleMs);
	// Run from source under a TypeScript runtime, as in tests; built, the worker sits next to this file as JS.
	const file = new URL(import.meta.url.endsWith(".ts") ? "./node-worker.ts" : "./node-worker.js", import.meta.url);
	return threadedImages(file, options.idleMs ?? 30_000, () => inProcess(undefined));
}

/**
 * The processor on the calling thread. Nothing of the library loads before the first image: then its WebAssembly is
 * read and compiled, and the compiled module is kept for the next bursts.
 */
async function inProcess(idleMs: number | undefined): Promise<ImageProcessor> {
	let images: ImageProcessor | undefined;
	return {
		prepare(bytes, mimeType, limits) {
			if (images === undefined) {
				const path = createRequire(import.meta.url).resolve("@earendil-works/pi-images/pi-images.wasm");
				const compiled = readFile(path).then((wasm) => compileImages(wasm));
				images = createPiImages(compiled, idleMs === undefined ? {} : { idleMs });
			}
			return images.prepare(bytes, mimeType, limits);
		},
	};
}
