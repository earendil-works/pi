// An image's size from the header of its base64 data (`image-size.ts`): PNG, GIF, WebP (lossy, lossless, extended) and
// JPEG (its frame header after long metadata), and none for an unknown format or a cut header.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { imageSize } from "../image-size.ts";

const b64 = (bytes: Buffer) => bytes.toString("base64");

describe("an image's size from its header", () => {
	it("reads a PNG's, a GIF's and each WebP's", () => {
		const png = Buffer.alloc(32);
		Buffer.from([0x89, 0x50, 0x4e, 0x47]).copy(png);
		png.writeUInt32BE(1280, 16);
		png.writeUInt32BE(720, 20);
		assert.deepEqual(imageSize(b64(png), "image/png"), { width: 1280, height: 720 });
		const gif = Buffer.alloc(16);
		gif.write("GIF89a");
		gif.writeUInt16LE(300, 6);
		gif.writeUInt16LE(200, 8);
		assert.deepEqual(imageSize(b64(gif), "image/gif"), { width: 300, height: 200 });
		const webp = (chunk: string, fill: (bytes: Buffer) => void) => {
			const bytes = Buffer.alloc(40);
			bytes.write("RIFF");
			bytes.write("WEBP", 8);
			bytes.write(chunk, 12);
			fill(bytes);
			return imageSize(b64(bytes), "image/webp");
		};
		assert.deepEqual(
			webp("VP8 ", (bytes) => {
				bytes.writeUInt16LE(640, 26);
				bytes.writeUInt16LE(480, 28);
			}),
			{ width: 640, height: 480 },
		);
		assert.deepEqual(
			webp("VP8L", (bytes) => bytes.writeUInt32LE((640 - 1) | ((480 - 1) << 14), 21)),
			{ width: 640, height: 480 },
		);
		assert.deepEqual(
			webp("VP8X", (bytes) => {
				bytes.writeUIntLE(4000 - 1, 24, 3);
				bytes.writeUIntLE(3000 - 1, 27, 3);
			}),
			{ width: 4000, height: 3000 },
		);
	});

	// Ramiz's 0aadb2233 (p3): a phone's upright photo is stored turned, with an EXIF orientation saying so.
	it("swaps a JPEG's width and height for an EXIF orientation that turns it, in either byte order", () => {
		const jpeg = (orientation: number, little: boolean) => {
			const exif = Buffer.alloc(6 + 8 + 2 + 12);
			exif.write("Exif\0\0");
			const tiff = 6;
			exif.write(little ? "II" : "MM", tiff);
			const u16 = (value: number, at: number) =>
				little ? exif.writeUInt16LE(value, at) : exif.writeUInt16BE(value, at);
			const u32 = (value: number, at: number) =>
				little ? exif.writeUInt32LE(value, at) : exif.writeUInt32BE(value, at);
			u16(42, tiff + 2);
			u32(8, tiff + 4);
			u16(1, tiff + 8);
			u16(0x0112, tiff + 10);
			u16(3, tiff + 12);
			u32(1, tiff + 14);
			u16(orientation, tiff + 18);
			const app1 = Buffer.alloc(4);
			app1.writeUInt16BE(0xffe1, 0);
			app1.writeUInt16BE(exif.length + 2, 2);
			const frame = Buffer.from([0xff, 0xc0, 0, 17, 8, 0x02, 0xd0, 0x05, 0x00, 3]);
			return b64(Buffer.concat([Buffer.from([0xff, 0xd8]), app1, exif, frame, Buffer.alloc(20)]));
		};
		assert.deepEqual(imageSize(jpeg(6, true), "image/jpeg"), { width: 720, height: 1280 });
		assert.deepEqual(imageSize(jpeg(8, false), "image/jpeg"), { width: 720, height: 1280 });
		assert.deepEqual(imageSize(jpeg(1, true), "image/jpeg"), { width: 1280, height: 720 });
	});

	// Astra, round 2 recheck: fill bytes (0xFF) before a marker are legal; the reader lost the size on them.
	it("skips fill bytes before a JPEG marker", () => {
		const frame = Buffer.from([0xff, 0xff, 0xff, 0xc0, 0, 17, 8, 0x02, 0xd0, 0x05, 0x00, 3]);
		const app0 = Buffer.from([0xff, 0xff, 0xe0, 0, 4, 0, 0]);
		const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8]), app0, frame, Buffer.alloc(20)]);
		assert.deepEqual(imageSize(b64(jpeg), "image/jpeg"), { width: 1280, height: 720 });
	});

	it("finds a JPEG's frame header after 100 KB of metadata", () => {
		const metadata = Buffer.alloc(100_004);
		metadata.writeUInt16BE(0xffe1, 0);
		// Segments of at most 65,535 bytes: two of them.
		metadata.writeUInt16BE(60_000, 2);
		metadata.writeUInt16BE(0xffe1, 60_002);
		metadata.writeUInt16BE(100_004 - 60_004, 60_004);
		const frame = Buffer.from([0xff, 0xc0, 0, 17, 8, 0x02, 0xd0, 0x05, 0x00, 3]);
		const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8]), metadata, frame, Buffer.alloc(20)]);
		assert.deepEqual(imageSize(b64(jpeg), "image/jpeg"), { width: 1280, height: 720 });
	});

	it("answers none for an unknown format and a cut header", () => {
		assert.equal(imageSize(b64(Buffer.alloc(64)), "image/svg+xml"), undefined);
		assert.equal(imageSize(b64(Buffer.alloc(10)), "image/png"), undefined);
		assert.equal(imageSize(b64(Buffer.from([0xff, 0xd8, 0xff, 0xe1, 0, 4])), "image/jpeg"), undefined);
		// Page audit round 2 (sessions-subagents-1 M7): data that is no base64 threw, failing the whole view's mapping.
		assert.equal(imageSize("not base64 at all!", "image/png"), undefined);
	});
});
