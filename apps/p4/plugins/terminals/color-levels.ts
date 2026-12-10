// Colour families and contrast levels: which hue a terminal colour has, and how light it must be on the surface below
// it to reach a level (readable, emphasis, ...), so the terminal's palette (`terminal-palette.ts`) and pi's TUI theme
// agree in hue and contrast.
//
// An intentional copy, kept apart on purpose: pi-coding-agent stays the origin. Copied from
// `packages/coding-agent/src/modes/interactive/theme/system-theme.ts`, the `system` theme: `FAMILIES` (its `Family`),
// `LEVELS` (its `Curve`), `READABLE_FLOOR`, `TEXT_MINIMUM_WCAG_CONTRAST`, `levelTarget`, `bellWeight`,
// `saturationCurve`, `relativeLuminance`, `wcagContrast`, and its generator's `target` closure as `relaxedTarget`.
// Left out: the families and levels the terminal doesn't use (orange and the thinking families; the thinking levels
// and thumb). pi calls a scheme an appearance. A change there is mirrored here (`test/color-levels.test.ts` pins
// values computed by the original).

import type { RgbColor } from "./color-space.ts";

/** Light or dark: which way a surface's colours go to stand out from it. */
export type Scheme = "light" | "dark";

/** A family's OKHSL hue and saturation: `max` at mid lightness, falling toward `min` at black and white. */
export interface Family {
	hue: number;
	saturation: { min: number; max: number };
	/** The ANSI palette slot pi's TUI takes the family's hue and saturation from. */
	slot: number;
}

export const FAMILIES = {
	neutral: { hue: 231.49, saturation: { min: 0.02, max: 0.08 }, slot: 8 },
	blue: { hue: 231.49, saturation: { min: 0.1, max: 0.68 }, slot: 4 },
	green: { hue: 158.68, saturation: { min: 0.1, max: 0.76 }, slot: 2 },
	red: { hue: 20, saturation: { min: 0.1, max: 0.92 }, slot: 1 },
	yellow: { hue: 82.36, saturation: { min: 0.5, max: 1 }, slot: 3 },
	violet: { hue: 295, saturation: { min: 0.2, max: 0.6 }, slot: 5 },
	calamine: { hue: 202.43, saturation: { min: 0.1, max: 0.74 }, slot: 6 },
} satisfies Record<string, Family>;

/** A family's name. */
export type FamilyName = keyof typeof FAMILIES;

/**
 * Target-lightness curves: a polynomial in the surface's OKLab lightness giving the OKLab lightness a colour
 * needs on it. `reachable` is the range of surface lightness where the level can be reached; beyond it the
 * level is relaxed. Fitted to the reference design of pi's themes: on dark surfaces they aim for nearly fixed
 * lightness; on light ones the required difference grows as the surface darkens.
 */
interface Curve {
	coefficients: number[];
	reachable: [number, number];
}

const LEVELS = {
	panel: {
		dark: { coefficients: [0.29131, -0.39746, 2.33185, -0.85524, -1.2076, 0.86276], reachable: [0, 0.979] },
		light: { coefficients: [-3.74073, 27.94549, -78.44258, 112.6798, -79.60015, 22.11277], reachable: [0.348, 1] },
	},
	track: {
		dark: { coefficients: [0.39028, -0.23015, 0.83573, 2.43829, -4.38292, 2.01582], reachable: [0, 0.946] },
		light: { coefficients: [-5.24921, 38.37322, -107.28833, 152.10005, -106.17127, 29.18061], reachable: [0.368, 1] },
	},
	subtle: {
		dark: { coefficients: [0.56762, -0.02475, -0.5383, 5.12628, -7.10931, 3.17324], reachable: [0, 0.848] },
		light: {
			coefficients: [-232.85459, 1376.54473, -3249.11801, 3827.91186, -2248.29472, 526.55751],
			reachable: [0.657, 1],
		},
	},
	readable: {
		dark: { coefficients: [0.66937, 0.04704, -1.06871, 6.43941, -8.9332, 4.17229], reachable: [0, 0.77] },
		light: {
			coefficients: [-1554.52576, 8733.56817, -19604.93507, 21977.72696, -12300.99599, 2749.81288],
			reachable: [0.751, 1],
		},
	},
	emphasis: {
		dark: { coefficients: [0.7303, 0.07695, -1.31626, 7.1681, -10.14436, 4.92846], reachable: [0, 0.712] },
		light: {
			coefficients: [-4948.31942, 26870.91986, -58334.48399, 63280.17197, -34298.01053, 7430.30146],
			reachable: [0.811, 1],
		},
	},
	textOnPanel: {
		dark: { coefficients: [0.86713, 0.05232, -0.89428, 4.79014, -5.5432, 1.75023], reachable: [0, 0.542] },
		light: {
			coefficients: [-8570.89457, 43954.60805, -90084.00702, 92220.6791, -47152.15802, 9632.27113],
			reachable: [0.867, 1],
		},
	},
	text: {
		dark: { coefficients: [0.89242, 0.02311, -0.44862, 2.34417, -0.06084, -2.63844], reachable: [0, 0.5] },
		light: {
			coefficients: [-2004.67048, 6664.47299, -6060.70202, -1792.61209, 5133.82359, -1939.85583],
			reachable: [0.894, 1],
		},
	},
} satisfies Record<string, Record<Scheme, Curve>>;

/** A contrast level, from the weakest (`panel`, a surface on a surface) to the strongest (`text`, body text). */
export type Level = keyof typeof LEVELS;

/**
 * The lightness a level needs on a surface, relaxed by `t`: from 0 to 1, levels stronger than the readable floor
 * move toward it; from 1 to 2, all levels move toward the surface itself. Undefined, unrelaxed, where the level
 * cannot be reached.
 */
export function relaxedTarget(level: Level, scheme: Scheme, surfaceL: number, t: number): number | undefined {
	const extreme = scheme === "dark" ? 1 : 0;
	const reached = levelTarget(level, scheme, surfaceL);
	if (reached === undefined && t === 0) return undefined;
	const distance = (reached ?? extreme) - surfaceL;
	const floor = (levelTarget(READABLE_FLOOR[scheme], scheme, surfaceL) ?? extreme) - surfaceL;
	const compressed = Math.abs(distance) > Math.abs(floor) ? distance - (distance - floor) * Math.min(t, 1) : distance;
	return surfaceL + compressed * (1 - Math.max(0, t - 1));
}

/** Relaxation compresses levels stronger than this one toward it before weakening all levels. */
const READABLE_FLOOR: Record<Scheme, Level> = { dark: "readable", light: "subtle" };

/** The target lightness for a level on a surface, or undefined where the level cannot be reached. */
export function levelTarget(level: Level, scheme: Scheme, surfaceL: number): number | undefined {
	const curve: Curve = LEVELS[level][scheme];
	if (surfaceL < curve.reachable[0] || surfaceL > curve.reachable[1]) return undefined;
	return curve.coefficients.reduce((sum, coefficient, power) => sum + coefficient * surfaceL ** power, 0);
}

/** Saturation weight at a lightness: a Gaussian (center 0.5, sigma 0.25), 0 at black and white, 1 in the middle. */
export function bellWeight(lightness: number): number {
	const gaussian = (x: number): number => Math.exp(-((x - 0.5) ** 2) / (2 * 0.25 ** 2));
	return (gaussian(lightness) - gaussian(0)) / (1 - gaussian(0));
}

/** A family's saturation curve relative to its maximum: 1 at mid lightness, `min / max` at black and white. */
export function saturationCurve({ saturation: { min, max } }: Family, lightness: number): number {
	const floor = max > 0 ? min / max : 1;
	return floor + (1 - floor) * bellWeight(lightness);
}

/** WCAG 2 contrast ratio that body text must reach on the surfaces it is drawn on. */
export const TEXT_MINIMUM_WCAG_CONTRAST = 4.5;

/** WCAG 2 contrast ratio, 1-21. */
export function wcagContrast(first: RgbColor, second: RgbColor): number {
	const a = relativeLuminance(first);
	const b = relativeLuminance(second);
	return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

/** WCAG 2 relative luminance. */
function relativeLuminance({ r, g, b }: RgbColor): number {
	const linear = (channel: number) => {
		const value = channel / 255;
		return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
	};
	return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}
