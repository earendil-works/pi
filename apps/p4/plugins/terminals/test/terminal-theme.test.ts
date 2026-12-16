// A terminal's colours from the page's look (`terminal-theme.ts`): a computed colour, in each form a browser gives it,
// as 0xRRGGBB: `rgb()` and `rgba()` (commas or spaces), `color(srgb …)`, and Elanor's `oklch(…)` (as Chrome keeps it in
// computed styles) and `oklab(…)`, lightness as a fraction or a percentage, a hue in degrees or `none`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { colorNumber } from "../terminal-theme.ts";

describe("a computed colour", () => {
	it("reads rgb(), rgba() and the space-separated form", () => {
		assert.equal(colorNumber("rgb(20, 20, 20)"), 0x141414);
		assert.equal(colorNumber("rgba(255, 128, 0, 0.5)"), 0xff8000);
		assert.equal(colorNumber("rgb(1 2 3)"), 0x010203);
	});

	it("reads color(srgb …), rounding each channel", () => {
		assert.equal(colorNumber("color(srgb 1 0.5 0)"), 0xff8000);
	});

	it("reads oklch(…): Elanor's tokens as Chrome computes them", () => {
		assert.equal(colorNumber("oklch(1 0 0)"), 0xffffff);
		assert.equal(colorNumber("oklch(0 0 0)"), 0x000000);
		// Pi's canvas, light and dark (`--primitive-color-graphite-10`, `-880`), and pure red.
		assert.equal(colorNumber("oklch(0.9914 0 0)"), 0xfcfcfc);
		assert.equal(colorNumber("oklch(0.2227 0 none)"), 0x1b1b1b);
		assert.equal(colorNumber("oklch(0.6279 0.2577 29.23)"), 0xff0000);
	});

	it("reads oklch(…) with a percentage and a hue in degrees as the same colour", () => {
		assert.equal(colorNumber("oklch(99.14% 0 0)"), colorNumber("oklch(0.9914 0 0)"));
		assert.equal(colorNumber("oklch(62.79% 0.2577 29.23deg)"), 0xff0000);
	});

	it("reads oklab(…)", () => {
		assert.equal(colorNumber("oklab(0.6279 0.2249 0.1258)"), 0xff0000);
	});

	it("is black for anything else", () => {
		assert.equal(colorNumber("transparent"), 0);
	});
});
