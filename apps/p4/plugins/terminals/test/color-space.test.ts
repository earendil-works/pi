// The copied colour maths (`color-space.ts`) against its origin, pi-tui's `oklab.ts` and `colors.ts`. Pins: OKHSL to
// sRGB, sRGB to OKHSL and OKLCH, and OKLCH to sRGB with gamut mapping give what pi-tui's `okhslColor`,
// `colorToOkhsl`, `colorToOklch` and `colorToRgb(oklchColor(…))` gave for the same inputs (values computed by them;
// a change there is mirrored in the copy and here).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { okhslToRgb, oklchToRgb, rgbToOkhsl, rgbToOklch } from "../color-space.ts";

const close = (actual: number, expected: number) =>
	assert.ok(Math.abs(actual - expected) < 1e-5, `${actual} ≉ ${expected}`);

describe("the copied colour maths", () => {
	it("turns OKHSL into the sRGB pi-tui's okhslColor gives", () => {
		const pins: [[number, number, number], [number, number, number]][] = [
			[
				[20, 0.92, 0.5],
				[213, 40, 65],
			],
			[
				[158.68, 0.76, 0.3],
				[29, 81, 55],
			],
			[
				[295, 0.6, 0.8],
				[201, 191, 239],
			],
			[
				[82.36, 1, 0.65],
				[202, 148, 0],
			],
			[
				[231.49, 0.08, 0.1],
				[20, 23, 24],
			],
			[
				[0, 0, 0.5],
				[119, 119, 119],
			],
		];
		for (const [[h, s, l], [r, g, b]] of pins) assert.deepEqual(okhslToRgb(h, s, l), { r, g, b });
	});

	it("turns sRGB into the OKHSL and OKLCH pi-tui's colorToOkhsl and colorToOklch give", () => {
		const pins: [[number, number, number], [number, number, number], [number, number, number]][] = [
			[
				[234, 230, 227],
				[59.646982, 0.104867, 0.915235],
				[0.927213, 0.005945, 59.646982],
			],
			[
				[20, 26, 23],
				[163.725217, 0.147533, 0.108482],
				[0.210402, 0.010757, 163.725217],
			],
			[
				[202, 37, 61],
				[19.977842, 0.9146, 0.474427],
				[0.546566, 0.197706, 19.977842],
			],
			[
				[85, 161, 199],
				[232.226791, 0.601149, 0.622936],
				[0.675435, 0.093972, 232.226791],
			],
			[
				[128, 128, 128],
				[0, 0, 0.535706],
				[0.599871, 0, 206.565051],
			],
		];
		for (const [[r, g, b], okhsl, oklch] of pins) {
			const { h, s, l } = rgbToOkhsl({ r, g, b });
			for (const [actual, expected] of [h, s, l].map((value, index) => [value, okhsl[index]]))
				close(actual, expected);
			const lch = rgbToOklch({ r, g, b });
			for (const [actual, expected] of [lch.l, lch.c, lch.h].map((value, index) => [value, oklch[index]])) {
				close(actual, expected);
			}
		}
	});

	it("maps OKLCH outside the gamut to the sRGB pi-tui's colorToRgb gives", () => {
		assert.deepEqual(oklchToRgb({ l: 1, c: 0.3, h: 150 }), { r: 255, g: 255, b: 255 });
		assert.deepEqual(oklchToRgb({ l: 0.7, c: 0.4, h: 30 }), { r: 255, g: 101, b: 81 });
		assert.deepEqual(oklchToRgb({ l: 0.5, c: 0.1, h: 250 }), { r: 50, g: 102, b: 154 });
	});
});
