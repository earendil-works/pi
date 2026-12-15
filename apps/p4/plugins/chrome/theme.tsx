// The personal theme editor and its page-wide appearance follower.

import { Dropdown, Stack } from "@earendil-works/elanor-react";
import { MyPreferences, readPreferenceValue } from "@earendil-works/p4/v1/preferences";
import { ErrorLine, useAction, useHeld, useMessages, usePopup } from "@earendil-works/p4/v1/web";
import { usePreference } from "@earendil-works/p4/v1/web/preferences";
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

/** Edits the theme for all of this person's pages. */
export function ThemePicker() {
	const [theme, set] = usePreference(Theme);
	const { t } = useMessages(messages);
	const action = useAction();
	const popup = usePopup();
	const items = THEMES.map((value) => ({ value, label: t(value) }));
	return (
		<Stack align="start" gap="xSmall">
			<Dropdown.Root
				items={items}
				value={theme}
				disabled={action.pending}
				{...popup}
				onValueChange={(next: (typeof THEMES)[number] | null) => {
					if (next !== null) action.run((ctx) => set(next, ctx));
				}}
			>
				<Dropdown.Trigger aria-label={t("theme")} data-preference-choice={Theme.name}>
					<Dropdown.Value />
					<Dropdown.Icon />
				</Dropdown.Trigger>
				<Dropdown.Portal>
					<Dropdown.Positioner>
						<Dropdown.Popup data-preference-popup={Theme.name}>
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
