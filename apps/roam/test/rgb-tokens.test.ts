// The brand's tokens as the base serves them (`src/rgb-tokens.ts`): every colour of the package's file the same in
// hex, and what has no such form left as written. The package's own catalogue gives the hex for each primitive;
// the stylesheet uses them both as is and with an alpha.

import assert from "node:assert/strict";
import { globSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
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

// Between two hex colours a browser mixes in sRGB unless told otherwise, and a grey in hex has no hue to mix with: both
// look different from the same in the `oklch()` the package writes (up to 13 and 31 of 255 a channel, measured).
describe("the page's stylesheets, with the tokens in hex", () => {
	const app = fileURLToPath(new URL("..", import.meta.url));
	const sheets = globSync(["src/**/*.css", "plugins/**/*.css"], { cwd: app });

	it("name the space of a gradient between two tokens, and give a token's hue where oklch() mixes two", () => {
		assert.ok(sheets.length > 100, `${sheets.length} stylesheets`);
		const offences = sheets.flatMap((file) =>
			unnamed(readFileSync(join(app, file), "utf8")).map((found) => `${file}: ${found}`),
		);
		assert.deepEqual(
			offences,
			[],
			"write `in oklab` into the gradient, `oklch(from <token> l c <hue>)` into the mix",
		);
	});

	it("finds each kind, and passes what mixes no two tokens", () => {
		const a = "var(--semantic-color-text-link)";
		const b = "var(--semantic-color-border-secondary)";
		for (const css of [
			`linear-gradient(100deg, ${a}, ${b} 35%)`,
			`conic-gradient(from 1deg, ${a}, ${b})`,
			`color-mix(in oklch, ${a} 55%, ${b})`,
		])
			assert.equal(unnamed(css).length, 1, css);
		for (const css of [
			`linear-gradient(100deg in oklab, ${a}, ${b} 35%)`,
			`linear-gradient(${a}, ${a})`,
			`linear-gradient(transparent, ${a})`,
			`linear-gradient(color-mix(in oklab, ${a} 5%, transparent), color-mix(in oklab, ${b} 5%, transparent))`,
			`color-mix(in oklch, ${a} 5%, transparent)`,
			`color-mix(in oklab, ${a}, ${b})`,
			`color-mix(in oklch, ${a}, oklch(from ${b} l 0 0))`,
		])
			assert.deepEqual(unnamed(css), [], css);
	});
});

/** The gradients of `css` between two colour tokens without a named space, and its `oklch` mixes of two tokens as they are. */
function unnamed(css: string): string[] {
	const plain = css.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\s+/g, " ");
	return [...plain.matchAll(/(?:linear|radial|conic)-gradient\(|color-mix\( ?in oklch/g)].flatMap((match) => {
		const call = plain.slice(match.index, closing(plain, plain.indexOf("(", match.index)) + 1);
		const gradient = !call.startsWith("color-mix");
		if (gradient && /^[^(]*\([^(,]* in ok/.test(call)) return [];
		// What a mix or a relative colour inside it makes has a space of its own.
		const bare = call
			.slice(call.indexOf("(") + 1)
			.replace(/(?:color-mix|oklch)\((?:[^()]|\((?:[^()]|\([^()]*\))*\))*\)/g, "");
		return new Set(bare.match(/--semantic-color-[\w-]+/g)).size > 1 ? [call] : [];
	});
}

/** Where the parenthesis opened at `open` closes in `text`. */
function closing(text: string, open: number): number {
	let depth = 0;
	for (let at = open; at < text.length; at++) {
		if (text[at] === "(") depth += 1;
		else if (text[at] === ")" && --depth === 0) return at;
	}
	return text.length;
}
