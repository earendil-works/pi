// The pi-images processor behind `createPiImages` and the Node entries: one library instance per burst of images, and
// the policy every processor shares (`encode.ts`) on top of the library's job.
import { type ImageJob, openImageJob } from "@earendil-works/pi-images";
import { imageDimensions } from "../../tools/image.ts";
import { type ImageLimits, type ImageProcessor, type PreparedImage, toBase64 } from "../../tools/image-processor.ts";
import { encodeToFit, mayReturnAsIs, withinLimits } from "../encode.ts";
import { exifOrientation } from "../exif.ts";

/**
 * How long a processor keeps its instance after the last image: `idle`, `ms` after it (the next image opens a new
 * one); `thread`, as long as the worker thread it runs in lives, whose host's idle exit is then the one clock. Either
 * way a failed image drops it.
 */
export type InstanceLifetime = { readonly kind: "idle"; readonly ms: number } | { readonly kind: "thread" };

/** How long an idle lifetime keeps the instance after the last image unless told otherwise: a burst's gaps. */
export const DEFAULT_IDLE_MS = 1000;

/** The pi-images processor: one job (instance) per burst of images, as `createPiImages` describes. */
export class PiImages implements ImageProcessor {
	readonly #module: WebAssembly.Module | Promise<WebAssembly.Module>;
	readonly #lifetime: InstanceLifetime;
	/** The burst's job, while images are prepared and as long as its lifetime says after the last one. */
	#job: Promise<ImageJob> | undefined;
	/** Images in progress. */
	#active = 0;
	/** The timer that drops the job after the last image. */
	#drop: ReturnType<typeof setTimeout> | undefined;
	/** Called once each time an instance is dropped, as `PiImagesOptions.onDropped` says. */
	readonly #onDropped: (() => void) | undefined;

	constructor(
		module: WebAssembly.Module | Promise<WebAssembly.Module>,
		lifetime: InstanceLifetime,
		onDropped?: () => void,
	) {
		this.#module = module;
		this.#lifetime = lifetime;
		this.#onDropped = onDropped;
	}

	async prepare(bytes: Uint8Array, mimeType: string, limits: ImageLimits): Promise<PreparedImage | undefined> {
		this.#active++;
		clearTimeout(this.#drop);
		try {
			let job: ImageJob;
			for (;;) {
				this.#job ??= Promise.resolve(this.#module).then(openImageJob);
				const opening = this.#job;
				job = await this.#opened(opening);
				// Another image's trap dropped this job while it opened: take the next one.
				if (this.#job === opening) break;
			}
			try {
				return prepare(job, bytes, mimeType, limits);
			} catch (error) {
				// The job is dropped: the next image, also one waiting, opens a new one. A failure in the library closed it
				// already, one in the policy's code did not. A trap (out of memory, a panic) is the image's: it cannot be
				// prepared. Anything else is a bug, not an image.
				this.#job = undefined;
				job.close();
				// Told in a task of its own: until the failure unwinds, its frames still reach the instance's memory, so a
				// collection the hook started here would not free it (measured).
				if (this.#onDropped !== undefined) setTimeout(this.#onDropped, 0);
				if (error instanceof WebAssembly.RuntimeError) return undefined;
				throw error;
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

	/**
	 * Drops the job its idle time from now (in a thread, never: the thread's exit does); the next image clears the
	 * timer first, so a job in use is never dropped.
	 */
	#scheduleDrop(): void {
		const job = this.#job;
		if (job === undefined || this.#lifetime.kind === "thread") return;
		this.#drop = setTimeout(() => {
			this.#job = undefined;
			void job.then((dropped) => {
				// Closed first: the instance is then unreachable, so a collection the hook starts frees its memory.
				dropped.close();
				this.#onDropped?.();
			});
		}, this.#lifetime.ms);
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
	return encodeToFit(job, fitted.from, size, mimeType, limits.maxBytes);
}
