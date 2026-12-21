// A size in bytes as people read it ("21 bytes", "412 kB", "1.3 MB"), in the current language through `formatNumber`
// and `Intl`'s units: bytes below a kilobyte, then the largest unit that keeps the number at least 1 (1000 to a step),
// at most one decimal. Each unit's options are declared once: a language keeps one formatter per options object.

import { formatNumber } from "@earendil-works/chord";

/** The units' options, smallest first: bytes in words ("1 byte", "21 bytes"), the larger units short. */
const UNITS: readonly Intl.NumberFormatOptions[] = [
	{ style: "unit", unit: "byte", unitDisplay: "long", maximumFractionDigits: 1 },
	...["kilobyte", "megabyte", "gigabyte", "terabyte"].map(
		(unit): Intl.NumberFormatOptions => ({ style: "unit", unit, unitDisplay: "short", maximumFractionDigits: 1 }),
	),
];

/** `bytes` in the current language: the largest unit keeping the number at least 1, with at most one decimal. */
export function formatBytes(bytes: number): string {
	let unit = 0;
	let value = bytes;
	while (value >= 1000 && unit < UNITS.length - 1) {
		value /= 1000;
		unit++;
	}
	return formatNumber(value, UNITS[unit]!);
}
