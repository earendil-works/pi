// The package declares only `module`, which bundlers use but Node does not: import the file itself.
import {
	fliph,
	flipv,
	initSync,
	PhotonImage,
	resize,
	SamplingFilter,
	type SyncInitInput,
} from "@silvia-odwyer/photon/photon_rs.js";
import type { ImageLimits, ImageProcessor, PreparedImage } from "../tools/image-processor.ts";
import { toBase64 } from "../tools/image-processor.ts";
import { encodeToFit, fittedSize, type ImageEncoder, type ImageSize, mayReturnAsIs, withinLimits } from "./encode.ts";
import { exifOrientation } from "./exif.ts";

/**
 * An `ImageProcessor` on Photon (Rust compiled to WebAssembly), for `createCodingTools({ images })`. `wasm` is
 * Photon's `photon_rs_bg.wasm` as bytes or as a compiled module: `@earendil-works/pi-durable/images/node` reads it from
 * the installed package, `@earendil-works/pi-durable/images/cloudflare` imports it as a Workers module. Elsewhere, such
 * as a browser, fetch the file and pass its bytes. Photon loads once per process; later calls reuse the first `wasm`.
 *
 * An image already upright, in a format providers take inline that its bytes are, and within the limits is returned as
 * it is, once it decodes. Otherwise it is turned upright by its EXIF orientation, scaled to the maximum width and
 * height, and encoded as PNG or JPEG at falling qualities (JPEG first for JPEG sources), then at smaller dimensions,
 * 3/4 at a time, until the base64 fits. Formats providers do not take inline (BMP) become PNG.
 *
 * The work runs on the calling thread: about a second and a half for a 12-megapixel photo. Decoding takes the image's
 * RGBA size in WebAssembly memory, which does not shrink again; leave the processor out on memory-constrained hosts.
 */
export function createPhotonImages(wasm: SyncInitInput): ImageProcessor {
	initSync({ module: wasm });
	return { prepare: async (bytes, mimeType, limits) => prepare(bytes, mimeType, limits) };
}

function prepare(bytes: Uint8Array, mimeType: string, limits: ImageLimits): PreparedImage | undefined {
	const orientation = exifOrientation(bytes);
	let image: PhotonImage | undefined;
	let encoder: PhotonEncoder | undefined;
	try {
		// Decoded even when it is returned as it is: a damaged file is an error, not an image the provider rejects.
		image = PhotonImage.new_from_byteslice(bytes);
		const stored = { width: image.get_width(), height: image.get_height() };
		if (mayReturnAsIs(bytes, mimeType, orientation, limits) && withinLimits(stored, limits)) {
			return { data: toBase64(bytes), mimeType };
		}
		if (orientation >= 5) {
			const upright = transposed(image, orientation);
			// Freed first, so the upright copy reuses its WebAssembly memory.
			image.free();
			image = undefined;
			image = new PhotonImage(upright.pixels, upright.width, upright.height);
		} else if (orientation !== 1) {
			if (orientation !== 4) fliph(image);
			if (orientation !== 2) flipv(image);
		}
		const from = { width: image.get_width(), height: image.get_height() };
		const first = fittedSize(from, limits);
		encoder = new PhotonEncoder(image, first);
		return encodeToFit(encoder, from, first, mimeType, limits.maxBytes);
	} catch {
		// Photon throws for bytes it cannot decode.
		return undefined;
	} finally {
		encoder?.free();
		image?.free();
	}
}

/**
 * The RGBA pixels of `image` turned upright for EXIF `orientation` 5 to 8, the orientations that swap width and
 * height. Photon's own `rotate` drops pixels at right angles, so the pixels are moved here.
 */
function transposed(
	image: PhotonImage,
	orientation: number,
): { readonly pixels: Uint8Array; readonly width: number; readonly height: number } {
	const width = image.get_width();
	const height = image.get_height();
	const source = image.get_raw_pixels();
	const pixels = new Uint8Array(source.length);
	for (let y = 0; y < height; y++) {
		for (let x = 0; x < width; x++) {
			// Where (x, y) lands in the upright image, which is `height` wide.
			const outX = orientation === 5 || orientation === 8 ? y : height - 1 - y;
			const outY = orientation === 5 || orientation === 6 ? x : width - 1 - x;
			pixels.set(source.subarray((y * width + x) * 4, (y * width + x) * 4 + 4), (outY * height + outX) * 4);
		}
	}
	return { pixels, width: height, height: width };
}

/** The upright image resized from the original with Lanczos3: to the fitted size, then to each size the loop asks for. */
class PhotonEncoder implements ImageEncoder {
	readonly #image: PhotonImage;
	/** The resized copy, when the size differs from the original's. */
	#scaled: PhotonImage | undefined;

	constructor(image: PhotonImage, size: ImageSize) {
		this.#image = image;
		this.shrink(size);
	}

	shrink(size: ImageSize): void {
		this.free();
		const same = size.width === this.#image.get_width() && size.height === this.#image.get_height();
		if (!same) this.#scaled = resize(this.#image, size.width, size.height, SamplingFilter.Lanczos3);
	}

	png(): Uint8Array {
		return (this.#scaled ?? this.#image).get_bytes();
	}

	jpeg(quality: number): Uint8Array {
		return (this.#scaled ?? this.#image).get_bytes_jpeg(quality);
	}

	/** Frees the resized copy. */
	free(): void {
		this.#scaled?.free();
		this.#scaled = undefined;
	}
}
