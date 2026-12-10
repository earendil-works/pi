// `@earendil-works/pi-durable/images/pi-images`: an `ImageProcessor` on `@earendil-works/pi-images`, a small
// WebAssembly image library that streams PNG rows and decodes JPEG at a reduced size into an area filter, so a
// 12-megapixel photo fits into 2000x2000 with an 18 MiB peak; its memory goes with the instance, which is kept for a
// burst of images and dropped after it.
import type { ImageProcessor } from "../../tools/image-processor.ts";
import { DEFAULT_IDLE_MS, PiImages } from "./processor.ts";

/** How `createPiImages` keeps its instance. */
export type PiImagesOptions = {
	/**
	 * How long the instance (and its memory) stays after its last image, so a burst of images shares one; the next
	 * image after that opens a fresh one, and the dropped one's memory goes at the engine's next garbage collection.
	 * 0 drops it at the next macrotask: images prepared one after another without waiting on I/O still share it.
	 * Default 1 s, an unreferenced timer, which never keeps a Node process alive.
	 */
	readonly idleMs?: number;
	/**
	 * Called once each time the processor drops an instance (after its idle time; after an image failed on it, in a task
	 * of its own once the failure unwound), once nothing of the processor's holds it any more: for a host that wants the
	 * memory back at once rather than at the engine's next collection, which an idle process may not run for a long
	 * time. Node's `gc()` (with `--expose-gc`) returns it then.
	 */
	readonly onDropped?: () => void;
};

/**
 * An `ImageProcessor` on pi-images, for `createCodingTools({ images })` and `/images/fit`. `module` is
 * `@earendil-works/pi-images/pi-images.wasm` compiled, or a promise of it: `/images/pi-images/node` reads and compiles
 * it, `/images/pi-images/cloudflare` imports it as a Workers module; a browser passes
 * `WebAssembly.compileStreaming(fetch(url))`.
 *
 * It prepares as Photon's processor does (`encode.ts` holds the policy both follow): an image already upright, in a
 * format providers take inline that its bytes are, and within the limits is returned as it is once it decodes;
 * otherwise it is decoded into the maximum width and height turned upright by its EXIF orientation, and encoded as PNG
 * or JPEG at falling qualities (JPEG first for JPEG sources), then 3/4 smaller at a time, until the base64 fits. The
 * format is read from the bytes; one providers do not take inline (BMP) becomes PNG. Scaling averages the area each
 * pixel covers.
 *
 * The work runs on the calling thread: about 0.2 s for a 12-megapixel JPEG, 0.3 s for a 6-megapixel PNG. A trap (the
 * library's 512 MiB memory ceiling, a panic) answers `undefined`, any other error rejects, and either loses only that
 * instance.
 */
export function createPiImages(
	module: WebAssembly.Module | Promise<WebAssembly.Module>,
	options: PiImagesOptions = {},
): ImageProcessor {
	return new PiImages(module, { kind: "idle", ms: options.idleMs ?? DEFAULT_IDLE_MS }, options.onDropped);
}
