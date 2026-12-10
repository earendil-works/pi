// Which files the Files pane shows as pictures (`file-type.ts`): raster types by extension, in any case; SVG, other
// files, names without an extension and hidden files named like an extension are none.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { imageType } from "../file-type.ts";

describe("imageType", () => {
	it("types raster pictures by their extension, in any case", () => {
		assert.equal(imageType("shot.png"), "image/png");
		assert.equal(imageType("Photo.JPG"), "image/jpeg");
		assert.equal(imageType("a.b.jpeg"), "image/jpeg");
		assert.equal(imageType("loop.gif"), "image/gif");
		assert.equal(imageType("hero.webp"), "image/webp");
		assert.equal(imageType("hero.avif"), "image/avif");
	});

	it("leaves out SVG, other files and names without an extension", () => {
		assert.equal(imageType("logo.svg"), undefined);
		assert.equal(imageType("notes.txt"), undefined);
		assert.equal(imageType("Makefile"), undefined);
		assert.equal(imageType("png"), undefined);
		assert.equal(imageType("shot.png.txt"), undefined);
	});

	it("reads a hidden file named like an extension as having none", () => {
		assert.equal(imageType(".png"), undefined);
		assert.equal(imageType(".hidden.png"), "image/png");
	});
});
