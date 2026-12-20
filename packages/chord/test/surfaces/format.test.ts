// Tests of the `Intl` helpers (decision "Messages and languages in the app kit" (1)): times and numbers in the current
// language's locale inside a render, the platform's outside one; a language keeps one formatter per options object
// (ERNDL-1320), which goes with the language and with the options object.

import { afterEach, describe, expect, it } from "vitest";
import { createLanguage, formatNumber, formatTime } from "../../src/index.ts";
import { inLanguage } from "../../src/surfaces/language.ts";
import { NO_TRANSLATIONS } from "../../src/surfaces/translations.ts";
import { expectCollected } from "../support.ts";

const language = (locale: string) => createLanguage(locale, NO_TRANSLATIONS, () => {});

const AT = new Date(2026, 10, 3, 14, 5);

describe("formatting in the current language", () => {
	it("formats times and numbers in the render's locale", () => {
		const de = language("de");
		expect(inLanguage(de, () => formatNumber(1234.5))).toBe("1.234,5");
		expect(inLanguage(language("en-US"), () => formatNumber(1234.5))).toBe("1,234.5");
		expect(inLanguage(de, () => formatTime(AT))).toBe("14:05");
		expect(inLanguage(language("en-US"), () => formatTime(AT.getTime()))).toBe("2:05 PM");
		expect(inLanguage(de, () => formatTime(AT.toISOString(), { hour: "numeric" }))).toBe("14 Uhr");
	});

	it("formats in the language's formatting locale, its device's own tag", () => {
		const indian = createLanguage("en", NO_TRANSLATIONS, () => {}, "en-IN");
		expect(inLanguage(indian, () => formatNumber(1234567))).toBe("12,34,567");
		expect(inLanguage(indian, () => formatTime(AT, { dateStyle: "short" }))).toBe(
			new Intl.DateTimeFormat("en-IN", { dateStyle: "short" }).format(AT),
		);
	});

	it("formats in the platform's default locale outside a render", () => {
		expect(formatNumber(1234.5)).toBe(new Intl.NumberFormat().format(1234.5));
		expect(formatTime(AT)).toBe(new Intl.DateTimeFormat(undefined, { timeStyle: "short" }).format(AT));
	});
});

describe("a language's formatters", () => {
	const made = { times: 0, numbers: 0 };
	const { DateTimeFormat, NumberFormat } = Intl;

	/** Counts the formatters made from now on, until the test ends. */
	function countMade(): void {
		made.times = 0;
		made.numbers = 0;
		const counted = <T extends object>(Format: T, kind: keyof typeof made): T =>
			new Proxy(Format, {
				construct: (target, args, newTarget) => {
					made[kind]++;
					return Reflect.construct(target as new (...args: unknown[]) => object, args, newTarget);
				},
			});
		Intl.DateTimeFormat = counted(DateTimeFormat, "times");
		Intl.NumberFormat = counted(NumberFormat, "numbers");
	}

	afterEach(() => {
		Intl.DateTimeFormat = DateTimeFormat;
		Intl.NumberFormat = NumberFormat;
	});

	it("are made once per language and options object", () => {
		const WRITTEN: Intl.DateTimeFormatOptions = { dateStyle: "medium" };
		const PERCENT: Intl.NumberFormatOptions = { style: "percent" };
		const de = language("de");
		countMade();
		const first = inLanguage(de, () => [
			formatTime(AT),
			formatTime(AT, WRITTEN),
			formatNumber(1),
			formatNumber(1, PERCENT),
		]);
		expect(made).toEqual({ times: 2, numbers: 2 });
		const again = inLanguage(de, () => [
			formatTime(AT),
			formatTime(AT, WRITTEN),
			formatNumber(1),
			formatNumber(1, PERCENT),
		]);
		expect(again).toEqual(first);
		expect(first).toEqual(["14:05", "03.11.2026", "1", "100\u00a0%"]);
		expect(made).toEqual({ times: 2, numbers: 2 });
		inLanguage(language("de"), () => formatTime(AT, WRITTEN));
		expect(made).toEqual({ times: 3, numbers: 2 });
	});

	it("are made per call for an options literal and outside a render", () => {
		const de = language("de");
		countMade();
		inLanguage(de, () => [formatTime(AT, { dateStyle: "medium" }), formatTime(AT, { dateStyle: "medium" })]);
		formatTime(AT);
		formatTime(AT);
		formatNumber(1);
		expect(made).toEqual({ times: 4, numbers: 1 });
	});

	it("are collected with the language", async () => {
		const ref = (() => {
			const de = language("de");
			inLanguage(de, () => [formatTime(AT), formatNumber(1)]);
			return new WeakRef(de);
		})();
		await expectCollected(ref);
	});

	it("are collected, both kinds, with their options object under a live language and with their language", async () => {
		const formatters: WeakRef<object>[] = [];
		const tracked = <T extends object>(Format: T): T =>
			new Proxy(Format, {
				construct: (target, args, newTarget) => {
					const format = Reflect.construct(target as new (...args: unknown[]) => object, args, newTarget);
					formatters.push(new WeakRef(format));
					return format;
				},
			});
		Intl.DateTimeFormat = tracked(DateTimeFormat);
		Intl.NumberFormat = tracked(NumberFormat);
		const live = language("de");
		const LIVE_TIME: Intl.DateTimeFormatOptions = { dateStyle: "short" };
		const LIVE_NUMBER: Intl.NumberFormatOptions = { style: "percent" };
		// Options that die under a live language; a language that dies under live options.
		inLanguage(live, () => [formatTime(AT, { dateStyle: "long" }), formatNumber(0.5, { style: "percent" })]);
		inLanguage(language("en"), () => [formatTime(AT, LIVE_TIME), formatNumber(0.5, LIVE_NUMBER)]);
		expect(formatters).toHaveLength(4);
		await expectCollected(...formatters);
		expect(inLanguage(live, () => formatNumber(0.5, LIVE_NUMBER))).toBe("50\u00a0%");
		expect(LIVE_TIME.dateStyle).toBe("short");
	});
});
