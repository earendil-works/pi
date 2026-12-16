// The Node thread host every processor's `/node` entry shares (src/images/thread.ts). Its work in a thread, the
// results equal to the calling thread's, the caller's bytes kept, and a new worker after the idle one exited are run
// with both processors in tools-images.test.ts; this file covers the fallback and the thread a burst gets.
import { once } from "node:events";
import { Worker } from "node:worker_threads";
import { afterEach, describe, expect, it } from "vitest";
import { threadedImages } from "../src/images/thread.ts";
import { DEFAULT_IMAGE_LIMITS, type ImageProcessor } from "../src/tools/image-processor.ts";

const terminate = Worker.prototype.terminate;
const postMessage = Worker.prototype.postMessage;

afterEach(() => {
	Worker.prototype.terminate = terminate;
	Worker.prototype.postMessage = postMessage;
});

const prepare = (images: ImageProcessor) => images.prepare(new Uint8Array(1), "image/png", DEFAULT_IMAGE_LIMITS);

describe("threadedImages", () => {
	it("prepares on the calling thread when no worker can start, with one processor for every waiting image", async () => {
		let made = 0;
		const prepared: string[] = [];
		const inProcess = async (): Promise<ImageProcessor> => {
			made++;
			return {
				prepare: async (_bytes, mimeType) => {
					prepared.push(mimeType);
					return { data: "", mimeType };
				},
			};
		};
		// No such worker file: the worker fails before it answers once.
		const images = threadedImages(new URL("./no-such-worker.js", import.meta.url), 1000, inProcess);
		// Three images wait for the worker at once; then one more.
		await Promise.all([prepare(images), prepare(images), prepare(images)]);
		expect(await images.prepare(new Uint8Array(1), "image/gif", DEFAULT_IMAGE_LIMITS)).toEqual({
			data: "",
			mimeType: "image/gif",
		});
		expect(prepared).toEqual(["image/png", "image/png", "image/png", "image/gif"]);
		expect(made).toBe(1);
	});

	it("leaves no request behind when an image cannot be posted, so the idle thread still exits", async () => {
		const images = threadedImages(new URL("./image-thread-id-worker.ts", import.meta.url), 20, async () => {
			throw new Error("a worker is required");
		});
		const first = (await prepare(images))!.data;
		// A function does not clone: posting this request throws.
		const unclonable = { ...DEFAULT_IMAGE_LIMITS, unclonable: () => {} } as unknown as typeof DEFAULT_IMAGE_LIMITS;
		await expect(images.prepare(new Uint8Array(1), "image/png", unclonable)).rejects.toThrow();
		// Had the request stayed pending, the thread would never go idle and the next image would reuse it.
		await new Promise((resolve) => setTimeout(resolve, 200));
		expect((await prepare(images))!.data).not.toBe(first);
	});

	it("lets a new thread whose first image cannot be sent exit after its idle time", async () => {
		let started: Worker | undefined;
		Worker.prototype.postMessage = function (this: Worker) {
			started = this;
			throw new Error("the image cannot be sent");
		};
		const images = threadedImages(new URL("./image-thread-id-worker.ts", import.meta.url), 25, async () => {
			throw new Error("a worker is required");
		});
		await expect(prepare(images)).rejects.toThrow("the image cannot be sent");
		Worker.prototype.postMessage = postMessage;
		// Ten idle times later the thread has exited: its threadId is -1 then.
		await new Promise((resolve) => setTimeout(resolve, 250));
		expect(started!.threadId).toBe(-1);
	});

	it("keeps the thread a new burst started while the idle one still terminated", async () => {
		// Idle long enough that the second thread still runs when the third request comes (20 ms was not, on a loaded
		// machine: a third thread answered it).
		const images = threadedImages(new URL("./image-thread-id-worker.ts", import.meta.url), 250, async () => {
			throw new Error("a worker is required");
		});
		const a = (await prepare(images))!.data;
		// The idle thread's termination is held until the next burst started its own thread. Other tests' threads
		// terminate as usual.
		const first = Promise.withResolvers<Worker>();
		const release = Promise.withResolvers<void>();
		Worker.prototype.terminate = function (this: Worker) {
			if (String(this.threadId) !== a) return terminate.call(this);
			first.resolve(this);
			return release.promise.then(() => terminate.call(this));
		};
		const idle = await first.promise;
		Worker.prototype.terminate = terminate;
		const exited = once(idle, "exit");
		const b = prepare(images);
		release.resolve();
		await exited;
		const c = (await prepare(images))!.data;
		// The second and third share the second thread: the first one's exit forgot only itself.
		expect([(await b)!.data, c]).toEqual([c, c]);
		expect(c).not.toBe(a);
	});
});
