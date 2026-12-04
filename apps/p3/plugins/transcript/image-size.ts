// A picture's size read from the header of its inline data (PNG, GIF, WebP, JPEG with its EXIF orientation), so a
// lone picture in a message has its shape before it loads and its row does not grow under the reader. Pictures come
// as pi-ai's `ImageContent`, which has no size.

/** A picture's size in pixels, as it is shown (a JPEG's EXIF rotation applied). */
export type ImageSize = { readonly width: number; readonly height: number };

/** The sizes read, by image object: a message's images keep their identity as long as its entry does. */
const sizes = new WeakMap<object, ImageSize | null>();

/** An inline picture's size; `undefined` for a format it does not read or data that is not a picture. */
export function imageSize(image: { readonly data: string }): ImageSize | undefined {
	let size = sizes.get(image);
	if (size === undefined) {
		size = readSize(image.data) ?? null;
		sizes.set(image, size);
	}
	return size ?? undefined;
}

/** Bytes of a JPEG read to reach its frame header past EXIF and ICC data; a frame header further in gives no size. */
const JPEG_HEAD = 64 * 1024;

/** The size in the header of base64 `data`. */
function readSize(data: string): ImageSize | undefined {
	// 30 bytes hold the size of a PNG, a GIF and a WebP; a JPEG's comes after its other headers.
	const head = decode(data, 30);
	if (head === undefined || head.length < 30) return undefined;
	const view = new DataView(head.buffer);
	if (view.getUint16(0) === 0xffd8) {
		const bytes = decode(data, JPEG_HEAD);
		return bytes === undefined ? undefined : jpegSize(bytes);
	}
	// "\x89PNG", "GIF8", "RIFF" with "WEBP" at 8.
	if (view.getUint32(0) === 0x89504e47) return { width: view.getUint32(16), height: view.getUint32(20) };
	if (view.getUint32(0) === 0x47494638) return { width: view.getUint16(6, true), height: view.getUint16(8, true) };
	if (view.getUint32(0) === 0x52494646 && view.getUint32(8) === 0x57454250) return webpSize(view);
	return undefined;
}

/**
 * The first `count` bytes of base64 `data`, decoded by hand (`Uint8Array.fromBase64` is not in every supported
 * browser yet); `undefined` where it is not base64. A trust boundary: the data is whatever a tool or a person sent.
 */
function decode(data: string, count: number): Uint8Array<ArrayBuffer> | undefined {
	let text: string;
	try {
		text = atob(data.slice(0, Math.ceil(count / 3) * 4));
	} catch {
		return undefined;
	}
	const bytes = new Uint8Array(text.length);
	for (let index = 0; index < text.length; index++) bytes[index] = text.charCodeAt(index);
	return bytes;
}

/** A JPEG's frame size, its width and height swapped for an EXIF orientation of 5 to 8 (a phone's upright photo). */
function jpegSize(bytes: Uint8Array<ArrayBuffer>): ImageSize | undefined {
	const view = new DataView(bytes.buffer);
	let turned = false;
	for (let offset = 2; offset + 9 < bytes.length; ) {
		if (bytes[offset] !== 0xff) return undefined;
		// A marker may be preceded by fill bytes (0xFF).
		while (bytes[offset + 1] === 0xff) offset++;
		if (offset + 9 >= bytes.length) return undefined;
		const marker = bytes[offset + 1] ?? 0;
		const length = view.getUint16(offset + 2);
		// APP1 is EXIF or XMP, often both with EXIF first: `!turned` keeps a later XMP segment from resetting the EXIF turn.
		if (marker === 0xe1 && !turned) turned = exifTurned(view, offset + 4, length - 2);
		// A frame header: SOF0 to SOF15, without DHT (C4), JPG (C8) and DAC (CC).
		if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
			const width = view.getUint16(offset + 7);
			const height = view.getUint16(offset + 5);
			return turned ? { width: height, height: width } : { width, height };
		}
		offset += 2 + length;
	}
	return undefined;
}

/** Whether an APP1 segment (at `start`, `length` bytes) is EXIF whose orientation (tag 0x112) turns the picture. */
function exifTurned(view: DataView, start: number, length: number): boolean {
	const end = Math.min(start + length, view.byteLength);
	// "Exif\0\0", then a TIFF header: its byte order, 42, and the first directory's offset.
	if (end - start < 14 || view.getUint32(start) !== 0x45786966) return false;
	const tiff = start + 6;
	const little = view.getUint16(tiff) === 0x4949;
	const directory = tiff + view.getUint32(tiff + 4, little);
	if (directory + 2 > end) return false;
	const count = view.getUint16(directory, little);
	for (let index = 0; index < count; index++) {
		const entry = directory + 2 + index * 12;
		if (entry + 12 > end) return false;
		if (view.getUint16(entry, little) === 0x0112) {
			const orientation = view.getUint16(entry + 8, little);
			return orientation >= 5 && orientation <= 8;
		}
	}
	return false;
}

/** A WebP's size from its first chunk: lossy (`VP8 `), lossless (`VP8L`) or extended (`VP8X`). */
function webpSize(view: DataView): ImageSize | undefined {
	switch (view.getUint32(12)) {
		case 0x56503820:
			return { width: view.getUint16(26, true) & 0x3fff, height: view.getUint16(28, true) & 0x3fff };
		case 0x5650384c: {
			const bits = view.getUint32(21, true);
			return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
		}
		case 0x56503858:
			return { width: uint24(view, 24) + 1, height: uint24(view, 27) + 1 };
		default:
			return undefined;
	}
}

/** A little-endian 24-bit number at `offset`. */
function uint24(view: DataView, offset: number): number {
	return view.getUint8(offset) | (view.getUint8(offset + 1) << 8) | (view.getUint8(offset + 2) << 16);
}
