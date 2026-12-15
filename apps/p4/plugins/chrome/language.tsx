// The person's language editor, listing languages offered by installed catalogs.

import { Dropdown, Stack } from "@earendil-works/elanor-react";
import { checkValue, Translations } from "@earendil-works/p4/v1";
import { ErrorLine, useAction, useMessages, usePopup, useRegistry } from "@earendil-works/p4/v1/web";
import { usePreference } from "@earendil-works/p4/v1/web/preferences";
import { useMemo } from "react";
import { Language } from "./language-preference.ts";
import { messages } from "./messages.ts";

/** No catalog's languages. */
const NO_LOCALES: readonly string[] = [];

/** Offers the browser's choice and each available language in its own words. */
export function LanguagePicker() {
	const [language, set] = usePreference(Language);
	const { t } = useMessages(messages);
	const locales = useRegistry(Translations)?.locales ?? NO_LOCALES;
	const action = useAction();
	const popup = usePopup();
	// Each language in its own words: made once per set of languages, not at every render.
	const offered = useMemo(() => offeredLanguages(locales), [locales]);
	const items = [{ value: "", label: t("browserLanguage") }, ...offered];
	let selected = language ?? "";
	if (language !== null) {
		try {
			selected = Intl.getCanonicalLocales(language)[0] ?? language;
		} catch {
			// A saved tag can pass the preference schema but not be a locale Intl recognizes.
		}
		// Keep a saved choice visible when its translation plugin is absent, and allow resetting it.
		if (!items.some(({ value }) => value === selected))
			items.push({ value: selected, label: t("unavailableLanguage", language) });
	}
	return (
		<Stack align="start" gap="xSmall">
			<Dropdown.Root
				items={items}
				value={selected}
				disabled={action.pending}
				{...popup}
				onValueChange={(next: string | null) => {
					// The dropdown tells the value it shows again when that value's item leaves the list (an unavailable
					// saved language, reset): nothing to write.
					if (next !== null && next !== selected) action.run((ctx) => set(next || null, ctx));
				}}
			>
				<Dropdown.Trigger aria-label={t("language")} data-preference-choice={Language.name}>
					<Dropdown.Value />
					<Dropdown.Icon />
				</Dropdown.Trigger>
				<Dropdown.Portal>
					<Dropdown.Positioner>
						<Dropdown.Popup data-preference-popup={Language.name}>
							<Dropdown.List>
								{items.map((item) => (
									<Dropdown.Item data-preference-option={item.value} key={item.value} value={item.value}>
										<Dropdown.ItemText>{item.label}</Dropdown.ItemText>
									</Dropdown.Item>
								))}
							</Dropdown.List>
						</Dropdown.Popup>
					</Dropdown.Positioner>
				</Dropdown.Portal>
			</Dropdown.Root>
			<ErrorLine text={action.error} />
		</Stack>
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
