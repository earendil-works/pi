// A PNG as Playwright writes it (8 bits, RGB or RGBA, not interlaced), read and written without a package, and what differs between two.

import { deflateSync, inflateSync } from "node:zlib";

/** `{ width, height, data }`, four bytes a pixel. */
export function readPng(bytes) {
	let at = 8;
	let width = 0;
	let height = 0;
	let channels = 4;
	const parts = [];
	while (at < bytes.length) {
		const length = bytes.readUInt32BE(at);
		const kind = bytes.toString("latin1", at + 4, at + 8);
		const body = bytes.subarray(at + 8, at + 8 + length);
		if (kind === "IHDR") {
			width = body.readUInt32BE(0);
			height = body.readUInt32BE(4);
			if (body[8] !== 8 || (body[9] !== 6 && body[9] !== 2) || body[12] !== 0) throw new Error("a PNG of another kind");
			channels = body[9] === 6 ? 4 : 3;
		} else if (kind === "IDAT") parts.push(body);
		at += length + 12;
	}
	const raw = inflateSync(Buffer.concat(parts));
	const stride = width * channels;
	const lines = Buffer.alloc(stride * height);
	for (let y = 0; y < height; y++) {
		const filter = raw[y * (stride + 1)];
		for (let x = 0; x < stride; x++) {
			const value = raw[y * (stride + 1) + 1 + x];
			const left = x >= channels ? lines[y * stride + x - channels] : 0;
			const up = y > 0 ? lines[(y - 1) * stride + x] : 0;
			const corner = x >= channels && y > 0 ? lines[(y - 1) * stride + x - channels] : 0;
			let guess = 0;
			if (filter === 1) guess = left;
			else if (filter === 2) guess = up;
			else if (filter === 3) guess = (left + up) >> 1;
			else if (filter === 4) {
				const p = left + up - corner;
				const [a, b, c] = [Math.abs(p - left), Math.abs(p - up), Math.abs(p - corner)];
				guess = a <= b && a <= c ? left : b <= c ? up : corner;
			}
			lines[y * stride + x] = (value + guess) & 255;
		}
	}
	if (channels === 4) return { width, height, data: lines };
	const data = Buffer.alloc(width * height * 4, 255);
	for (let n = 0; n < width * height; n++) lines.copy(data, n * 4, n * 3, n * 3 + 3);
	return { width, height, data };
}

const TABLE = Array.from({ length: 256 }, (_, n) => {
	let c = n;
	for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
	return c >>> 0;
});
const sum = (bytes) => {
	let c = 0xffffffff;
	for (const byte of bytes) c = TABLE[(c ^ byte) & 255] ^ (c >>> 8);
	return (c ^ 0xffffffff) >>> 0;
};

export function writePng({ width, height, data }) {
	const chunk = (kind, body) => {
		const out = Buffer.alloc(body.length + 12);
		out.writeUInt32BE(body.length, 0);
		out.write(kind, 4, "latin1");
		body.copy(out, 8);
		out.writeUInt32BE(sum(out.subarray(4, 8 + body.length)), 8 + body.length);
		return out;
	};
	const head = Buffer.alloc(13);
	head.writeUInt32BE(width, 0);
	head.writeUInt32BE(height, 4);
	head.set([8, 6, 0, 0, 0], 8);
	const raw = Buffer.alloc((width * 4 + 1) * height);
	for (let y = 0; y < height; y++) data.copy(raw, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4);
	return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", head), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}

/** Which pixels of `a` and `b` differ (by more than `by` in a channel), as a mask, and how many; `but`: a mask of pixels left out. */
export function differ(a, b, by = 0, but) {
	const mask = new Uint8Array(a.width * a.height);
	let count = 0;
	if (a.width !== b.width || a.height !== b.height) return { mask: mask.fill(1), count: mask.length, most: 255, size: false };
	let most = 0;
	for (let n = 0; n < mask.length; n++) {
		if (but?.[n] === 1) continue;
		let worst = 0;
		for (let c = 0; c < 3; c++) worst = Math.max(worst, Math.abs(a.data[n * 4 + c] - b.data[n * 4 + c]));
		if (worst > by) {
			mask[n] = 1;
			count += 1;
			most = Math.max(most, worst);
		}
	}
	return { mask, count, most, size: true };
}
