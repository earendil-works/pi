// The personal theme's row in the person's own modal route and its page-wide appearance follower.

import { MyPreferences, readPreferenceValue } from "@earendil-works/p4/v1/preferences";
import { ErrorLine, PickRow, RowList, useAction, useHeld, useMessages } from "@earendil-works/p4/v1/web";
import { type PreferenceRowProps, usePreference } from "@earendil-works/p4/v1/web/preferences";
import { useLayoutEffect, useState } from "react";
import { messages } from "./messages.ts";
import { Theme } from "./preferences.ts";
import { rememberedTheme, rememberTheme, type ThemeValue } from "./remembered-theme.ts";

/**
 * Applies the person's theme; System lets CSS follow the device. Until the preference answers (the page starts before
 * its connection does) and while it is away, the theme known last: this browser's remembered one at first.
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
		return () => {
			delete root.dataset.colorScheme;
		};
	}, [theme]);
	return null;
}

/** What the theme's hold reads: its current value. */
const CURRENT = ["current"] as const;

/** The theme's choices, in the order they are offered. */
export const THEMES = ["system", "light", "dark"] as const;

/** The theme's row, for all of this person's pages: System, Light or Dark, saved at once, a refusal under it. */
export function ThemePicker({ label, description }: PreferenceRowProps) {
	const [theme, set] = usePreference(Theme);
	const { t } = useMessages(messages);
	const action = useAction();
	return (
		<>
			<RowList>
				<PickRow
					data={{ "data-preference-choice": Theme.name }}
					description={description}
					label={label}
					onPick={(next) => action.overlap((ctx) => set(next, ctx))}
					options={THEMES.map((value) => ({ value, label: t(value) }))}
					value={theme}
				/>
			</RowList>
			<ErrorLine text={action.error} />
		</>
	);
}
