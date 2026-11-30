// The Node thread host every image processor's `/node` entry shares: images prepared in a worker thread, off the
// caller's event loop, which exits after a while without images, freeing what it holds; both sides of it, the
// caller's (`threadedImages`) and the thread's (`serveImages`).
import { parentPort, Worker } from "node:worker_threads";
import type { ImageLimits, ImageProcessor, PreparedImage } from "../tools/image-processor.ts";

/** One request: the image to prepare, and its ID for the reply. */
export type PrepareRequest = {
	readonly id: number;
	readonly bytes: Uint8Array;
	readonly mimeType: string;
	readonly limits: ImageLimits;
};

/** The reply to a request: its result, or why it failed. */
export type PrepareReply =
	| { readonly kind: "prepared"; readonly id: number; readonly result: PreparedImage | undefined }
	| { readonly kind: "failed"; readonly id: number; readonly error: string };

/** What a worker file gets as its `workerData`. */
export type ImageThreadData = {
	/** How long the thread lives after its last image: what it holds for images may stay that long, not longer. */
	readonly idleMs: number;
};

/**
 * A processor that prepares images in a worker thread running `file` (which calls `serveImages`), started on the first
 * image and kept alive only while it prepares one; it exits `idleMs` after its last image, and the next starts a new
 * one. Where no thread can start, it prepares them with `inProcess()` on the calling thread from then on.
 */
export function threadedImages(file: URL, idleMs: number, inProcess: () => Promise<ImageProcessor>): ImageProcessor {
	let thread: ImageThread | undefined;
	let fallback: Promise<ImageProcessor> | undefined;
	return {
		async prepare(bytes, mimeType, limits) {
			if (fallback !== undefined) return (await fallback).prepare(bytes, mimeType, limits);
			try {
				thread ??= new ImageThread(file, idleMs, (exited) => {
					// An exiting thread forgets itself only: a new one may have started while it terminated.
					if (thread === exited) thread = undefined;
				});
				return await thread.prepare(bytes, mimeType, limits);
			} catch (error) {
				if (!(error instanceof WorkerUnavailable)) throw error;
				// No worker on this platform or build: prepare here from now on, with one processor however many images
				// were waiting for the worker.
				fallback ??= inProcess();
				return (await fallback).prepare(bytes, mimeType, limits);
			}
		},
	};
}

/** Answers the requests of the thread's parent with `images`: the body of a worker file `threadedImages` starts. */
export function serveImages(images: ImageProcessor): void {
	const port = parentPort;
	if (port === null) throw new Error("The image worker needs a parent thread");
	port.on("message", (request: PrepareRequest) => {
		void images.prepare(request.bytes, request.mimeType, request.limits).then(
			(result) => port.postMessage({ kind: "prepared", id: request.id, result } satisfies PrepareReply),
			(error: unknown) =>
				port.postMessage({
					kind: "failed",
					id: request.id,
					error: error instanceof Error ? error.message : String(error),
				} satisfies PrepareReply),
		);
	});
}

/** The worker could not start, as opposed to failing on one image. */
class WorkerUnavailable extends Error {}

/** One worker thread and the requests it has not answered; it exits after `idleMs` without requests. */
class ImageThread {
	readonly #worker: Worker;
	readonly #pending = new Map<number, PromiseWithResolvers<PreparedImage | undefined>>();
	readonly #idleMs: number;
	readonly #onExit: (exited: ImageThread) => void;
	#nextId = 0;
	#idle: ReturnType<typeof setTimeout> | undefined;
	/** Whether the worker answered once: a failure before that means it is unavailable. */
	#started = false;

	constructor(file: URL, idleMs: number, onExit: (exited: ImageThread) => void) {
		this.#idleMs = idleMs;
		this.#onExit = onExit;
		try {
			this.#worker = new Worker(file, { workerData: { idleMs } satisfies ImageThreadData });
		} catch (error) {
			throw new WorkerUnavailable("The image worker cannot start", { cause: error });
		}
		this.#worker.unref();
		this.#worker.on("message", (reply: PrepareReply) => {
			this.#started = true;
			const request = this.#pending.get(reply.id);
			if (request === undefined) return;
			this.#pending.delete(reply.id);
			if (reply.kind === "failed") request.reject(new Error(reply.error));
			else request.resolve(reply.result);
			this.#settled();
		});
		const fail = (error: unknown): void => {
			const failure = this.#started
				? error
				: new WorkerUnavailable("The image worker cannot start", { cause: error });
			for (const request of this.#pending.values()) request.reject(failure);
			this.#pending.clear();
			this.#exit();
		};
		this.#worker.on("error", fail);
		this.#worker.on("exit", (code) => fail(new Error(`The image worker exited with code ${code}`)));
	}

	prepare(bytes: Uint8Array, mimeType: string, limits: ImageLimits): Promise<PreparedImage | undefined> {
		const id = this.#nextId++;
		// A copy into a buffer of its own, transferred: the caller keeps its bytes. `slice()` would not do: a Node
		// Buffer's slice is a view of the caller's (often pooled) memory, which the transfer would detach.
		const copy = new Uint8Array(bytes);
		// Posted before anything is recorded, so a message that cannot be sent leaves no request behind.
		this.#worker.postMessage({ id, bytes: copy, mimeType, limits } satisfies PrepareRequest, [copy.buffer]);
		const request = Promise.withResolvers<PreparedImage | undefined>();
		this.#pending.set(id, request);
		if (this.#idle !== undefined) clearTimeout(this.#idle);
		this.#idle = undefined;
		// A pending image keeps the process alive, as one prepared on the calling thread would.
		this.#worker.ref();
		return request.promise;
	}

	#settled(): void {
		if (this.#pending.size > 0) return;
		this.#worker.unref();
		this.#idle = setTimeout(() => {
			this.#exit();
			void this.#worker.terminate();
		}, this.#idleMs);
		this.#idle.unref();
	}

	#exit(): void {
		if (this.#idle !== undefined) clearTimeout(this.#idle);
		this.#idle = undefined;
		this.#onExit(this);
	}
}
