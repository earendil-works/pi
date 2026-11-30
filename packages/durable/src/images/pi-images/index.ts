// `@earendil-works/pi-durable/images/pi-images`: an `ImageProcessor` on `@earendil-works/pi-images`, a small
// WebAssembly image library that streams PNG rows and decodes JPEG at a reduced size into an area filter, so a
// 12-megapixel photo fits into 2000x2000 with an 18 MiB peak; its memory goes with the instance, which is kept for a
// burst of images and dropped after it.
import { type ImageJob, openImageJob } from "@earendil-works/pi-images";
import { imageDimensions } from "../../tools/image.ts";
import { type ImageLimits, type ImageProcessor, type PreparedImage, toBase64 } from "../../tools/image-processor.ts";
import { encodeToFit, type ImageEncoder, type ImageSize, mayReturnAsIs, withinLimits } from "../encode.ts";
import { exifOrientation } from "../exif.ts";

export type PiImagesOptions = {
	/**
	 * How long the instance (and its memory) stays after its last image, so a burst of images shares one; the next
	 * image after that opens a fresh one, and the dropped one's memory goes at the engine's next garbage collection.
	 * 0 drops it at the next macrotask: images prepared one after another without waiting on I/O still share it.
	 * Default 1 s, an unreferenced timer, which never keeps a Node process alive.
	 */
	readonly idleMs?: number;
};

/**
 * An `ImageProcessor` on pi-images, for `createCodingTools({ images })` and `/images/fit`. `module` is
 * `@earendil-works/pi-images/pi-images.wasm` compiled, or a promise of it: `/images/pi-images/node` reads and compiles
 * it, `/images/pi-images/cloudflare` imports it as a Workers module; a browser passes
 * `WebAssembly.compileStreaming(fetch(url))`.
 *
 * It prepares as Photon's processor does (`encode.ts` holds the policy both follow): an image already upright, in a
 * format providers take inline, and within the limits is returned as it is once it decodes; otherwise it is decoded
 * into the maximum width and height turned upright by its EXIF orientation, and encoded as PNG or JPEG at falling
 * qualities (JPEG first for JPEG sources), then 3/4 smaller at a time, until the base64 fits. The format is read from
 * the bytes; one providers do not take inline (BMP) becomes PNG. Scaling averages the area each pixel covers.
 *
 * The work runs on the calling thread: about 0.2 s for a 12-megapixel JPEG, 0.3 s for a 6-megapixel PNG. A trap (the
 * library's 512 MiB memory ceiling, a panic) answers `undefined` and loses only that instance.
 */
export function createPiImages(
	module: WebAssembly.Module | Promise<WebAssembly.Module>,
	options: PiImagesOptions = {},
): ImageProcessor {
	return new PiImages(module, options.idleMs ?? 1000);
}

/** The processor: one job (instance) per burst of images. */
class PiImages implements ImageProcessor {
	readonly #module: WebAssembly.Module | Promise<WebAssembly.Module>;
	readonly #idleMs: number;
	/** The burst's job, while images are prepared and for `idleMs` after the last one. */
	#job: Promise<ImageJob> | undefined;
	/** Images in progress. */
	#active = 0;
	/** The timer that drops the job after the last image. */
	#drop: ReturnType<typeof setTimeout> | undefined;

	constructor(module: WebAssembly.Module | Promise<WebAssembly.Module>, idleMs: number) {
		this.#module = module;
		this.#idleMs = idleMs;
	}

	async prepare(bytes: Uint8Array, mimeType: string, limits: ImageLimits): Promise<PreparedImage | undefined> {
		this.#active++;
		clearTimeout(this.#drop);
		try {
			let job: ImageJob;
			for (;;) {
				this.#job ??= this.#open();
				const opening = this.#job;
				job = await this.#opened(opening);
				// Another image's trap dropped this job while it opened: take the next one.
				if (this.#job === opening) break;
			}
			try {
				return prepare(job, bytes, mimeType, limits);
			} catch (error) {
				// A trap leaves the instance undefined; its job closed itself. Other errors are bugs, not images.
				if (!(error instanceof WebAssembly.RuntimeError)) throw error;
				this.#job = undefined;
				return undefined;
			}
		} finally {
			this.#active--;
			if (this.#active === 0) this.#scheduleDrop();
		}
	}

	/** The job `opening` gives; a failed open is forgotten, so the next image tries again. */
	async #opened(opening: Promise<ImageJob>): Promise<ImageJob> {
		try {
			return await opening;
		} catch (error) {
			if (this.#job === opening) this.#job = undefined;
			throw error;
		}
	}

	async #open(): Promise<ImageJob> {
		return openImageJob(await this.#module);
	}

	/** Drops the job `idleMs` from now; the next image clears the timer first, so a job in use is never dropped. */
	#scheduleDrop(): void {
		const job = this.#job;
		if (job === undefined) return;
		this.#drop = setTimeout(() => {
			this.#job = undefined;
			void job.then((dropped) => dropped.close());
		}, this.#idleMs);
		// It only frees memory, so it never keeps a Node process alive. Feature detection: browsers' timers are numbers.
		(this.#drop as { unref?: () => void }).unref?.();
	}
}

/** `bytes` prepared with `job`, as `createPiImages` describes. */
function prepare(job: ImageJob, bytes: Uint8Array, mimeType: string, limits: ImageLimits): PreparedImage | undefined {
	const orientation = exifOrientation(bytes);
	if (mayReturnAsIs(bytes, mimeType, orientation, limits)) {
		// The header's size, read without decoding: an image it puts past the limits needs fitting, so it decodes once,
		// in `fit`, instead of a check first.
		const declared = imageDimensions(bytes, mimeType);
		if (declared === undefined || withinLimits(declared, limits)) {
			// Decoded even when it is returned as it is: a damaged file is an error, not an image the provider rejects.
			const stored = job.check(bytes);
			if (stored === undefined) return undefined;
			if (withinLimits(stored, limits)) return { data: toBase64(bytes), mimeType };
		}
	}
	const fitted = job.fit(bytes, limits.maxWidth, limits.maxHeight, orientation);
	if (fitted === undefined) return undefined;
	const size = { width: fitted.width, height: fitted.height };
	return encodeToFit(new JobEncoder(job, size), fitted.from, size, mimeType, limits.maxBytes);
}

/** The job's kept image, shrunk to each size the encode loop asks for after the fitted one. */
class JobEncoder implements ImageEncoder {
	readonly #job: ImageJob;
	#size: ImageSize;

	constructor(job: ImageJob, fitted: ImageSize) {
		this.#job = job;
		this.#size = fitted;
	}

	resize(size: ImageSize): void {
		if (size.width === this.#size.width && size.height === this.#size.height) return;
		this.#job.shrink(size);
		this.#size = size;
	}

	png(): Uint8Array | undefined {
		return this.#job.png();
	}

	jpeg(quality: number): Uint8Array | undefined {
		return this.#job.jpeg(quality);
	}
}
