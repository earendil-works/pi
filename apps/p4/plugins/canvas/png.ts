// A picture as PNG bytes (`raster.ts`'s pixels): what a tool result's image and a mention carry. Truecolour, 8 bits a
// channel, no filter, compressed with Node's zlib: the board's flat colours compress well without row filters. The
// worker's image processor fits the result to the model's limits.

import { crc32, deflateSync } from "node:zlib";
import type { Raster } from "./raster.ts";

/** `raster` as a PNG file's bytes. */
export function png({ width, height, pixels }: Pick<Raster, "width" | "height" | "pixels">): Uint8Array {
	const header = new Uint8Array(13);
	const view = new DataView(header.buffer);
	view.setUint32(0, width);
	view.setUint32(4, height);
	// 8 bits a channel, truecolour (2), deflate, no filter method beyond the standard one, no interlace.
	header.set([8, 2, 0, 0, 0], 8);
	const stride = width * 3;
	const rows = new Uint8Array(height * (stride + 1));
	// Each row starts with its filter type: 0, none.
	for (let y = 0; y < height; y++) rows.set(pixels.subarray(y * stride, (y + 1) * stride), y * (stride + 1) + 1);
	return concat([SIGNATURE, chunk("IHDR", header), chunk("IDAT", deflateSync(rows)), chunk("IEND", new Uint8Array())]);
}

/** The eight bytes every PNG file starts with. */
const SIGNATURE = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);

/** A chunk: its length, its type, its data and the CRC of its type and data. */
function chunk(type: string, data: Uint8Array): Uint8Array {
	const named = concat([new TextEncoder().encode(type), data]);
	const out = new Uint8Array(12 + data.length);
	const view = new DataView(out.buffer);
	view.setUint32(0, data.length);
	out.set(named, 4);
	view.setUint32(8 + data.length, crc32(named));
	return out;
}

/** `parts` one after another. */
function concat(parts: readonly Uint8Array[]): Uint8Array {
	const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
	let at = 0;
	for (const part of parts) {
		out.set(part, at);
		at += part.length;
	}
	return out;
}
