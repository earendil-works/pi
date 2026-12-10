// What the Files pane shows as media (`file-type.ts`): pictures, sounds and videos by extension, in any case, each
// with its MIME type; SVG, other files, names without an extension and hidden files named like an extension are none.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { mediaOf } from "../file-type.ts";

describe("mediaOf", () => {
	it("types pictures by their extension, in any case", () => {
		assert.deepEqual(mediaOf("shot.png"), { kind: "image", type: "image/png" });
		assert.deepEqual(mediaOf("Photo.JPG"), { kind: "image", type: "image/jpeg" });
		assert.deepEqual(mediaOf("a.b.jpeg"), { kind: "image", type: "image/jpeg" });
		assert.deepEqual(mediaOf("hero.avif"), { kind: "image", type: "image/avif" });
	});

	it("types sounds and videos by their extension", () => {
		assert.deepEqual(mediaOf("take.mp3"), { kind: "audio", type: "audio/mpeg" });
		assert.deepEqual(mediaOf("beep.WAV"), { kind: "audio", type: "audio/wav" });
		assert.deepEqual(mediaOf("call.opus"), { kind: "audio", type: "audio/ogg" });
		assert.deepEqual(mediaOf("demo.mp4"), { kind: "video", type: "video/mp4" });
		assert.deepEqual(mediaOf("screen.mov"), { kind: "video", type: "video/quicktime" });
		assert.deepEqual(mediaOf("clip.webm"), { kind: "video", type: "video/webm" });
	});

	it("leaves out SVG, other files and names without an extension", () => {
		assert.equal(mediaOf("logo.svg"), undefined);
		assert.equal(mediaOf("notes.txt"), undefined);
		assert.equal(mediaOf("Makefile"), undefined);
		assert.equal(mediaOf("png"), undefined);
		assert.equal(mediaOf("shot.png.txt"), undefined);
	});

	it("reads a hidden file named like an extension as having none", () => {
		assert.equal(mediaOf(".png"), undefined);
		assert.deepEqual(mediaOf(".hidden.png"), { kind: "image", type: "image/png" });
	});
});
