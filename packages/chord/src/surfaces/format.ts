// Dates, times and numbers in the viewer's locale (decision "Messages and languages in the app kit" (1)): `Intl` with
// the current language's formatting locale (`Language.formats`: the device's own tag of the language, `en-IN`), so a
// message function's `formatTime(at)` follows the language it renders in. Outside a render the platform's default
// locale applies. A formatter costs far more than a format (about 34 µs against 1 µs), so a language keeps one per
// options object (ERNDL-1320): callers declare their options once, as a constant.

import { currentLanguage, type Language } from "./language.ts";

/** `formatTime`'s default: hours and minutes. */
const TIME: Intl.DateTimeFormatOptions = { timeStyle: "short" };

/** A time (a `Date`, milliseconds, or an ISO string as messages carry it) in the current locale; `14:05` by default. */
export function formatTime(at: Date | number | string, options: Intl.DateTimeFormatOptions = TIME): string {
	const language = currentLanguage();
	// Outside a render nothing is kept: no hot path, and the platform's default locale can change (a browser's).
	const format =
		language === undefined
			? new Intl.DateTimeFormat(undefined, options)
			: kept(formattersOf(language).times, Intl.DateTimeFormat, language.formats, options);
	return format.format(new Date(at));
}

/** `formatNumber`'s default: the locale's own. */
const NUMBER: Intl.NumberFormatOptions = {};

/** A number in the current locale (`1.234,5` in German). */
export function formatNumber(value: number, options: Intl.NumberFormatOptions = NUMBER): string {
	const language = currentLanguage();
	const format =
		language === undefined
			? new Intl.NumberFormat(undefined, options)
			: kept(formattersOf(language).numbers, Intl.NumberFormat, language.formats, options);
	return format.format(value);
}

/** A language's formatters, by the options object they were made with. */
type Formatters = {
	readonly times: WeakMap<Intl.DateTimeFormatOptions, Intl.DateTimeFormat>;
	readonly numbers: WeakMap<Intl.NumberFormatOptions, Intl.NumberFormat>;
};

/** The formatters of each language, kept as long as it is. */
const FORMATTERS = new WeakMap<Language, Formatters>();

/** `language`'s formatters. */
function formattersOf(language: Language): Formatters {
	let formatters = FORMATTERS.get(language);
	if (formatters === undefined) {
		formatters = { times: new WeakMap(), numbers: new WeakMap() };
		FORMATTERS.set(language, formatters);
	}
	return formatters;
}

/** The formatter of `made` for `options`, made with `Format` in `locale` at its first use. */
function kept<O extends object, F>(
	made: WeakMap<O, F>,
	Format: new (locale: string, options: O) => F,
	locale: string,
	options: O,
): F {
	let format = made.get(options);
	if (format === undefined) {
		format = new Format(locale, options);
		made.set(options, format);
	}
	return format;
}
