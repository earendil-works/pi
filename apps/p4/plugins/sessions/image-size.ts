// An image's size in pixels from the header of its base64 data (PNG, GIF, WebP, JPEG), so the page lays out an image
// reference before its bytes load (the list's estimate for an image is exact). Decodes the base64 a chunk at a time and
// stops at the size: a PNG's, GIF's and WebP's are in their first bytes; a JPEG's frame header follows its metadata
// segments, which are skipped by their lengths, its width and height swapped for an EXIF orientation that turns it (a
// phone's upright photo; Ramiz's 0aadb2233 in p3, `image-size.ts`).

/** Bytes decoded at first. */
const CHUNK = 16_384;

/** `data`'s size in pixels when its header says it, else `undefined` (an unknown format, a broken header). */
export function imageSize(data: string, mimeType: string): { width: number; height: number } | undefined {
	const bytes = new Prefix(data);
	switch (mimeType) {
		case "image/png":
			return bytes.at(23) === undefined ? undefined : { width: bytes.u32(16), height: bytes.u32(20) };
		case "image/gif":
			return bytes.at(9) === undefined ? undefined : { width: bytes.u16le(6), height: bytes.u16le(8) };
		case "image/webp":
			return webpSize(bytes);
		case "image/jpeg":
			return jpegSize(bytes);
		default:
			return undefined;
	}
}

/** A WebP's size: its first chunk's (`VP8 `, `VP8L` or `VP8X`). */
function webpSize(bytes: Prefix): { width: number; height: number } | undefined {
	if (bytes.at(29) === undefined) return undefined;
	const chunk = String.fromCharCode(bytes.at(12)!, bytes.at(13)!, bytes.at(14)!, bytes.at(15)!);
	switch (chunk) {
		case "VP8 ":
			return { width: bytes.u16le(26) & 0x3fff, height: bytes.u16le(28) & 0x3fff };
		case "VP8L": {
			const bits = bytes.at(21)! | (bytes.at(22)! << 8) | (bytes.at(23)! << 16) | (bytes.at(24)! << 24);
			return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
		}
		case "VP8X":
			return { width: bytes.u24le(24) + 1, height: bytes.u24le(27) + 1 };
		default:
			return undefined;
	}
}

/**
 * A JPEG's size: its first start-of-frame segment's, the segments before it skipped by their lengths; width and height
 * swapped when an EXIF orientation of 5 to 8 turns it.
 */
function jpegSize(bytes: Prefix): { width: number; height: number } | undefined {
	if (bytes.at(0) !== 0xff || bytes.at(1) !== 0xd8) return undefined;
	let offset = 2;
	let turned = false;
	for (;;) {
		if (bytes.at(offset) !== 0xff) return undefined;
		// A marker may be preceded by fill bytes (0xFF; Ramiz's p3 reader skips them too).
		while (bytes.at(offset + 1) === 0xff) offset++;
		if (bytes.at(offset + 8) === undefined) return undefined;
		const marker = bytes.at(offset + 1)!;
		const length = bytes.u16(offset + 2);
		// APP1 is EXIF or XMP, often both with EXIF first: `!turned` keeps a later XMP segment from resetting the turn.
		if (marker === 0xe1 && !turned) turned = exifTurned(bytes, offset + 4, offset + 2 + length);
		// SOF0 to SOF15, without DHT (C4), JPG (C8) and DAC (CC), which share the range.
		if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
			const width = bytes.u16(offset + 7);
			const height = bytes.u16(offset + 5);
			return turned ? { width: height, height: width } : { width, height };
		}
		offset += 2 + length;
	}
}

/** Whether the APP1 segment from `start` to `end` is EXIF whose orientation (tag 0x112) turns the picture. */
function exifTurned(bytes: Prefix, start: number, end: number): boolean {
	// "Exif\0\0", then a TIFF header: its byte order, 42, and the first directory's offset.
	if (end - start < 14 || bytes.at(start + 13) === undefined || bytes.u32(start) !== 0x45786966) return false;
	const tiff = start + 6;
	const little = bytes.u16(tiff) === 0x4949;
	const u16 = (index: number) => (little ? bytes.u16le(index) : bytes.u16(index));
	const u32 = (index: number) => (little ? bytes.u32le(index) : bytes.u32(index));
	const directory = tiff + u32(tiff + 4);
	if (directory + 2 > end || bytes.at(directory + 1) === undefined) return false;
	const count = u16(directory);
	for (let index = 0; index < count; index++) {
		const entry = directory + 2 + index * 12;
		if (entry + 12 > end || bytes.at(entry + 11) === undefined) return false;
		if (u16(entry) === 0x0112) {
			const orientation = u16(entry + 8);
			return orientation >= 5 && orientation <= 8;
		}
	}
	return false;
}

/** The bytes of base64 `data`, decoded as far as they are read. */
class Prefix {
	readonly #data: string;
	#bytes = new Uint8Array(0);
	/** The base64 characters decoded so far (whole quads). */
	#chars = 0;

	constructor(data: string) {
		this.#data = data;
	}

	/** The byte at `index`, or `undefined` past the data's end. */
	at(index: number): number | undefined {
		while (index >= this.#bytes.length) {
			if (this.#chars >= this.#data.length) return undefined;
			// Twice as far each step, so a JPEG's long metadata costs one pass, not one per chunk.
			const end = Math.ceil(Math.max(index + 1, this.#bytes.length * 2, CHUNK) / 3) * 4;
			const more = decode(this.#data.slice(this.#chars, end));
			this.#chars = Math.min(end, this.#data.length);
			const grown = new Uint8Array(this.#bytes.length + more.length);
			grown.set(this.#bytes);
			grown.set(more, this.#bytes.length);
			this.#bytes = grown;
			if (more.length === 0) return undefined;
		}
		return this.#bytes[index];
	}

	u16(index: number): number {
		return (this.at(index)! << 8) | this.at(index + 1)!;
	}

	u16le(index: number): number {
		return this.at(index)! | (this.at(index + 1)! << 8);
	}

	u24le(index: number): number {
		return this.at(index)! | (this.at(index + 1)! << 8) | (this.at(index + 2)! << 16);
	}

	u32le(index: number): number {
		return this.u16le(index) + this.u16le(index + 2) * 0x10000;
	}

	u32(index: number): number {
		return (
			((this.at(index)! << 24) >>> 0) +
			(this.at(index + 1)! << 16) +
			(this.at(index + 2)! << 8) +
			this.at(index + 3)!
		);
	}
}

/** The bytes of base64 text `text`; none when it is no base64 (an image's data as a model or a person sent it). */
function decode(text: string): Uint8Array {
	let binary: string;
	try {
		binary = atob(text);
	} catch {
		// `atob` refuses a character outside base64: the size is unknown, as for a broken header.
		return new Uint8Array();
	}
	return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}
