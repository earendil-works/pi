// The person's language's control in their own modal route, listing languages offered by installed catalogs.

import { checkValue, Translations } from "@earendil-works/pi-roam/v1";
import { useMessages, useRegistry } from "@earendil-works/pi-roam/v1/web";
import {
	PreferenceChoice,
	type PreferenceControlProps,
	usePreference,
} from "@earendil-works/pi-roam/v1/web/preferences";
import { useMemo } from "react";
import { Language } from "./language-preference.ts";
import { messages } from "./messages.ts";

/** No catalog's languages. */
const NO_LOCALES: readonly string[] = [];

/**
 * The language's control: the browser's choice and each available language in its own words, saved at once, a refusal
 * under it.
 */
export function LanguagePicker(named: PreferenceControlProps) {
	const [language, set] = usePreference(Language);
	const { t } = useMessages(messages);
	const locales = useRegistry(Translations)?.locales ?? NO_LOCALES;
	// Each language in its own words: made once per set of languages, not at every render.
	const offered = useMemo(() => offeredLanguages(locales), [locales]);
	const options = [{ value: "", label: t("browserLanguage") }, ...offered];
	let selected = language ?? "";
	if (language !== null) {
		try {
			selected = Intl.getCanonicalLocales(language)[0] ?? language;
		} catch {
			// A saved tag can pass the preference schema but not be a locale Intl recognizes.
		}
		// Keep a saved choice visible when its translation plugin is absent, and allow resetting it.
		if (!options.some(({ value }) => value === selected))
			options.push({ value: selected, label: t("unavailableLanguage", language) });
	}
	return (
		<PreferenceChoice
			data={{ "data-preference-choice": Language.name }}
			// The browser's choice is no tag: its value is "".
			onPick={(next, ctx) => set(next === "" ? null : next, ctx)}
			options={options}
			value={selected}
			{...named}
		/>
	);
}

/** The languages `locales` offer (the preference contract's), each named in its own words. */
export function offeredLanguages(locales: readonly string[]): { readonly value: string; readonly label: string }[] {
	const items: { readonly value: string; readonly label: string }[] = [];
	for (const value of locales) {
		// Catalog contributions can offer tags beyond the preference contract's bound, or tags that have no display name.
		if (checkValue(Language.schema, value) !== undefined) continue;
		let label = value;
		try {
			label = new Intl.DisplayNames([value], { type: "language" }).of(value) ?? value;
		} catch {
			// In particular, DisplayNames.of rejects tags with extensions; the tag itself is a usable label.
		}
		items.push({ value, label });
	}
	return items;
}
