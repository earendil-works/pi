// A size in bytes as people read it ("21 bytes", "412 kB", "1.3 MB"), in the reader's language: `Intl`'s units, bytes
// below a kilobyte, then the largest unit that keeps the number at least 1 (1000 to a step), at most one decimal. Its
// locale is the caller's (`useMessages(...).locale`: a page shows sizes outside a message too); as Chord's
// `formatNumber` does, each locale keeps one formatter per unit, made at its first use (a formatter costs far more than
// a format). The locales a page renders in are few: the kept formatters are bounded by them.

/** The units, smallest first. */
const UNITS = ["byte", "kilobyte", "megabyte", "gigabyte", "terabyte"] as const;

/** Each locale's formatters, one per unit in `UNITS`' order, made at first use (`""`: the platform's default locale). */
const FORMATTERS = new Map<string, (Intl.NumberFormat | undefined)[]>();

/** `bytes` in `locale` (`undefined`: the platform's default): the largest unit keeping the number at least 1. */
export function formatBytes(bytes: number, locale: string | undefined): string {
	let unit = 0;
	let value = bytes;
	while (value >= 1000 && unit < UNITS.length - 1) {
		value /= 1000;
		unit++;
	}
	return formatterOf(locale, unit).format(value);
}

/** `locale`'s formatter for `UNITS[unit]`. */
function formatterOf(locale: string | undefined, unit: number): Intl.NumberFormat {
	const key = locale ?? "";
	let formatters = FORMATTERS.get(key);
	if (formatters === undefined) {
		formatters = [];
		FORMATTERS.set(key, formatters);
	}
	let format = formatters[unit];
	if (format === undefined) {
		format = new Intl.NumberFormat(locale, {
			style: "unit",
			unit: UNITS[unit],
			// Bytes in words ("1 byte", "21 bytes": the short form is the singular), the larger units short.
			unitDisplay: unit === 0 ? "long" : "short",
			maximumFractionDigits: 1,
		});
		formatters[unit] = format;
	}
	return format;
}
