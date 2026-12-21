// The languages this plugin offers, each with its catalogs and its titles and descriptions of the built-in plugins.

import type { Translation } from "@earendil-works/pi-roam/v1";
import type { PluginTextsEntry } from "@earendil-works/pi-roam/v1/web";
import { german } from "./catalogs/de.ts";
import { spanish } from "./catalogs/es.ts";
import { french } from "./catalogs/fr.ts";
import { japanese } from "./catalogs/ja.ts";
import { korean } from "./catalogs/ko.ts";
import { simplifiedChinese } from "./catalogs/zh-Hans.ts";
import { traditionalChinese } from "./catalogs/zh-Hant.ts";

/** A language's texts: one catalog per namespace of the built-in plugins and the base, and the plugins' own words. */
export type LanguageTexts = {
	/** Its locale tag, as the catalogs and the plugin texts carry it. */
	readonly locale: string;
	/** Its name in English, for the reports of the tests and the English script. */
	readonly name: string;
	readonly catalogs: readonly Translation[];
	readonly pluginTexts: PluginTextsEntry;
};

/** Every language offered. */
export const languages: readonly LanguageTexts[] = [
	german,
	japanese,
	simplifiedChinese,
	traditionalChinese,
	korean,
	spanish,
	french,
];
