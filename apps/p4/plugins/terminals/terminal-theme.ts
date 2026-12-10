// A terminal's colours from the page's look: the text and canvas colours as Elanor's tokens resolve where the terminal
// is drawn (the page's colours, which the server's `theme` message carries too), their palette (`terminal-palette.ts`,
// light or dark by pi's TUI rule), and a watch on what changes them (the person's theme, the device's scheme).
// Elanor's colours are `oklch(…)`, which a browser keeps in computed styles: they are read in every form it gives.

import { oklchToRgb } from "./color-space.ts";
import { type PageColors, terminalScheme } from "./terminal-palette.ts";

/** The page's colours where `element` is drawn: its text and its canvas, resolved now. */
export function pageColorsOf(element: HTMLElement): PageColors {
	return {
		foreground: cssColor(element, "--semantic-color-text-primary"),
		background: cssColor(element, "--semantic-color-background-canvas"),
	};
}

/** Whether a terminal drawn at `element` is light or dark, by pi's TUI rule over the page's colours there. */
export function schemeOf(element: HTMLElement): "light" | "dark" {
	const { foreground, background } = pageColorsOf(element);
	return terminalScheme(channels(background), channels(foreground));
}

/** Calls `changed` whenever the page's colours may have changed (the chrome's `data-color-scheme`, the device's scheme). */
export function watchTheme(changed: () => void): () => void {
	const scheme = matchMedia("(prefers-color-scheme: dark)");
	const root = new MutationObserver(changed);
	root.observe(document.documentElement, { attributes: true, attributeFilter: ["data-color-scheme"] });
	scheme.addEventListener("change", changed);
	return () => {
		root.disconnect();
		scheme.removeEventListener("change", changed);
	};
}

/** CSS custom property `property` at `element` as 0xRRGGBB, resolved by the browser (black when it isn't a colour). */
function cssColor(element: HTMLElement, property: string): number {
	const probe = document.createElement("span");
	probe.style.color = `var(${property})`;
	probe.style.display = "none";
	element.append(probe);
	const resolved = getComputedStyle(probe).color;
	probe.remove();
	return colorNumber(resolved);
}

/** A number of a computed colour: a percentage as a fraction of `whole`, else as it is. */
const NUMBER = String.raw`(-?[\d.]+(?:e-?\d+)?)(%?)`;

const RGB = new RegExp(String.raw`^rgba?\(\s*${NUMBER}[,\s]+${NUMBER}[,\s]+${NUMBER}`);

const SRGB = new RegExp(String.raw`^color\(srgb\s+${NUMBER}\s+${NUMBER}\s+${NUMBER}`);

const OKLCH = new RegExp(String.raw`^oklch\(\s*${NUMBER}\s+${NUMBER}\s+(?:${NUMBER}(?:deg)?|none)`);

const OKLAB = new RegExp(String.raw`^oklab\(\s*${NUMBER}\s+${NUMBER}\s+${NUMBER}`);

/**
 * A computed colour as 0xRRGGBB: `rgb(…)` and `rgba(…)` (commas or spaces), `color(srgb …)`, `oklch(…)` and `oklab(…)`
 * (lightness as a fraction or a percentage; out-of-gamut colours brought in at their hue); black for anything else.
 */
export function colorNumber(color: string): number {
	const text = color.trim();
	const rgb = RGB.exec(text);
	if (rgb !== null) return pack(part(rgb, 1, 255), part(rgb, 3, 255), part(rgb, 5, 255));
	const srgb = SRGB.exec(text);
	if (srgb !== null) return pack(part(srgb, 1, 1) * 255, part(srgb, 3, 1) * 255, part(srgb, 5, 1) * 255);
	const oklch = OKLCH.exec(text);
	if (oklch !== null) {
		const hue = oklch[5] === undefined ? 0 : Number(oklch[5]);
		const { r, g, b } = oklchToRgb({ l: part(oklch, 1, 1), c: part(oklch, 3, 0.4), h: hue });
		return pack(r, g, b);
	}
	const oklab = OKLAB.exec(text);
	if (oklab !== null) {
		const a = part(oklab, 3, 0.4);
		const b = part(oklab, 5, 0.4);
		const hue = ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360;
		const rgbOf = oklchToRgb({ l: part(oklab, 1, 1), c: Math.hypot(a, b), h: hue });
		return pack(rgbOf.r, rgbOf.g, rgbOf.b);
	}
	return 0;
}

/** Group `at` of `match` as a number, a percentage (the next group `%`) taken as that share of `whole`. */
function part(match: RegExpExecArray, at: number, whole: number): number {
	const value = Number(match[at]);
	return match[at + 1] === "%" ? (value / 100) * whole : value;
}

/** Red, green and blue from 0 to 255 as 0xRRGGBB. */
function pack(red: number, green: number, blue: number): number {
	const byte = (value: number) => Math.max(0, Math.min(255, Math.round(value)));
	return (byte(red) << 16) | (byte(green) << 8) | byte(blue);
}

/** 0xRRGGBB as channels. */
function channels(color: number): { r: number; g: number; b: number } {
	return { r: (color >> 16) & 0xff, g: (color >> 8) & 0xff, b: color & 0xff };
}
