// What the debug view sends of stored values (`raw-json.ts`): plain JSON, functions and `undefined` left out, an
// image's bytes replaced by their size, everything else whole.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { rawJson } from "../raw-json.ts";

describe("raw JSON", () => {
	it("keeps data whole and leaves out functions and undefined", () => {
		const long = "x".repeat(100_000);
		const value = { text: long, n: 1, list: [true, null], execute: () => 1, gone: undefined, nested: { a: "b" } };
		assert.deepEqual(rawJson(value), { text: long, n: 1, list: [true, null], nested: { a: "b" } });
	});

	it("replaces an image block's base64 bytes by their size, and keeps another `data`", () => {
		const image = { type: "image", mimeType: "image/png", data: "A".repeat(4000) };
		assert.deepEqual(rawJson({ content: [image], data: { kind: "x" } }), {
			content: [{ type: "image", mimeType: "image/png", data: "[image: 3000 bytes]" }],
			data: { kind: "x" },
		});
	});

	it("writes numbers JSON can't hold as text and marks a cycle", () => {
		const loop: Record<string, unknown> = { n: Number.POSITIVE_INFINITY };
		loop.self = loop;
		assert.deepEqual(rawJson(loop), { n: "Infinity", self: "[cycle]" });
	});
});
