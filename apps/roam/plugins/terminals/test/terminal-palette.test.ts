// A terminal's colours from the page's (`terminal-palette.ts`). Pins: the colours pi's `system` theme builds from the
// same background and foreground (its tokens of the same family and level, values computed by
// `generateSystemThemeColors`); each of the 16 reaches its level on a light and a dark background, the foreground
// 4.5:1 (where pi checks WCAG contrast); hues follow the families; black to bright white rise in lightness in both
// schemes; the scheme follows the background; the same page colours give the same palette; libghostty-vt draws with
// the palette and answers the program's colour queries (OSC 4, 10) from it.

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { describe, it } from "node:test";
import { FAMILIES, type FamilyName, type Level, levelTarget, type Scheme, wcagContrast } from "../color-levels.ts";
import { type RgbColor, rgbToOkhsl, rgbToOklch } from "../color-space.ts";
import { Ghostty } from "../ghostty.ts";
import { type PageColors, terminalPalette } from "../terminal-palette.ts";

/** Elanor's canvas and primary text, light (moonstone, black) and dark (night, white), as the page computes them. */
const LIGHT: PageColors = { background: 0xeae6e3, foreground: 0x111111 };

const DARK: PageColors = { background: 0x141a17, foreground: 0xf6f6f6 };

const rgb = (color: number): RgbColor => ({ r: (color >> 16) & 0xff, g: (color >> 8) & 0xff, b: color & 0xff });

const hex = (color: number) => `#${color.toString(16).padStart(6, "0")}`;

describe("the terminal's colours agree with pi's system theme", () => {
	it("on Elanor's light page", () => {
		const palette = terminalPalette(LIGHT);
		assert.equal(palette.scheme, "light");
		// pi's `text` keeps the page's foreground; `selectedBg`, `bashMode`, `border`, `borderAccent`, `thinkingText`
		// (pi's `muted` level), `borderMuted` (`dim`'s) and `scrollbarTrack`.
		assert.deepEqual(
			[palette.foreground, palette.selection, ...[2, 4, 5, 8, 7, 15].map((slot) => palette.ansi[slot])].map(hex),
			["#111111", "#c7d9e3", "#34825b", "#307a9b", "#785db8", "#697278", "#889297", "#cfd2d4"],
		);
	});

	it("on Elanor's dark page", () => {
		const palette = terminalPalette(DARK);
		assert.equal(palette.scheme, "dark");
		assert.deepEqual(
			[palette.foreground, palette.selection, ...[2, 4, 5, 8, 0].map((slot) => palette.ansi[slot])].map(hex),
			["#f6f6f6", "#1e313b", "#55ab7e", "#55a1c7", "#9c89d4", "#707a80", "#42474a"],
		);
	});

	it("on white", () => {
		const palette = terminalPalette({ background: 0xffffff, foreground: 0x333333 });
		assert.deepEqual([palette.selection, ...[2, 4, 5, 8, 7, 15].map((slot) => palette.ansi[slot])].map(hex), [
			"#edf1f3",
			"#4ba476",
			"#4a9ac0",
			"#9580d1",
			"#879197",
			"#a7aeb2",
			"#eceded",
		]);
	});

	it("takes a page foreground too weak for text up to pi's text", () => {
		assert.equal(hex(terminalPalette({ background: 0xffffff, foreground: 0x9a9a9a }).foreground), "#666666");
		assert.equal(hex(terminalPalette({ background: 0x141a17, foreground: 0x707878 }).foreground), "#acb2b2");
		assert.equal(hex(terminalPalette({ background: 0xeae6e3, foreground: 0x6a5040 }).foreground), "#4d3c32");
	});
});

/** Each ANSI slot's family and level per scheme, as the palette's doc comment says. */
const SLOTS: [FamilyName, Record<Scheme, Level>][] = [
	["neutral", { dark: "track", light: "text" }],
	...(["red", "green", "yellow", "blue", "violet", "calamine"] as const).map(
		(family): [FamilyName, Record<Scheme, Level>] => [family, { dark: "readable", light: "readable" }],
	),
	["neutral", { dark: "emphasis", light: "subtle" }],
	["neutral", { dark: "subtle", light: "readable" }],
	...(["red", "green", "yellow", "blue", "violet", "calamine"] as const).map(
		(family): [FamilyName, Record<Scheme, Level>] => [family, { dark: "emphasis", light: "emphasis" }],
	),
	["neutral", { dark: "text", light: "track" }],
];

for (const [name, page] of [
	["light", LIGHT],
	["dark", DARK],
] as const) {
	describe(`the contrast on a ${name} background`, () => {
		const palette = terminalPalette(page);
		const background = rgb(page.background);
		const backgroundL = rgbToOklch(background).l;

		it("brings each of the 16 to its level's lightness", () => {
			SLOTS.forEach(([, level], slot) => {
				const target = levelTarget(level[name], name, backgroundL);
				assert.ok(target !== undefined, `slot ${slot}: ${level[name]} out of reach`);
				// sRGB's 8-bit channels move OKLab lightness by under 0.005.
				const l = rgbToOklch(rgb(palette.ansi[slot])).l;
				assert.ok(Math.abs(l - target) < 0.005, `slot ${slot}: ${l} ≉ ${target}`);
			});
		});

		it("keeps the foreground at 4.5:1 on the background and the selection", () => {
			for (const surface of [background, rgb(palette.selection)]) {
				assert.ok(wcagContrast(rgb(palette.foreground), surface) >= 4.5);
			}
		});

		it("makes every hue at least 3:1, and its bright form stronger", () => {
			for (let slot = 1; slot <= 6; slot++) {
				const normal = wcagContrast(rgb(palette.ansi[slot]), background);
				const bright = wcagContrast(rgb(palette.ansi[slot + 8]), background);
				assert.ok(normal >= 3, `slot ${slot}: ${normal}`);
				assert.ok(bright > normal, `slot ${slot + 8}: ${bright} ≤ ${normal}`);
			}
		});

		it("rises black, bright black, white, bright white, each visible on the background", () => {
			const lightness = [0, 8, 7, 15].map((slot) => rgbToOklch(rgb(palette.ansi[slot])).l);
			for (let index = 1; index < lightness.length; index++) assert.ok(lightness[index] > lightness[index - 1]);
			for (const slot of [0, 8, 7, 15]) assert.ok(wcagContrast(rgb(palette.ansi[slot]), background) > 1.15);
		});

		it("gives each colour its family's hue", () => {
			SLOTS.forEach(([family], slot) => {
				if (family === "neutral") return;
				assert.equal(FAMILIES[family].slot, slot % 8, `${family} is pi's slot ${FAMILIES[family].slot}`);
				const { h } = rgbToOkhsl(rgb(palette.ansi[slot]));
				const off = Math.abs(((h - FAMILIES[family].hue + 540) % 360) - 180);
				assert.ok(off < 3, `slot ${slot}: hue ${h}, ${family} ${FAMILIES[family].hue}`);
			});
		});
	});
}

describe("the scheme", () => {
	it("follows the background, whatever the page's foreground", () => {
		assert.equal(terminalPalette({ background: 0xfafafa, foreground: 0x202020 }).scheme, "light");
		assert.equal(terminalPalette({ background: 0x202020, foreground: 0xfafafa }).scheme, "dark");
		assert.equal(terminalPalette({ background: 0x202020, foreground: 0x202020 }).scheme, "dark");
		assert.equal(terminalPalette({ background: 0xfafafa, foreground: 0xfafafa }).scheme, "light");
	});
});

describe("determinism", () => {
	it("gives the same palette for the same page colours, whatever came before", () => {
		const first = terminalPalette(LIGHT);
		terminalPalette(DARK);
		assert.deepEqual(terminalPalette(LIGHT), first);
	});
});

describe("the palette in libghostty-vt", () => {
	it("draws ANSI colours with it and answers OSC 4 and 10 from it", async () => {
		const ghostty = await Ghostty.load(await readFile(new URL("../vendor/ghostty/ghostty-vt.wasm", import.meta.url)));
		const replies: string[] = [];
		const vt = ghostty.terminal({
			cols: 20,
			rows: 2,
			scrollback: 10,
			onReply: (bytes) => replies.push(new TextDecoder().decode(bytes)),
		});
		try {
			const palette = terminalPalette(DARK);
			vt.setColors({ ...palette, palette: palette.ansi });
			vt.write(new TextEncoder().encode("\x1b[31mR\x1b[91mB\x1b[37mW\x1b]4;1;?\x07\x1b]10;?\x07"));
			const cells = vt.frame(true).changed[0].cells.slice(0, 3);
			assert.deepEqual(
				cells.map((cell) => cell.fg),
				[1, 9, 7].map((slot) => palette.ansi[slot]),
			);
			assert.deepEqual(replies, ["\x1b]4;1;rgb:ecec/6565/6b6b\x07", "\x1b]10;rgb:f6f6/f6f6/f6f6\x07"]);
		} finally {
			vt.free();
		}
	});
});
