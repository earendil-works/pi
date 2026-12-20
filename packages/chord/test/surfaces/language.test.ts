// Tests of a language and rendering in it (decision "Messages and languages in the app kit" (3)): a language's
// direction and fallback chain; the locale resolved from the user's pick, the device's languages and the catalogs'
// locales (another region of a language only in its script); the formatting locale (the device's own tag of the
// texts' language); the render scope, current only while a render runs and nested renders restoring the outer one.

import { describe, expect, it } from "vitest";
import { createLanguage } from "../../src/index.ts";
import { currentLanguage, formatLocale, inLanguage, matchLocale, resolveLocale } from "../../src/surfaces/language.ts";
import { NO_TRANSLATIONS } from "../../src/surfaces/translations.ts";

const language = (locale: string) => createLanguage(locale, NO_TRANSLATIONS, () => {});

describe("a language", () => {
	it("has its locale's direction and its chain of bases", () => {
		expect(language("de").dir).toBe("ltr");
		expect(language("ar").dir).toBe("rtl");
		expect(language("he-IL").dir).toBe("rtl");
		expect(language("pt-BR").chain).toEqual(["pt-BR", "pt"]);
		expect(language("zh-Hant-TW").chain).toEqual(["zh-Hant-TW", "zh-Hant", "zh"]);
	});
});

describe("matching a locale", () => {
	it("takes the first preference offered: itself, a base, or another region of its language", () => {
		expect(matchLocale(["fr", "de"], ["de", "en"])).toBe("de");
		expect(matchLocale(["de-AT"], ["de", "en"])).toBe("de");
		expect(matchLocale(["de-AT"], ["de-DE", "en"])).toBe("de-DE");
		expect(matchLocale(["pt-br"], ["pt", "pt-BR"])).toBe("pt-BR");
		expect(matchLocale(["ja"], ["de", "en"])).toBeUndefined();
	});

	it("takes another region of its language only in the same script", () => {
		expect(matchLocale(["zh-TW"], ["en", "zh-Hans", "zh-Hant"])).toBe("zh-Hant");
		expect(matchLocale(["zh-HK"], ["en", "zh-Hans", "zh-Hant"])).toBe("zh-Hant");
		expect(matchLocale(["zh-CN"], ["en", "zh-Hans", "zh-Hant"])).toBe("zh-Hans");
		expect(matchLocale(["zh"], ["en", "zh-Hant", "zh-Hans"])).toBe("zh-Hans");
		expect(matchLocale(["zh-TW"], ["en", "zh-Hans"])).toBeUndefined();
		expect(matchLocale(["sr-Latn-RS"], ["sr-Cyrl"])).toBeUndefined();
	});

	it("skips a device language that is no tag", () => {
		expect(matchLocale(["not a tag", "de"], ["de"])).toBe("de");
	});

	it("resolves the user's pick first, then the device's, then English, then the first offered", () => {
		expect(resolveLocale("fr", ["de"], ["de", "en", "fr"])).toBe("fr");
		expect(resolveLocale("it", ["de"], ["de", "en", "fr"])).toBe("de");
		expect(resolveLocale(null, ["ja"], ["de", "en"])).toBe("en");
		expect(resolveLocale(null, ["ja"], ["de", "fr"])).toBe("de");
		expect(resolveLocale(null, [], [])).toBe("en");
	});
});

describe("the formatting locale", () => {
	it("is the device's own tag of the texts' language and script, else the texts' locale", () => {
		expect(formatLocale("en", ["en-IN", "hi"])).toBe("en-IN");
		expect(formatLocale("en", ["de-AT", "en-GB"])).toBe("en-GB");
		expect(formatLocale("de", ["de-CH"])).toBe("de-CH");
		expect(formatLocale("zh-Hant", ["zh-HK"])).toBe("zh-HK");
		expect(formatLocale("zh-Hans", ["zh-TW"])).toBe("zh-Hans");
		expect(formatLocale("en", ["fr-FR", "not a tag"])).toBe("en");
	});

	it("formats a language's dates and numbers in it", () => {
		const indian = createLanguage("en", NO_TRANSLATIONS, () => {}, "en-IN");
		expect(indian.locale).toBe("en");
		expect(indian.formats).toBe("en-IN");
		expect(language("de").formats).toBe("de");
	});
});

describe("the render scope", () => {
	it("is current only while a render runs, and a nested render restores the outer", () => {
		const de = language("de");
		const fr = language("fr");
		expect(currentLanguage()).toBeUndefined();
		const seen = inLanguage(de, () => [
			currentLanguage(),
			inLanguage(fr, () => currentLanguage()),
			currentLanguage(),
		]);
		expect(seen).toEqual([de, fr, de]);
		expect(currentLanguage()).toBeUndefined();
		expect(() =>
			inLanguage(de, () => {
				throw new Error("render failed");
			}),
		).toThrow("render failed");
		expect(currentLanguage()).toBeUndefined();
	});
});
