// Tests of `read` on images with each image processor (Photon, pi-images): what it sends as it is, converts, shrinks
// or re-encodes to fit the model's limits, and what it reports.

import { createCodingTools } from "@earendil-works/pi-durable/tools";
import { beforeAll, describe, expect, it } from "vitest";
import { DEFAULT_IMAGE_LIMITS, type ImageProcessor, toBase64 } from "../src/tools/image-processor.ts";
import type { createReadTool } from "../src/tools/read.ts";
import { bmp, decodedImage, encode, gif, initPhoton, noisyPng, withOrientation } from "./image-fixtures.ts";
import { PROCESSORS } from "./image-processors.ts";
import { messages, onlyImage, read } from "./tools-images-support.ts";

// Fixtures are built with Photon here.
beforeAll(() => initPhoton());

describe.each(PROCESSORS)("read of images, with the $name image processor", ({ create }) => {
	let images: ImageProcessor;

	beforeAll(async () => {
		images = await create();
	});

	it("passes an image that needs no change through untouched", async () => {
		const png = encode(8, 6, "png");
		const result = await read("a.png", png, { images });
		expect(result.output).toEqual([{ type: "image", data: toBase64(png), mimeType: "image/png" }]);
		expect(onlyImage(await read("a.gif", gif(), { images })).mimeType).toBe("image/gif");
	});

	it("scales an image down to the maximum size, and says how to map coordinates back", async () => {
		const result = await read("wide.png", encode(4000, 1000, "png"), { images });
		const block = onlyImage(result);
		expect(decodedImage(block.data)).toMatchObject({ width: 2000, height: 500 });
		expect(messages(result)).toEqual([
			`Read image file wide.png [${block.mimeType}]. Resized from 4000x1000 to 2000x500. Multiply coordinates by 2.00 to map them to the original.`,
		]);
	});

	// Multiple full-image encodes can exceed Vitest's 5s default on shared CI runners.
	it("re-encodes a PNG too large for the byte limit as JPEG at its size, and shrinks it when that is not enough", async () => {
		const result = await read("big.png", noisyPng(1100, 1100), { images });
		const jpeg = onlyImage(result);
		expect(jpeg.mimeType).toBe("image/jpeg");
		expect(messages(result)).toEqual([
			"Read image file big.png [image/jpeg]. Converted from image/png to image/jpeg.",
		]);
		expect(jpeg.data.length).toBeLessThanOrEqual(DEFAULT_IMAGE_LIMITS.maxBytes);
		expect(decodedImage(jpeg.data)).toMatchObject({ width: 1100, height: 1100 });
		const tight = { ...DEFAULT_IMAGE_LIMITS, maxBytes: 200_000 };
		const shrunk = await images.prepare(noisyPng(2000, 2000), "image/png", tight);
		expect(shrunk!.data.length).toBeLessThanOrEqual(tight.maxBytes);
		expect(shrunk!.resized?.from).toEqual({ width: 2000, height: 2000 });
		expect(shrunk!.resized!.to.width).toBeLessThan(2000);
	});

	it("keeps at least one pixel on each side of an extreme aspect ratio", async () => {
		const result = await images.prepare(encode(6000, 2, "png"), "image/png", DEFAULT_IMAGE_LIMITS);
		expect(result?.resized).toEqual({ from: { width: 6000, height: 2 }, to: { width: 2000, height: 1 } });
	});

	it("gives up when not even one pixel fits the byte limit", async () => {
		const limits = { ...DEFAULT_IMAGE_LIMITS, maxBytes: 8 };
		expect(await images.prepare(encode(4, 4, "png"), "image/png", limits)).toBeUndefined();
	});

	it("keeps a JPEG that must be re-encoded a JPEG", async () => {
		const result = await images.prepare(
			withOrientation(encode(40, 30, "jpeg"), 3),
			"image/jpeg",
			DEFAULT_IMAGE_LIMITS,
		);
		expect(result?.mimeType).toBe("image/jpeg");
	});

	it("returns bytes unchanged only under the type they are: a BMP declared WebP becomes PNG", async () => {
		// Both processors returned such bytes unchanged under the declared type before; providers reject them.
		const prepared = await images.prepare(bmp(4, 4), "image/webp", DEFAULT_IMAGE_LIMITS);
		expect(prepared).toMatchObject({ mimeType: "image/png", convertedFrom: "image/webp" });
		// A JPEG declared PNG is re-encoded: as PNG, the declared type, first in the loop, and truly PNG now.
		const declaredPng = await images.prepare(encode(8, 6, "jpeg"), "image/png", DEFAULT_IMAGE_LIMITS);
		expect(declaredPng?.mimeType).toBe("image/png");
		expect([...Buffer.from(declaredPng!.data, "base64").subarray(0, 4)]).toEqual([0x89, 0x50, 0x4e, 0x47]);
	});

	it("converts a format providers do not take inline to PNG", async () => {
		const result = await read("a.bmp", bmp(4, 4), { images });
		expect(result.output).toMatchObject([{ type: "image", mimeType: "image/png" }]);
		expect(messages(result)).toEqual(["Read image file a.bmp [image/png]. Converted from image/bmp to image/png."]);
	});

	it("reports bytes it cannot decode as an error", async () => {
		const broken = new Uint8Array([...encode(4, 4, "png").subarray(0, 40)]);
		const result = await read("broken.png", broken, { images });
		expect(result).toMatchObject({ output: [], isError: true });
		expect(messages(result)).toEqual(["broken.png is an image (image/png) that cannot be prepared for the model"]);
	});

	it("is what createCodingTools({ images }) gives read", async () => {
		const tool = createCodingTools({ images }).tools?.find((candidate) => candidate.name === "read");
		const result = await read("b.bmp", bmp(4, 4), { tool: tool as ReturnType<typeof createReadTool> });
		expect(result.output).toMatchObject([{ type: "image", mimeType: "image/png" }]);
	});
});
