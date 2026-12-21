// A picture as PNG (`png.ts`): the signature, the header's size and kind, and pixels that inflate back to the rows
// with their filter bytes.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { inflateSync } from "node:zlib";
import { png } from "../png.ts";

describe("a PNG", () => {
	it("holds the signature, the size, truecolour, and the rows as given", () => {
		const pixels = new Uint8Array([255, 0, 0, 0, 255, 0, 0, 0, 255, 9, 9, 9]);
		const bytes = png({ width: 2, height: 2, pixels });
		assert.deepEqual([...bytes.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
		const view = new DataView(bytes.buffer);
		assert.deepEqual([view.getUint32(16), view.getUint32(20), bytes[24], bytes[25]], [2, 2, 8, 2]);
		const length = view.getUint32(33);
		const rows = inflateSync(bytes.subarray(41, 41 + length));
		assert.deepEqual([...rows], [0, 255, 0, 0, 0, 255, 0, 0, 0, 0, 255, 9, 9, 9]);
	});
});
