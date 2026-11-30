// The Node thread host every processor's `/node` entry shares (src/images/thread.ts). Its work in a thread, the
// results equal to the calling thread's, and a new worker after the idle one exited are run with both processors in
// tools-images.test.ts; this file covers the fallback.
import { describe, expect, it } from "vitest";
import { threadedImages } from "../src/images/thread.ts";
import { DEFAULT_IMAGE_LIMITS, type ImageProcessor } from "../src/tools/image-processor.ts";

describe("threadedImages", () => {
	it("prepares on the calling thread when no worker can start, and stays there", async () => {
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
		expect(await images.prepare(new Uint8Array(1), "image/png", DEFAULT_IMAGE_LIMITS)).toEqual({
			data: "",
			mimeType: "image/png",
		});
		await images.prepare(new Uint8Array(1), "image/gif", DEFAULT_IMAGE_LIMITS);
		expect(prepared).toEqual(["image/png", "image/gif"]);
		expect(made).toBe(1);
	});
});
