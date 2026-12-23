// A link's QR code (`src/api/v1/shared/qr-code.ts`): the smallest version the text's bytes fit, at each edge where the
// version grows (version 1's 14 bytes, the length field widening at version 10, two-byte characters, version 40's 2331
// bytes), a text too long refused; the fixed patterns a reader finds first (three finders, the timing lines, the dark
// module, two equal copies of the format naming level M) at the smallest, a middle and the largest version; and one
// short link pinned module by module, a code macOS's own QR reader (CoreImage) decodes back to that link.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { qrCode } from "../src/api/v1/shared/qr-code.ts";

/** A code's modules as rows of `#` (dark) and `.` (light). */
function picture(modules: readonly boolean[][]): string[] {
	return modules.map((row) => row.map((dark) => (dark ? "#" : ".")).join(""));
}

describe("qrCode", () => {
	it("picks the smallest version the text's bytes fit", () => {
		for (const [text, size] of [
			["", 21],
			["a".repeat(14), 21],
			["a".repeat(15), 25],
			// Version 9 holds 180 bytes; from version 10 the length takes 16 bits.
			["a".repeat(180), 53],
			["a".repeat(181), 57],
			// "é" is two bytes in UTF-8.
			["é".repeat(7), 21],
			["é".repeat(8), 25],
			["a".repeat(2331), 177],
		] as const) {
			assert.equal(qrCode({ text }).length, size, `${new TextEncoder().encode(text).length} bytes`);
		}
	});

	it("refuses a text over 2331 bytes", () => {
		assert.throws(() => qrCode({ text: "a".repeat(2332) }), /at most 2331 bytes; this text has 2332/);
	});

	it("draws the finders, the timing lines, the dark module and both format copies at level M", () => {
		// Versions 1, 7 (the first with version bits) and 40.
		for (const text of ["a", "a".repeat(100), "a".repeat(2331)]) {
			const modules = qrCode({ text });
			const size = modules.length;
			const finder = picture(modules.slice(0, 7).map((row) => row.slice(0, 7)));
			assert.deepEqual(finder, ["#######", "#.....#", "#.###.#", "#.###.#", "#.###.#", "#.....#", "#######"]);
			assert.deepEqual(picture(modules.slice(0, 7).map((row) => row.slice(size - 7))), finder);
			assert.deepEqual(picture(modules.slice(size - 7).map((row) => row.slice(0, 7))), finder);
			for (let i = 8; i < size - 8; i++) {
				assert.equal(modules[6][i], i % 2 === 0);
				assert.equal(modules[i][6], i % 2 === 0);
			}
			assert.equal(modules[size - 8][8], true);
			// The 15 format bits, read from beside the top-left finder and again from the other two.
			const first = [0, 1, 2, 3, 4, 5, 7, 8].map((y) => modules[y][8]);
			first.push(...[7, 5, 4, 3, 2, 1, 0].map((x) => modules[8][x]));
			const second = Array.from({ length: 8 }, (_, i) => modules[8][size - 1 - i]);
			second.push(...Array.from({ length: 7 }, (_, i) => modules[size - 7 + i][8]));
			assert.deepEqual(second, first);
			const bits = first.reduce((all, dark, i) => all | (Number(dark) << i), 0) ^ 0x5412;
			assert.equal(bits >>> 13, 0b00, "level M");
		}
	});

	it("draws a short link as pinned: the code macOS's QR reader decodes to https://pi.dev/", () => {
		assert.deepEqual(picture(qrCode({ text: "https://pi.dev/" })), [
			"#######.#.##.###..#######",
			"#.....#.##.#.#..#.#.....#",
			"#.###.#..#.##...#.#.###.#",
			"#.###.#.##.#..##..#.###.#",
			"#.###.#.......#.#.#.###.#",
			"#.....#...#..#.##.#.....#",
			"#######.#.#.#.#.#.#######",
			"........#.###..##........",
			"#.##.###.##..#.##.#..#.##",
			".###.#..#..#.###...#...#.",
			".#..#.#.#...##..###.#....",
			"#.#....###.#...#.#.#.##..",
			".##.#.#.#.###.#...###.###",
			"..#..#....###.##.####...#",
			".###..######.#..###.#.##.",
			"#...##.#.#.#..#.#..##...#",
			"...##.##.##.#.#.#########",
			"........#.#...###...#.#.#",
			"#######.#.#..##.#.#.#.###",
			"#.....#.####.####...#...#",
			"#.###.#..##..##.######.##",
			"#.###.#.###......##.###.#",
			"#.###.#.##....##.##.#.##.",
			"#.....#..#.####..#..#.#..",
			"#######.##.#......#######",
		]);
	});
});
