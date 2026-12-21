// The copied families and contrast levels (`color-levels.ts`) against their origin, pi's `system` theme
// (`packages/coding-agent/src/modes/interactive/theme/system-theme.ts`). Pins: the families are the original's; each
// level's curve gives the original's target lightness on dark and light surfaces and none beyond its reach;
// relaxation moves a level toward the readable floor, then toward the surface; WCAG contrast. Values computed from the
// original's `FAMILIES` and `LEVELS`; a change there is mirrored in the copy and here.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { FAMILIES, type Level, levelTarget, relaxedTarget, wcagContrast } from "../color-levels.ts";

const close = (actual: number | undefined, expected: number) =>
	assert.ok(actual !== undefined && Math.abs(actual - expected) < 1e-5, `${actual} ≉ ${expected}`);

describe("the copied families", () => {
	it("are the original's hues, saturations and slots", () => {
		assert.deepEqual(FAMILIES, {
			neutral: { hue: 231.49, saturation: { min: 0.02, max: 0.08 }, slot: 8 },
			blue: { hue: 231.49, saturation: { min: 0.1, max: 0.68 }, slot: 4 },
			green: { hue: 158.68, saturation: { min: 0.1, max: 0.76 }, slot: 2 },
			red: { hue: 20, saturation: { min: 0.1, max: 0.92 }, slot: 1 },
			yellow: { hue: 82.36, saturation: { min: 0.5, max: 1 }, slot: 3 },
			violet: { hue: 295, saturation: { min: 0.2, max: 0.6 }, slot: 5 },
			calamine: { hue: 202.43, saturation: { min: 0.1, max: 0.74 }, slot: 6 },
		});
	});
});

describe("the copied contrast levels", () => {
	/** The original's targets: on dark surfaces of lightness 0.15 and 0.3, on light ones of 0.92 and 1. */
	const PINS: Record<Level, { dark: [number, number]; light: [number, number] }> = {
		panel: { dark: [0.280725, 0.351162], light: [0.86686, 0.9546] },
		track: { dark: [0.380725, 0.431681], light: [0.855844, 0.94507] },
		subtle: { dark: [0.565739, 0.600283], light: [0.643925, 0.74678] },
		readable: { dark: [0.669907, 0.698942], light: [0.536097, 0.65119] },
		emphasis: { dark: [0.731658, 0.758267], light: [0.451271, 0.57935] },
		textOnPanel: { dark: [0.86835, 0.891028], light: [0.355335, 0.49867] },
		text: { dark: [0.893473, 0.915366], light: [0.2929, 0.45616] },
	};

	it("give the original's target lightness on dark and light surfaces", () => {
		for (const [level, { dark, light }] of Object.entries(PINS) as [Level, (typeof PINS)[Level]][]) {
			close(levelTarget(level, "dark", 0.15), dark[0]);
			close(levelTarget(level, "dark", 0.3), dark[1]);
			close(levelTarget(level, "light", 0.92), light[0]);
			close(levelTarget(level, "light", 1), light[1]);
		}
	});

	it("give none beyond their reach", () => {
		assert.equal(levelTarget("text", "dark", 0.51), undefined);
		assert.equal(levelTarget("text", "light", 0.89), undefined);
		assert.equal(levelTarget("readable", "light", 0.75), undefined);
		assert.notEqual(levelTarget("readable", "light", 0.751), undefined);
	});

	it("relax toward the readable floor, then toward the surface", () => {
		close(relaxedTarget("text", "dark", 0.3, 0), 0.915366);
		close(relaxedTarget("text", "dark", 0.3, 1), 0.698942);
		close(relaxedTarget("text", "dark", 0.3, 2), 0.3);
		assert.equal(relaxedTarget("text", "dark", 0.6, 0), undefined);
	});
});

describe("WCAG contrast", () => {
	it("is 21 for black on white and 1 for a colour on itself", () => {
		close(wcagContrast({ r: 0, g: 0, b: 0 }, { r: 255, g: 255, b: 255 }), 21);
		close(wcagContrast({ r: 18, g: 52, b: 86 }, { r: 18, g: 52, b: 86 }), 1);
	});
});
