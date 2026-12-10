// Both image processors in workerd, as a Worker built with Wrangler loads them: Photon's and pi-images' WebAssembly
// imported as compiled modules (`/images/cloudflare`, `/images/pi-images/cloudflare`). Fixtures are encoded with
// Photon, here in workerd too.
import { initSync, PhotonImage } from "@silvia-odwyer/photon/photon_rs.js";
import photonWasm from "@silvia-odwyer/photon/photon_rs_bg.wasm";
import { runInDurableObject } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { createCloudflarePhotonImages } from "../src/images/cloudflare.ts";
import { createCloudflarePiImages } from "../src/images/pi-images/cloudflare.ts";
import { DEFAULT_IMAGE_LIMITS, type ImageProcessor, toBase64 } from "../src/tools/image-processor.ts";

/** A `width` by `height` gradient, encoded by Photon. */
function encoded(width: number, height: number, format: "png" | "jpeg"): Uint8Array {
	initSync({ module: photonWasm });
	const rgba = new Uint8Array(width * height * 4);
	for (let index = 0; index < width * height; index++) {
		rgba.set([(index % width) % 256, Math.floor(index / width) % 256, 128, 255], index * 4);
	}
	const image = new PhotonImage(rgba, width, height);
	try {
		return format === "png" ? image.get_bytes() : image.get_bytes_jpeg(90);
	} finally {
		image.free();
	}
}

describe.each([
	{ name: "Photon", create: createCloudflarePhotonImages },
	{ name: "pi-images", create: createCloudflarePiImages },
])("the $name processor in workerd", ({ create }) => {
	it("returns a small image as it is, and fits a large one", async () => {
		const images = create();
		const small = encoded(40, 30, "png");
		expect(await images.prepare(small, "image/png", DEFAULT_IMAGE_LIMITS)).toEqual({
			data: toBase64(small),
			mimeType: "image/png",
		});
		const large = await images.prepare(encoded(3000, 1000, "jpeg"), "image/jpeg", DEFAULT_IMAGE_LIMITS);
		expect(large).toMatchObject({
			mimeType: "image/jpeg",
			resized: { from: { width: 3000, height: 1000 }, to: { width: 2000, height: 667 } },
		});
	});

	it("refuses bytes it cannot decode", async () => {
		expect(await create().prepare(new Uint8Array([1, 2, 3]), "image/png", DEFAULT_IMAGE_LIMITS)).toBeUndefined();
	});
});

describe("the pi-images processor in a Durable Object", () => {
	it("fits a 12-megapixel JPEG, and drops its instance at the next macrotask after each image", async () => {
		const photo = new Uint8Array(await (await env.PHOTO.fetch("http://photo/")).arrayBuffer());
		const instantiate = WebAssembly.instantiate;
		let instances = 0;
		WebAssembly.instantiate = ((...args: Parameters<typeof instantiate>) => {
			instances++;
			return instantiate(...args);
		}) as typeof instantiate;
		const stub = env.SESSIONS.get(env.SESSIONS.newUniqueId());
		let images: ImageProcessor | undefined;
		try {
			// Two requests to one object, as two tool calls: the processor lives on the object between them.
			for (const expected of [1, 2]) {
				const prepared = await runInDurableObject(stub, async () => {
					images ??= createCloudflarePiImages();
					return images.prepare(photo, "image/jpeg", DEFAULT_IMAGE_LIMITS);
				});
				expect(prepared).toMatchObject({
					mimeType: "image/jpeg",
					resized: { from: { width: 4000, height: 3000 }, to: { width: 2000, height: 1500 } },
				});
				expect(instances).toBe(expected);
				await new Promise((resolve) => setTimeout(resolve, 10));
			}
		} finally {
			WebAssembly.instantiate = instantiate;
		}
	});
});
