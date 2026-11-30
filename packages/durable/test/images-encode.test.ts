// The policy every image processor shares (src/images/encode.ts): when an image goes back as it is, the size it is
// fitted to, and the encode loop, driven here by an encoder whose output size is a function of the image size.
import { beforeAll, describe, expect, it } from "vitest";
import {
	encodeToFit,
	fittedSize,
	type ImageEncoder,
	type ImageSize,
	mayReturnAsIs,
	withinLimits,
} from "../src/images/encode.ts";
import { base64Length, DEFAULT_IMAGE_LIMITS, fromBase64 } from "../src/tools/image-processor.ts";
import { bmp, encode, gif, initPhoton, noisyPng, webpWithOrientation } from "./image-fixtures.ts";

describe("returning an image as it is", () => {
	const limits = { maxWidth: 100, maxHeight: 50, maxBytes: 4000 };
	const samples = (): Record<string, Uint8Array> => ({
		"image/png": encode(4, 4, "png"),
		"image/jpeg": encode(4, 4, "jpeg"),
		"image/gif": gif(),
		"image/webp": webpWithOrientation(1, false),
	});

	beforeAll(() => {
		initPhoton();
	});

	it("may for an inline type its bytes are, upright, within the byte limit", () => {
		for (const [type, bytes] of Object.entries(samples())) expect(mayReturnAsIs(bytes, type, 1, limits)).toBe(true);
	});

	it("may not for a type providers do not take inline, a turned image, or base64 past the byte limit", () => {
		expect(mayReturnAsIs(bmp(4, 4), "image/bmp", 1, limits)).toBe(false);
		expect(mayReturnAsIs(encode(4, 4, "jpeg"), "image/jpeg", 6, limits)).toBe(false);
		expect(mayReturnAsIs(noisyPng(40, 40), "image/png", 1, limits)).toBe(false);
	});

	it("may not under a type its bytes are not: a BMP declared WebP, a PNG declared JPEG", () => {
		expect(mayReturnAsIs(bmp(4, 4), "image/webp", 1, limits)).toBe(false);
		expect(mayReturnAsIs(encode(4, 4, "png"), "image/jpeg", 1, limits)).toBe(false);
	});

	it("needs the size within the width and height", () => {
		expect(withinLimits({ width: 100, height: 50 }, limits)).toBe(true);
		expect(withinLimits({ width: 101, height: 50 }, limits)).toBe(false);
		expect(withinLimits({ width: 100, height: 51 }, limits)).toBe(false);
	});
});

describe("fittedSize", () => {
	it("fits within the width and height keeping the aspect, rounding half up", () => {
		expect(fittedSize({ width: 4000, height: 3000 }, DEFAULT_IMAGE_LIMITS)).toEqual({ width: 2000, height: 1500 });
		expect(fittedSize({ width: 3000, height: 4000 }, DEFAULT_IMAGE_LIMITS)).toEqual({ width: 1500, height: 2000 });
		expect(fittedSize({ width: 4, height: 3 }, { ...DEFAULT_IMAGE_LIMITS, maxWidth: 2 })).toEqual({
			width: 2,
			height: 2,
		});
		expect(fittedSize({ width: 3, height: 4 }, { ...DEFAULT_IMAGE_LIMITS, maxHeight: 2 })).toEqual({
			width: 2,
			height: 2,
		});
	});

	it("never enlarges, and keeps one pixel per side", () => {
		expect(fittedSize({ width: 300, height: 200 }, DEFAULT_IMAGE_LIMITS)).toEqual({ width: 300, height: 200 });
		expect(fittedSize({ width: 6000, height: 2 }, DEFAULT_IMAGE_LIMITS)).toEqual({ width: 2000, height: 1 });
	});
});

/** One call an encoder got. */
type Call =
	| { readonly kind: "shrink"; readonly size: ImageSize }
	| { readonly kind: "png" }
	| { readonly kind: "jpeg"; readonly quality: number };

/**
 * An encoder starting at `start`, whose PNG is `png` bytes per pixel and JPEG `jpeg(quality)` bytes per pixel
 * (`undefined`: it cannot encode), recording its calls; each encoding's first byte names it.
 */
function encoder(start: ImageSize, png: number | undefined, jpeg: (quality: number) => number | undefined) {
	const calls: Call[] = [];
	let size = start;
	const bytes = (perPixel: number | undefined, tag: number) =>
		perPixel === undefined ? undefined : new Uint8Array(Math.ceil(size.width * size.height * perPixel)).fill(tag);
	const images: ImageEncoder = {
		shrink: (next) => {
			calls.push({ kind: "shrink", size: next });
			size = next;
		},
		png: () => {
			calls.push({ kind: "png" });
			return bytes(png, 1);
		},
		jpeg: (quality) => {
			calls.push({ kind: "jpeg", quality });
			return bytes(jpeg(quality), quality);
		},
	};
	return { images, calls };
}

const FROM = { width: 400, height: 200 };

describe("encodeToFit", () => {
	it("tries PNG, then JPEG at 80, 70, 55 and 40, and takes the first whose base64 fits", () => {
		// JPEG at 55 is the first under the limit: 100x50 pixels at 0.1 byte each, 500 bytes, 668 of base64.
		const { images, calls } = encoder({ width: 100, height: 50 }, 1, (quality) => (quality > 55 ? 1 : 0.1));
		const prepared = encodeToFit(images, FROM, { width: 100, height: 50 }, "image/png", 700);
		// The encoder starts at the first size: no shrink to it.
		expect(calls).toEqual([
			{ kind: "png" },
			{ kind: "jpeg", quality: 80 },
			{ kind: "jpeg", quality: 70 },
			{ kind: "jpeg", quality: 55 },
		]);
		expect(prepared?.mimeType).toBe("image/jpeg");
		expect(fromBase64(prepared!.data)[0]).toBe(55);
		expect(prepared?.convertedFrom).toBe("image/png");
		expect(prepared?.resized).toEqual({ from: FROM, to: { width: 100, height: 50 } });
	});

	it("tries the JPEG qualities first for a JPEG source, PNG last", () => {
		const { images, calls } = encoder(FROM, 0.01, () => 1);
		// PNG at 0.01 byte per pixel is 800 bytes, 1,068 of base64.
		const prepared = encodeToFit(images, FROM, FROM, "image/jpeg", 1100);
		expect(calls.filter((call) => call.kind !== "shrink")).toEqual([
			{ kind: "jpeg", quality: 80 },
			{ kind: "jpeg", quality: 70 },
			{ kind: "jpeg", quality: 55 },
			{ kind: "jpeg", quality: 40 },
			{ kind: "png" },
		]);
		expect(prepared?.mimeType).toBe("image/png");
		expect(prepared?.convertedFrom).toBe("image/jpeg");
	});

	it("sets neither resized nor convertedFrom when the size and the format stay", () => {
		const { images } = encoder(FROM, 1, () => 1);
		expect(encodeToFit(images, FROM, FROM, "image/png", 1_000_000)).toEqual({
			data: expect.any(String),
			mimeType: "image/png",
		});
	});

	it("goes 3/4 smaller each round until an encoding fits, shrinking the encoder from its first size", () => {
		// Only JPEG at 40 fits, once at 149x74: 5,513 bytes at 0.5 per pixel, 7,352 of base64, against 7,500.
		const { images, calls } = encoder({ width: 266, height: 133 }, undefined, (quality) =>
			quality === 40 ? 0.5 : 10,
		);
		const prepared = encodeToFit(
			images,
			FROM,
			{ width: 266, height: 133 },
			"image/png",
			base64Length(150 * 75 * 0.5),
		);
		const sizes = calls.flatMap((call) => (call.kind === "shrink" ? [call.size] : []));
		expect(sizes).toEqual([
			{ width: 199, height: 99 },
			{ width: 149, height: 74 },
		]);
		expect(prepared?.resized).toEqual({ from: FROM, to: { width: 149, height: 74 } });
	});

	it("skips an encoding the encoder cannot make", () => {
		const { images } = encoder(FROM, undefined, (quality) => (quality === 70 ? 0.01 : undefined));
		expect(encodeToFit(images, FROM, FROM, "image/png", 1_000_000)?.mimeType).toBe("image/jpeg");
	});

	it("gives up after 1x1, keeping one pixel per side on the way", () => {
		const { images, calls } = encoder({ width: 8, height: 1 }, 1000, () => 1000);
		expect(encodeToFit(images, { width: 8, height: 1 }, { width: 8, height: 1 }, "image/png", 10)).toBeUndefined();
		const sizes = calls.flatMap((call) => (call.kind === "shrink" ? [call.size] : []));
		expect(sizes).toEqual([
			{ width: 6, height: 1 },
			{ width: 4, height: 1 },
			{ width: 3, height: 1 },
			{ width: 2, height: 1 },
			{ width: 1, height: 1 },
		]);
	});
});
