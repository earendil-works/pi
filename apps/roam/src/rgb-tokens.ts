// The brand's tokens as the base serves them (`/tokens.css`): the package's file with its colours written in hex. The
// package writes them as `oklch()`, which Safari keeps: every colour it doesn't hold as 8 bits of sRGB it hands to macOS in
// another colour space, which converts it at each piece of text it paints. Hex stays 8-bit sRGB also inside another
// function (`light-dark()`), where `rgb()` doesn't.

/** `oklch(L C H)` or `oklch(L C H / A)` in numbers and percents, as the package writes them. */
const OKLCH = /oklch\(\s*([\d.]+%?)\s+([\d.]+%?)\s+([\d.]+)(?:deg)?\s*(?:\/\s*([\d.]+%?)\s*)?\)/g;

/**
 * `css` with every `oklch()` inside sRGB written as the same colour in hex (`#rrggbb`, with an alpha `#rrggbbaa`), rounded to 8
 * bits. One outside sRGB, or written in another way (`none`, a `calc()`), stays as it is.
 */
export function rgbTokens(css: string): string {
	return css.replace(OKLCH, (written: string, l: string, c: string, h: string, alpha: string | undefined) => {
		const rgb = srgb(part(l, 1), part(c, 0.4), (Number(h) * Math.PI) / 180);
		if (rgb === undefined) return written;
		const channels = alpha === undefined ? rgb : [...rgb, Math.round(255 * Math.min(1, part(alpha, 1)))];
		return `#${channels.map((channel) => channel.toString(16).padStart(2, "0")).join("")}`;
	});
}

/** A number, or a percentage of `whole`. */
function part(text: string, whole: number): number {
	return text.endsWith("%") ? (Number(text.slice(0, -1)) / 100) * whole : Number(text);
}

/** How far outside 0 to 1 a linear channel may lie as the matrices' rounding. */
const ROUNDING = 1e-4;

/** An OKLCH colour's sRGB channels, 0 to 255 (CSS Color 4's conversion); none where sRGB has no such colour. */
function srgb(l: number, chroma: number, hue: number): readonly number[] | undefined {
	const a = chroma * Math.cos(hue);
	const b = chroma * Math.sin(hue);
	const long = (l + 0.3963377773761749 * a + 0.2158037573099136 * b) ** 3;
	const middle = (l - 0.1055613458156586 * a - 0.0638541728258133 * b) ** 3;
	const short = (l - 0.0894841775298119 * a - 1.2914855480194092 * b) ** 3;
	const linear = [
		4.0767416360759583 * long - 3.3077115392580629 * middle + 0.2309699031821043 * short,
		-1.2684379732850315 * long + 2.6097573492876882 * middle - 0.341319376002657 * short,
		-0.0041960761386756 * long - 0.7034186179359362 * middle + 1.7076146940746117 * short,
	];
	if (linear.some((channel) => channel < -ROUNDING || channel > 1 + ROUNDING)) return undefined;
	return linear.map((channel) => {
		const light = Math.min(1, Math.max(0, channel));
		return Math.round(255 * (light <= 0.0031308 ? 12.92 * light : 1.055 * light ** (1 / 2.4) - 0.055));
	});
}
