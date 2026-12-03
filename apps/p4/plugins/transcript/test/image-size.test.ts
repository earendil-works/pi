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
	});
});
