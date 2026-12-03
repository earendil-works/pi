// The pi-images processor on the installed `@earendil-works/pi-images`' WebAssembly, for the Node entry and its worker
// thread: nothing of the library loads before the first image; then its wasm is read and compiled, and the compiled
// module is kept for the next bursts.
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { compileImages } from "@earendil-works/pi-images";
import type { ImageProcessor } from "../../tools/image-processor.ts";
import { type InstanceLifetime, PiImages } from "./processor.ts";

/**
 * A processor on the installed package's wasm, keeping its instance for `lifetime` (`onDropped` as `createPiImages`
 * takes it), loaded on its first image.
 */
export function installedPiImages(lifetime: InstanceLifetime, onDropped?: () => void): ImageProcessor {
	let images: ImageProcessor | undefined;
	return {
		prepare(bytes, mimeType, limits) {
			if (images === undefined) {
				const path = createRequire(import.meta.url).resolve("@earendil-works/pi-images/pi-images.wasm");
				images = new PiImages(
					readFile(path).then((wasm) => compileImages(wasm)),
					lifetime,
					onDropped,
				);
			}
			return images.prepare(bytes, mimeType, limits);
		},
	};
}
