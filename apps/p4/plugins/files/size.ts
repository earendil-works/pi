// A file's size as people read it ("21 B", "412 KB", "1.2 MB"): bytes below a kilobyte, then the largest unit that
// keeps the number at least 1, with at most one decimal (1000 to a step), the number in the page's language.

/** The units, smallest first. */
const UNITS = ["B", "KB", "MB", "GB", "TB"] as const;

/** The number's format in the page's language: made once. */
const NUMBER = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 });

/** `bytes` as people read a size (see the file's head). */
export function formatSize(bytes: number): string {
	let unit = 0;
	let value = bytes;
	while (value >= 1000 && unit < UNITS.length - 1) {
		value /= 1000;
		unit++;
	}
	return `${NUMBER.format(value)} ${UNITS[unit]}`;
}
