// The brand's tokens as the base serves them (`src/rgb-tokens.ts`): every colour of the package's file the same in
// hex, and what has no such form left as written. The package's own catalogue gives the hex for each primitive;
// the stylesheet uses them both as is and with an alpha.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { describe, it } from "node:test";
import { rgbTokens } from "../src/rgb-tokens.ts";

const PACKAGE = readFileSync(createRequire(import.meta.url).resolve("@earendil-works/design-tokens/pi.css"), "utf8");

describe("the brand's tokens in hex", () => {
	it("writes every colour of the package's file as the same colour, and changes nothing else", () => {
		const served = rgbTokens(PACKAGE);
		assert.doesNotMatch(served, /oklch|oklab|lch\(|lab\(/, "no colour in a space of its own is left");
		const written = [...PACKAGE.matchAll(/oklch\(([\d.]+)% ([\d.]+) ([\d.]+)(?: \/ [^)]+)?\)/g)];
		assert.ok(written.length > 200, `the package's colours found (${written.length})`);
		const catalogue: { tokens: { tier: string; type: string; css: string; value: { hex: string } }[] } =
			createRequire(import.meta.url)("@earendil-works/design-tokens/pi.catalog.json");
		const colours = new Map<string, string>();
		for (const token of catalogue.tokens) {
			if (token.tier === "primitive" && token.type === "color")
				colours.set(token.css.replace(/ \/ [^)]+\)/, ")"), token.value.hex);
		}
		const expected = PACKAGE.replace(
			/oklch\(([\d.]+% [\d.]+ [\d.]+)(?: \/ ([\d.]+))?\)/g,
			(_all, colour: string, alpha?: string) => {
				const hex = colours.get(`oklch(${colour})`);
				assert.ok(hex, `a primitive for ${colour}`);
				return alpha === undefined
					? hex
					: hex +
							Math.round(255 * Number(alpha))
								.toString(16)
								.padStart(2, "0");
			},
		);
		assert.equal(served, expected);
	});

	it("keeps a colour's alpha, and takes numbers and percents alike", () => {
		assert.equal(rgbTokens("a: oklch(100% 0 0 / 40%); b: oklch(0 0 0 / 0.5)"), "a: #ffffff66; b: #00000080");
		assert.equal(rgbTokens("oklch(0.7161 22.65% 295deg)"), rgbTokens("oklch(71.61% 0.0906 295)"));
	});

	it("leaves a colour outside sRGB, and one it can't read, as written", () => {
		for (const css of [
			"oklch(70% 0.35 150)",
			"oklch(50% 0.1 none)",
			"oklch(from red l c h)",
			"color-mix(in oklch, red, blue)",
		])
			assert.equal(rgbTokens(css), css);
	});
});
