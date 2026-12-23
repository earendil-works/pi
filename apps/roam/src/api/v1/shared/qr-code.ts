// A QR code for a text (ISO/IEC 18004), so a phone can scan a link (an invite's, a sign-in's, the Pi's address): byte
// mode, error correction level M (a fifth of the code may be damaged), the smallest of the 40 versions the text fits,
// and the mask with the least penalty. No library: the steps follow Nayuki's reference generator
// (https://www.nayuki.io/page/qr-code-generator-library).

/** The code's modules, row by row, `true` for dark; without the quiet zone (4 light modules) around it. */
export function qrCode({ text }: { readonly text: string }): boolean[][] {
	const bytes = new TextEncoder().encode(text);
	const version = VERSIONS.find(
		(each) => 4 + (each < 10 ? 8 : 16) + bytes.length * 8 <= dataCodewords({ version: each }) * 8,
	);
	if (version === undefined) {
		throw new Error(`A QR code holds at most 2331 bytes; this text has ${bytes.length}`);
	}
	const size = version * 4 + 17;
	const modules = Array.from({ length: size }, () => Array<boolean>(size).fill(false));
	const reserved = Array.from({ length: size }, () => Array<boolean>(size).fill(false));
	const set = (x: number, y: number, dark: boolean) => {
		modules[y][x] = dark;
		reserved[y][x] = true;
	};
	drawPatterns({ version, size, set });
	drawData({ codewords: interleave({ version, data: dataBits({ version, bytes }) }), modules, reserved });
	// Each mask flips the data modules it picks; the format bits say which one a reader undoes.
	let best = { mask: 0, penalty: Number.POSITIVE_INFINITY };
	for (const mask of MASKS.keys()) {
		applyMask({ mask, modules, reserved });
		drawFormat({ mask, size, set });
		const score = penalty({ modules });
		if (score < best.penalty) {
			best = { mask, penalty: score };
		}
		applyMask({ mask, modules, reserved });
	}
	applyMask({ mask: best.mask, modules, reserved });
	drawFormat({ mask: best.mask, size, set });
	return modules;
}

const VERSIONS = Array.from({ length: 40 }, (_, index) => index + 1);

// Level M's error correction codewords per block, and its number of blocks, by version (index 0 unused).
const ECC_PER_BLOCK = [
	0, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26, 26, 26, 28, 28, 28, 28, 28, 28, 28,
	28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28,
];
const BLOCKS = [
	0, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16, 17, 17, 18, 20, 21, 23, 25, 26, 28, 29, 31, 33,
	35, 37, 38, 40, 43, 45, 47, 49,
];

/** The data's bytes a version holds at level M: its modules left by the patterns, less the error correction. */
function dataCodewords({ version }: { readonly version: number }): number {
	return Math.floor(rawModules({ version }) / 8) - ECC_PER_BLOCK[version] * BLOCKS[version];
}

/** A version's modules left for data and error correction once its patterns are drawn. */
function rawModules({ version }: { readonly version: number }): number {
	let modules = (16 * version + 128) * version + 64;
	if (version >= 2) {
		const aligns = Math.floor(version / 7) + 2;
		modules -= (25 * aligns - 10) * aligns - 55;
		if (version >= 7) {
			modules -= 36;
		}
	}
	return modules;
}

/** The finders in three corners, the timing lines, the alignment squares, the version bits; the format's places. */
function drawPatterns({
	version,
	size,
	set,
}: {
	readonly version: number;
	readonly size: number;
	readonly set: (x: number, y: number, dark: boolean) => void;
}) {
	for (let i = 0; i < size; i++) {
		set(6, i, i % 2 === 0);
		set(i, 6, i % 2 === 0);
	}
	for (const [cx, cy] of [
		[3, 3],
		[size - 4, 3],
		[3, size - 4],
	]) {
		for (let dy = -4; dy <= 4; dy++) {
			for (let dx = -4; dx <= 4; dx++) {
				const ring = Math.max(Math.abs(dx), Math.abs(dy));
				const [x, y] = [cx + dx, cy + dy];
				if (x >= 0 && x < size && y >= 0 && y < size) {
					set(x, y, ring !== 2 && ring !== 4);
				}
			}
		}
	}
	const aligns = alignments({ version, size });
	for (const [i, cx] of aligns.entries()) {
		for (const [j, cy] of aligns.entries()) {
			// The three corners a finder already takes.
			const corner =
				(i === 0 && j === 0) || (i === 0 && j === aligns.length - 1) || (i === aligns.length - 1 && j === 0);
			if (!corner) {
				for (let dy = -2; dy <= 2; dy++) {
					for (let dx = -2; dx <= 2; dx++) {
						set(cx + dx, cy + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
					}
				}
			}
		}
	}
	drawFormat({ mask: 0, size, set });
	if (version >= 7) {
		let rem = version;
		for (let i = 0; i < 12; i++) {
			rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
		}
		const bits = (version << 12) | rem;
		for (let i = 0; i < 18; i++) {
			const dark = ((bits >>> i) & 1) === 1;
			set(size - 11 + (i % 3), Math.floor(i / 3), dark);
			set(Math.floor(i / 3), size - 11 + (i % 3), dark);
		}
	}
}

/** The centres of a version's alignment squares on each axis. */
function alignments({ version, size }: { readonly version: number; readonly size: number }): number[] {
	if (version === 1) {
		return [];
	}
	const count = Math.floor(version / 7) + 2;
	const step = Math.floor((version * 8 + count * 3 + 5) / (count * 4 - 4)) * 2;
	const centres = [6];
	for (let at = size - 7; centres.length < count; at -= step) {
		centres.splice(1, 0, at);
	}
	return centres;
}

/** The format bits, twice: level M and the mask, with their BCH error correction. */
function drawFormat({
	mask,
	size,
	set,
}: {
	readonly mask: number;
	readonly size: number;
	readonly set: (x: number, y: number, dark: boolean) => void;
}) {
	// Level M is 00.
	const data = mask;
	let rem = data;
	for (let i = 0; i < 10; i++) {
		rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
	}
	const bits = ((data << 10) | rem) ^ 0x5412;
	const bit = (i: number) => ((bits >>> i) & 1) === 1;
	for (let i = 0; i <= 5; i++) {
		set(8, i, bit(i));
	}
	set(8, 7, bit(6));
	set(8, 8, bit(7));
	set(7, 8, bit(8));
	for (let i = 9; i < 15; i++) {
		set(14 - i, 8, bit(i));
	}
	for (let i = 0; i < 8; i++) {
		set(size - 1 - i, 8, bit(i));
	}
	for (let i = 8; i < 15; i++) {
		set(8, size - 15 + i, bit(i));
	}
	// The one module always dark.
	set(8, size - 8, true);
}

/** The data codewords: byte mode, the length, the bytes, a terminator, then the pad bytes up to the version's room. */
function dataBits({ version, bytes }: { readonly version: number; readonly bytes: Uint8Array }): number[] {
	const bits: number[] = [];
	const push = (value: number, length: number) => {
		for (let i = length - 1; i >= 0; i--) {
			bits.push((value >>> i) & 1);
		}
	};
	push(0b0100, 4);
	push(bytes.length, version < 10 ? 8 : 16);
	for (const byte of bytes) {
		push(byte, 8);
	}
	const room = dataCodewords({ version }) * 8;
	push(0, Math.min(4, room - bits.length));
	push(0, (8 - (bits.length % 8)) % 8);
	for (let pad = 0xec; bits.length < room; pad ^= 0xec ^ 0x11) {
		push(pad, 8);
	}
	const codewords: number[] = [];
	for (let i = 0; i < bits.length; i += 8) {
		codewords.push(bits.slice(i, i + 8).reduce((byte, each) => (byte << 1) | each, 0));
	}
	return codewords;
}

/** The data split in blocks, each with its Reed-Solomon error correction, then read across the blocks in turn. */
function interleave({ version, data }: { readonly version: number; readonly data: number[] }): number[] {
	const blocks = BLOCKS[version];
	const ecc = ECC_PER_BLOCK[version];
	const raw = Math.floor(rawModules({ version }) / 8);
	// The blocks are of two lengths: the long ones (the last) hold one data codeword more.
	const short = blocks - (raw % blocks);
	const shortLength = Math.floor(raw / blocks);
	const divisor = reedSolomonDivisor({ degree: ecc });
	const all: number[][] = [];
	for (let i = 0, at = 0; i < blocks; i++) {
		const block = data.slice(at, at + shortLength - ecc + (i < short ? 0 : 1));
		at += block.length;
		const correction = reedSolomonRemainder({ data: block, divisor });
		all.push([...block, ...(i < short ? [0] : []), ...correction]);
	}
	const result: number[] = [];
	for (let i = 0; i < all[0].length; i++) {
		for (const [j, block] of all.entries()) {
			// The short blocks' placeholder after their data is no codeword.
			if (i !== shortLength - ecc || j >= short) {
				result.push(block[i]);
			}
		}
	}
	return result;
}

/** The generator polynomial of `degree`, its leading 1 left out, highest power first. */
function reedSolomonDivisor({ degree }: { readonly degree: number }): number[] {
	const result = [...Array<number>(degree - 1).fill(0), 1];
	let root = 1;
	for (let i = 0; i < degree; i++) {
		for (let j = 0; j < result.length; j++) {
			result[j] = multiply({ x: result[j], y: root });
			if (j + 1 < result.length) {
				result[j] ^= result[j + 1];
			}
		}
		root = multiply({ x: root, y: 2 });
	}
	return result;
}

/** The remainder of the data divided by the generator: the block's error correction codewords. */
function reedSolomonRemainder({
	data,
	divisor,
}: {
	readonly data: readonly number[];
	readonly divisor: readonly number[];
}): number[] {
	const result = divisor.map(() => 0);
	for (const byte of data) {
		const factor = byte ^ (result.shift() ?? 0);
		result.push(0);
		for (const [i, coefficient] of divisor.entries()) {
			result[i] ^= multiply({ x: coefficient, y: factor });
		}
	}
	return result;
}

/** A product in GF(2^8) modulo x^8 + x^4 + x^3 + x^2 + 1. */
function multiply({ x, y }: { readonly x: number; readonly y: number }): number {
	let z = 0;
	for (let i = 7; i >= 0; i--) {
		z = (z << 1) ^ ((z >>> 7) * 0x11d);
		z ^= ((y >>> i) & 1) * x;
	}
	return z;
}

/** The codewords' bits in the free modules: two columns at a time, from the right, up then down. */
function drawData({
	codewords,
	modules,
	reserved,
}: {
	readonly codewords: readonly number[];
	readonly modules: boolean[][];
	readonly reserved: readonly boolean[][];
}) {
	const size = modules.length;
	let i = 0;
	for (let right = size - 1; right >= 1; right -= 2) {
		// The vertical timing line is skipped whole.
		if (right === 6) {
			right = 5;
		}
		for (let step = 0; step < size; step++) {
			for (let j = 0; j < 2; j++) {
				const x = right - j;
				const y = ((right + 1) & 2) === 0 ? size - 1 - step : step;
				if (!reserved[y][x] && i < codewords.length * 8) {
					modules[y][x] = ((codewords[i >>> 3] >>> (7 - (i & 7))) & 1) === 1;
					i++;
				}
			}
		}
	}
}

const MASKS: readonly ((x: number, y: number) => boolean)[] = [
	(x, y) => (x + y) % 2 === 0,
	(_x, y) => y % 2 === 0,
	(x) => x % 3 === 0,
	(x, y) => (x + y) % 3 === 0,
	(x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
	(x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
	(x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0,
	(x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
];

/** Flips the data modules `mask` picks; a second call undoes it. */
function applyMask({
	mask,
	modules,
	reserved,
}: {
	readonly mask: number;
	readonly modules: boolean[][];
	readonly reserved: readonly boolean[][];
}) {
	for (const [y, row] of modules.entries()) {
		for (const x of row.keys()) {
			if (!reserved[y][x] && MASKS[mask](x, y)) {
				row[x] = !row[x];
			}
		}
	}
}

/**
 * The standard's penalty of a masked code, the lower the easier to scan: runs of five or more alike, 2×2 blocks alike,
 * shapes that look like a finder, and dark and light out of balance.
 */
function penalty({ modules }: { readonly modules: readonly boolean[][] }): number {
	const size = modules.length;
	const rows = modules.map((row) => row.map((dark) => (dark ? "1" : "0")).join(""));
	const columns = rows.map((_, x) => rows.map((row) => row[x]).join(""));
	let score = 0;
	for (const line of [...rows, ...columns]) {
		for (const run of line.match(/0{5,}|1{5,}/g) ?? []) {
			score += run.length - 2;
		}
		// The light quiet zone around the code counts as light.
		const padded = `0000${line}0000`;
		for (const shape of ["10111010000", "00001011101"]) {
			for (let at = padded.indexOf(shape); at !== -1; at = padded.indexOf(shape, at + 1)) {
				score += 40;
			}
		}
	}
	let dark = 0;
	for (let y = 0; y < size; y++) {
		for (let x = 0; x < size; x++) {
			dark += modules[y][x] ? 1 : 0;
			if (x > 0 && y > 0) {
				const same = modules[y][x];
				if (modules[y - 1][x] === same && modules[y][x - 1] === same && modules[y - 1][x - 1] === same) {
					score += 3;
				}
			}
		}
	}
	const total = size * size;
	return score + (Math.ceil(Math.abs(dark * 20 - total * 10) / total) - 1) * 10;
}
