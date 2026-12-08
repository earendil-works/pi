// The ⚙ inside the coding app (target §20, "The settings sheet"): always the Settings of what the main area shows, in
// the app, shown pressed while there. A workspace's opens the app's settings sheet of the level the main area shows, a
// thing's (one with a view of its own) its Settings face in the main area: both the app's piece `~settings` (a history
// entry: Back returns); pressed again, the main area's own screen in place. A thing whose only face is Settings shows
// it pressed and inert. The app provides how (`SettingsRoute`), so every screen of the main area draws the same gear.

import { IconButton } from "@earendil-works/elanor-react";
import { SettingsIcon, useMessages } from "@earendil-works/p4/v1/web";
import { createContext, useContext } from "react";
import styles from "./coding.module.css";
import { messages } from "./messages.ts";

/**
 * The app's settings of the main area's level: whether they show (`shown`), opening them on their list or one section,
 * and closing them (the main area's screen in place).
 */
export const SettingsRoute = createContext<{
	readonly shown: boolean;
	readonly open: (section?: string) => void;
	readonly close: () => void;
}>({ shown: false, open: () => {}, close: () => {} });

/**
 * The gear of the main area's level, named for `name` (the level's name, once known); `only`: Settings is all it has
 * (shown pressed, inert).
 */
export function SettingsGear({ name, only }: { readonly name: string | undefined; readonly only: boolean }) {
	const settings = useContext(SettingsRoute);
	const { t } = useMessages(messages);
	const on = only || settings.shown;
	return (
		<IconButton
			aria-disabled={only ? true : undefined}
			aria-label={name === undefined ? t("settings") : t("settingsOf", name)}
			aria-pressed={on}
			className={styles.gear}
			data-coding-settings-gear={on ? "on" : "off"}
			hierarchy="tertiary"
			onClick={only ? undefined : settings.shown ? settings.close : () => settings.open()}
		>
			<SettingsIcon />
		</IconButton>
	);
}
