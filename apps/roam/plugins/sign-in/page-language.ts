// The language of a page the plugin makes on the server: the one the page was asked for in (`?language=`, the person's
// choice on Pi's page), else the first the browser names, of those some catalog offers (`Translations`).

import { createLanguage, type Language, type MessagesReport, type TranslationIndex } from "@earendil-works/pi-roam/v1";
import type { HttpRequest } from "@earendil-works/pi-roam/v1/server";

/** The language for `request`'s page; English where no catalog fits. */
export function pageLanguage(request: HttpRequest, translations: TranslationIndex): Language {
	const asked = request.query.get("language");
	const named = (request.headers.get("accept-language") ?? "").split(",").map((each) => each.split(";")[0]!.trim());
	for (const tag of asked === null ? named : [asked, ...named]) {
		const wanted = likely(tag);
		// `zh-TW` is written as `zh-Hant`, never as `zh-Hans`.
		const locale = translations.locales.find((each) => {
			const offered = likely(each);
			return wanted !== undefined && offered?.language === wanted.language && offered.script === wanted.script;
		});
		if (locale !== undefined) return createLanguage(locale, translations, ignore);
		if (wanted?.language === "en") break;
	}
	return createLanguage("en", translations, ignore);
}

/** A tag's language and the script it is likely written in, `undefined` for a text that is no tag (wire input). */
function likely(tag: string): Intl.Locale | undefined {
	try {
		return new Intl.Locale(tag).maximize();
	} catch {
		return undefined;
	}
}

/** A key a catalog lacks shows in English, as on Pi's page: nothing to say of it here. */
function ignore(_report: MessagesReport): void {}
