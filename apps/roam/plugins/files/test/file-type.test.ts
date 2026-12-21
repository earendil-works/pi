// What a file is by its name (`file-type.ts`): its extension, lower case, none for a name without one or a hidden file
// named like an extension; media: pictures, sounds and videos by extension, in any case, each with its MIME type (SVG
// and other files none), each kind's extensions listed; pages: HTML; every known extension's MIME type from the same
// table, SVG's named but no medium's.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { extensionOf, isPage, KNOWN_TYPES, mediaExtensions, mediaOf, PAGE_EXTENSIONS } from "../file-type.ts";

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

	it("lists each kind's extensions", () => {
		assert.ok(mediaExtensions("image").includes("png"));
		assert.ok(mediaExtensions("audio").includes("wav"));
		assert.ok(mediaExtensions("video").includes("webm"));
		assert.equal(mediaExtensions("image").includes("mp3"), false);
	});

	it("reads a hidden file named like an extension as having none", () => {
		assert.equal(mediaOf(".png"), undefined);
		assert.deepEqual(mediaOf(".hidden.png"), { kind: "image", type: "image/png" });
	});
});

describe("extensionOf", () => {
	it("is the name's last extension, lower case, none without one", () => {
		assert.equal(extensionOf("Report.PDF"), "pdf");
		assert.equal(extensionOf("a.b.tar.gz"), "gz");
		assert.equal(extensionOf("Makefile"), undefined);
		assert.equal(extensionOf(".env"), undefined);
		assert.equal(extensionOf(".hidden.md"), "md");
	});
});

describe("isPage", () => {
	it("is HTML by its extension, in any case", () => {
		assert.equal(isPage("index.html"), true);
		assert.equal(isPage("OLD.HTM"), true);
		assert.equal(isPage("page.xhtml"), false);
		assert.equal(isPage("notes.txt"), false);
		assert.equal(isPage("html"), false);
	});
});

describe("the known types", () => {
	it("name every known extension once, media and pages among them, from the one table", () => {
		const named = new Map(KNOWN_TYPES.map(({ extension, type }) => [extension, type]));
		assert.equal(named.size, KNOWN_TYPES.length, "each extension once");
		assert.equal(named.get("png"), mediaOf("a.png")?.type);
		assert.equal(named.get("html"), "text/html");
		assert.deepEqual(PAGE_EXTENSIONS, ["html", "htm"]);
		assert.equal(named.get("md"), "text/markdown");
		assert.equal(named.get("svg"), "image/svg+xml", "named, though no medium");
	});
});
