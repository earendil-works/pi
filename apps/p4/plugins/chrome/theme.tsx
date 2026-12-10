// The personal theme editor and its page-wide appearance follower.

import { Dropdown, Stack } from "@earendil-works/elanor-react";
import { ErrorLine, useAction, useMessages, usePopup } from "@earendil-works/p4/v1/web";
import { usePreference } from "@earendil-works/p4/v1/web/preferences";
import { useLayoutEffect } from "react";
import { messages } from "./messages.ts";
import { Theme } from "./preferences.ts";

/** Applies the person's theme; System lets CSS follow the device. */
export function AppearanceHold() {
	const [theme] = usePreference(Theme);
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

const THEMES = ["system", "light", "dark"] as const;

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
