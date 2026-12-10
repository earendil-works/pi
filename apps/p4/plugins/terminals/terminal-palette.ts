// A terminal's colours from the page's: given the text and background colours the pane is drawn in, its foreground,
// background, cursor, selection and 16 ANSI colours, built as pi's `system` theme builds its tokens (families and
// contrast levels, `color-levels.ts`), so a terminal in p4 and pi's TUI agree in hue and contrast.
//
// The ANSI output is p4's own. The generation's steps are an intentional copy, kept apart on purpose: pi-coding-agent
// stays the origin. Copied from `packages/coding-agent/src/modes/interactive/theme/system-theme.ts`
// (`generateSystemThemeColors`' solve, relaxation, `limitPanel` and foreground choice; `terminalAppearance` as
// `terminalScheme`; `anchored`, `sourceOf`, `withTextContrast`, `oklabLightness`): its tier "background only", as the
// page has no palette to take hues from, at full saturation. A change there is mirrored here.

import {
	bellWeight,
	FAMILIES,
	type Family,
	type FamilyName,
	type Level,
	relaxedTarget,
	type Scheme,
	saturationCurve,
	TEXT_MINIMUM_WCAG_CONTRAST,
	wcagContrast,
} from "./color-levels.ts";
import { okhslToRgb, oklabToOkhslLightness, oklchToRgb, type RgbColor, rgbToOkhsl, rgbToOklch } from "./color-space.ts";

/** The colours the page draws a terminal's pane in, as 0xRRGGBB: its text and its background. */
export type PageColors = { readonly foreground: number; readonly background: number };

/** A terminal's colours, as 0xRRGGBB. */
export type TerminalPalette = {
	/** Light or dark, by the background. */
	readonly scheme: Scheme;
	readonly foreground: number;
	readonly background: number;
	readonly cursor: number;
	/** Behind selected text; the text keeps its colours. */
	readonly selection: number;
	/** ANSI colours 0-15: black, red, green, yellow, blue, magenta, cyan, white, then the same bright. */
	readonly ansi: readonly number[];
};

/** The terminal's colours on the page's: the same colours for the same page colours. */
export function terminalPalette(page: PageColors): TerminalPalette {
	const background = rgbOf(page.background);
	const pageForeground = rgbOf(page.foreground);
	const scheme = terminalScheme(background, pageForeground);
	const { colors, relaxation } = solved(background, scheme);
	const foreground = numberOf(foregroundOf(pageForeground, background, colors, scheme, relaxation));
	return {
		scheme,
		foreground,
		background: page.background,
		cursor: foreground,
		selection: numberOf(colors.selection),
		ansi: colors.ansi.map(numberOf),
	};
}

/**
 * Whether a terminal is dark or light, from its colors: the direction of its own foreground when text can be readable
 * that way, otherwise dark when white text has more contrast on the background than black text.
 */
export function terminalScheme(background: RgbColor, foreground: RgbColor): Scheme {
	const white = { r: 255, g: 255, b: 255 };
	const black = { r: 0, g: 0, b: 0 };
	const whiteContrast = wcagContrast(white, background);
	const blackContrast = wcagContrast(black, background);
	const foregroundL = oklabLightness(foreground);
	const backgroundL = oklabLightness(background);
	if (Math.abs(foregroundL - backgroundL) > 0.05) {
		const scheme = foregroundL > backgroundL ? "dark" : "light";
		const best = scheme === "dark" ? whiteContrast : blackContrast;
		if (best >= TEXT_MINIMUM_WCAG_CONTRAST) return scheme;
	}
	return whiteContrast >= blackContrast ? "dark" : "light";
}

/** An ANSI colour: its family, and the level it reaches on the background in each scheme. */
type Rule = { readonly family: FamilyName; readonly level: Readonly<Record<Scheme, Level>> };

const both = (level: Level): Record<Scheme, Level> => ({ dark: level, light: level });

/**
 * The 16 ANSI colours. Each hue takes the family pi's TUI reads from its slot (`Family.slot`: magenta is violet, cyan
 * calamine), so a TUI that asks this terminal for its palette gets its own hues back; normal at `readable`, bright at
 * `emphasis`, as pi's tokens of that family are.
 *
 * Black and white keep their meaning in both schemes, as terminals do (programs pair them as named: white on black,
 * black on white), and lightness rises black, bright black, white, bright white in both. On dark: black at `track`
 * (near the background, still visible), bright black at `subtle` (faint text, pi's `dim`), white at `emphasis`, bright
 * white at `text`. On light the order puts white near the background, where it must stay visible: black at `text`,
 * bright black at `readable` (pi's `muted`), white at `subtle`, bright white at `track`.
 */
const ANSI: readonly Rule[] = [
	{ family: "neutral", level: { dark: "track", light: "text" } },
	{ family: "red", level: both("readable") },
	{ family: "green", level: both("readable") },
	{ family: "yellow", level: both("readable") },
	{ family: "blue", level: both("readable") },
	{ family: "violet", level: both("readable") },
	{ family: "calamine", level: both("readable") },
	{ family: "neutral", level: { dark: "emphasis", light: "subtle" } },
	{ family: "neutral", level: { dark: "subtle", light: "readable" } },
	{ family: "red", level: both("emphasis") },
	{ family: "green", level: both("emphasis") },
	{ family: "yellow", level: both("emphasis") },
	{ family: "blue", level: both("emphasis") },
	{ family: "violet", level: both("emphasis") },
	{ family: "calamine", level: both("emphasis") },
	{ family: "neutral", level: { dark: "text", light: "track" } },
];

/** The colours solved by levels: the selection (pi's `selectedBg`), the text on it and the background (pi's `text`). */
type Solved = { readonly selection: RgbColor; readonly text: RgbColor; readonly ansi: readonly RgbColor[] };

/**
 * The colours at the smallest relaxation that fits, and that relaxation: mid-gray backgrounds cannot fit every level,
 * so they relax as little as possible. Full relaxation always fits.
 */
function solved(background: RgbColor, scheme: Scheme): { colors: Solved; relaxation: number } {
	const exact = solve(background, scheme, 0);
	if (exact) return { colors: exact, relaxation: 0 };
	let [low, high] = [0, 2];
	let colors = solve(background, scheme, high);
	for (let index = 0; index < 20; index++) {
		const middle = (low + high) / 2;
		const attempt = solve(background, scheme, middle);
		if (attempt) [high, colors] = [middle, attempt];
		else low = middle;
	}
	// Full relaxation brings every target to the background or between it and black or white: always in range.
	return { colors: colors as Solved, relaxation: high };
}

/**
 * The colours at relaxation `t`, each surface before what is drawn on it, or undefined when a level is out of reach:
 * the selection on the background, the text on both, the ANSI colours on the background.
 */
function solve(background: RgbColor, scheme: Scheme, t: number): Solved | undefined {
	const targetOn = (level: Level, surface: RgbColor) => {
		const value = relaxedTarget(level, scheme, oklabLightness(surface), t);
		return value === undefined || value < 0 || value > 1 ? undefined : value;
	};
	const panel = targetOn("panel", background);
	if (panel === undefined) return undefined;
	const selection = limitPanel(FAMILIES.blue, panel, background, scheme);
	const onBackground = targetOn("text", background);
	const onSelection = targetOn("textOnPanel", selection);
	if (onBackground === undefined || onSelection === undefined) return undefined;
	const textL = scheme === "dark" ? Math.max(onBackground, onSelection) : Math.min(onBackground, onSelection);
	const ansi: RgbColor[] = [];
	for (const rule of ANSI) {
		const l = targetOn(rule.level[scheme], background);
		if (l === undefined) return undefined;
		ansi.push(paintFamily(FAMILIES[rule.family], l));
	}
	return { selection, text: paintFamily(FAMILIES.neutral, textL), ansi };
}

/** A family's colour at an OKLab lightness: its hue, its saturation curve at that lightness. */
function paintFamily(family: Family, oklabL: number): RgbColor {
	const lightness = oklabToOkhslLightness(oklabL);
	const { min, max } = family.saturation;
	return okhslToRgb(family.hue, min + (max - min) * bellWeight(lightness), lightness);
}

/** The level at which the page's own text colour is the terminal's foreground. */
const FOREGROUND_LEVEL: Level = "emphasis";

/**
 * The foreground: the page's own where it is clearly stronger than muted text (it reaches `emphasis` on the background
 * and the selection), otherwise its hue at just enough lightness; at least 4.5:1 on both, also on relaxed mid-gray
 * backgrounds.
 */
function foregroundOf(
	page: RgbColor,
	background: RgbColor,
	colors: Solved,
	scheme: Scheme,
	relaxation: number,
): RgbColor {
	const surfaces = [background, colors.selection];
	const targets = surfaces.map((surface) =>
		relaxedTarget(FOREGROUND_LEVEL, scheme, oklabLightness(surface), relaxation),
	);
	let text = colors.text;
	if (targets.every((value): value is number => value !== undefined && value >= 0 && value <= 1)) {
		const needed = scheme === "dark" ? Math.max(...targets) : Math.min(...targets);
		const pageL = oklabLightness(page);
		if (scheme === "dark" ? pageL >= needed : pageL <= needed) return page;
		text = anchored(sourceOf(page), FAMILIES.neutral, oklabToOkhslLightness(needed));
	}
	return withTextContrast(text, surfaces, scheme);
}

/**
 * Keep a panel light enough (or dark enough) that white (or black) text still reaches the body text minimum on it.
 * This only matters for backgrounds near mid-gray, where it barely does on the background.
 */
function limitPanel(family: Family, l: number, background: RgbColor, scheme: Scheme): RgbColor {
	const extremeText = scheme === "dark" ? { r: 255, g: 255, b: 255 } : { r: 0, g: 0, b: 0 };
	const readable = (color: RgbColor) => wcagContrast(extremeText, color) >= TEXT_MINIMUM_WCAG_CONTRAST;
	const color = paintFamily(family, l);
	if (readable(color)) return color;
	let [low, high] = [oklabLightness(background), l];
	for (let index = 0; index < 20; index++) {
		const middle = (low + high) / 2;
		if (readable(paintFamily(family, middle))) low = middle;
		else high = middle;
	}
	return paintFamily(family, low);
}

/** A colour's OKHSL channels and its OKLCH chroma. */
interface SourceColor {
	h: number;
	s: number;
	l: number;
	chroma: number;
}

function sourceOf(color: RgbColor): SourceColor {
	return { ...rgbToOkhsl(color), chroma: rgbToOklch(color).c };
}

/**
 * A source color's hue at another OKHSL lightness. Its saturation applies at its own lightness and falls off toward
 * black and white along the family's saturation curve, never rising above it; chroma is capped at the source's too,
 * as the same OKHSL saturation can mean more chroma at another lightness.
 */
function anchored(source: SourceColor, family: Family, lightness: number): RgbColor {
	const anchor = saturationCurve(family, source.l);
	const falloff = anchor > 0 ? Math.min(1, saturationCurve(family, lightness) / anchor) : 1;
	const color = okhslToRgb(source.h, source.s * falloff, lightness);
	const cap = source.chroma * falloff;
	const { l, c } = rgbToOklch(color);
	return c <= cap ? color : oklchToRgb({ l, c: cap, h: source.h });
}

/** Move a text color toward white or black until it reaches the WCAG minimum on every surface. */
function withTextContrast(color: RgbColor, surfaces: RgbColor[], scheme: Scheme): RgbColor {
	const meets = (candidate: RgbColor) =>
		surfaces.every((surface) => wcagContrast(candidate, surface) >= TEXT_MINIMUM_WCAG_CONTRAST);
	if (meets(color)) return color;
	const { h, s, l } = rgbToOkhsl(color);
	const at = (lightness: number) => okhslToRgb(h, s, lightness);
	const extreme = scheme === "dark" ? 1 : 0;
	if (!meets(at(extreme))) return at(extreme);
	let [low, high] = [l, extreme];
	for (let index = 0; index < 20; index++) {
		const middle = (low + high) / 2;
		if (meets(at(middle))) high = middle;
		else low = middle;
	}
	return at(high);
}

/** OKLab lightness of an sRGB color, 0-1. */
function oklabLightness(color: RgbColor): number {
	return rgbToOklch(color).l;
}

/** 0xRRGGBB as channels. */
function rgbOf(color: number): RgbColor {
	return { r: (color >> 16) & 0xff, g: (color >> 8) & 0xff, b: color & 0xff };
}

/** Channels as 0xRRGGBB. */
function numberOf({ r, g, b }: RgbColor): number {
	return (r << 16) | (g << 8) | b;
}
