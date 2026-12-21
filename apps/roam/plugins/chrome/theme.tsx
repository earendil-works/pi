// The personal theme's control in the person's own modal route and its page-wide appearance follower.

import { MyPreferences, readPreferenceValue } from "@earendil-works/pi-roam/v1/preferences";
import { useHeld, useMessages } from "@earendil-works/pi-roam/v1/web";
import {
	PreferenceChoice,
	type PreferenceControlProps,
	usePreference,
} from "@earendil-works/pi-roam/v1/web/preferences";
import { useLayoutEffect, useState } from "react";
import { messages } from "./messages.ts";
import { Theme } from "./preferences.ts";
import { rememberedTheme, rememberTheme, type ThemeValue } from "./remembered-theme.ts";
import { CHOSEN_THEME_COLOR, THEME_COLORS } from "./theme-head.ts";

/**
 * Applies the person's theme, and the browser's bar colour with it; System lets CSS and the bar follow the device. Until
 * the preference answers (the page starts before its connection does) and while it is away, the theme known last: this
 * browser's remembered one at first, which the head script drew already (`theme-head.ts`).
 */
export function AppearanceHold() {
	const hold = useHeld(MyPreferences, { key: Theme.name }, CURRENT);
	const current = hold.kind === "ready" ? hold.held.data.current : undefined;
	const [known, setKnown] = useState<ThemeValue>(rememberedTheme);
	const live = current === undefined ? undefined : readPreferenceValue(Theme, current);
	if (live !== undefined && live !== known) setKnown(live);
	const theme = live ?? known;
	useLayoutEffect(() => {
		if (live !== undefined) rememberTheme(live);
	}, [live]);
	useLayoutEffect(() => {
		const root = document.documentElement;
		if (theme === "system") delete root.dataset.colorScheme;
		else root.dataset.colorScheme = theme;
		showThemeColor(theme);
		return () => {
			delete root.dataset.colorScheme;
			showThemeColor("system");
		};
	}, [theme]);
	return null;
}

/**
 * The browser's bar colour for `theme`: a light or dark one in a `theme-color` tag of its own, first in the head (the
 * browser takes the first that applies); System none, leaving the head's two by the device's scheme.
 */
function showThemeColor(theme: ThemeValue): void {
	const chosen = document.head.querySelector<HTMLMetaElement>(`meta[${CHOSEN_THEME_COLOR}]`);
	if (theme === "system") {
		chosen?.remove();
		return;
	}
	const color = chosen ?? document.createElement("meta");
	color.name = "theme-color";
	color.content = THEME_COLORS[theme];
	if (chosen === null) {
		color.setAttribute(CHOSEN_THEME_COLOR, "");
		document.head.prepend(color);
	}
}

/** What the theme's hold reads: its current value. */
const CURRENT = ["current"] as const;

/** The theme's choices, in the order they are offered. */
export const THEMES = ["system", "light", "dark"] as const;

/** The theme's control, for all of this person's pages: System, Light or Dark, saved at once, a refusal under it. */
export function ThemePicker(named: PreferenceControlProps) {
	const [theme, set] = usePreference(Theme);
	const { t } = useMessages(messages);
	return (
		<PreferenceChoice
			data={{ "data-preference-choice": Theme.name }}
			onPick={set}
			options={THEMES.map((value) => ({ value, label: t(value) }))}
			value={theme}
			{...named}
		/>
	);
}
