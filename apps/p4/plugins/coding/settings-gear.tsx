// The gears inside the coding app (target §20, "The settings sheet"): a workspace's opens the app's settings sheet of
// the level the main area shows, in the app's piece (`-/~settings`, a history entry: Back returns), never the base's
// Settings face (the sheet's "All settings" leads there); the app provides how to open it
// (`SettingsOpener`), so every screen of the main area draws the same gear. A thing the app hosts has no level sheet:
// its gear opens the thing's own Settings face (`openTarget(target, { kind: "settings" })`).

import { IconButton } from "@earendil-works/elanor-react";
import { SettingsIcon, type Target, useMessages, useViewHost } from "@earendil-works/p4/v1/web";
import { createContext, useContext } from "react";
import { messages } from "./messages.ts";

/** Opens the settings sheet of the main area's level (the app's route), on its list or on one section. */
export const SettingsOpener = createContext<(section?: string) => void>(() => {});

/** The gear of the main area's level, named for `name` (the level's name, once known). */
export function SettingsGear({ name }: { readonly name: string | undefined }) {
	const open = useContext(SettingsOpener);
	const { t } = useMessages(messages);
	return (
		<IconButton
			aria-label={name === undefined ? t("settings") : t("settingsOf", name)}
			data-coding-settings-gear=""
			onClick={() => open()}
		>
			<SettingsIcon />
		</IconButton>
	);
}

/** The gear of a thing the app hosts: its own Settings face (a history entry: Back returns to the app). */
export function ThingSettingsGear({ target }: { readonly target: Extract<Target, { readonly kind: "thing" }> }) {
	const host = useViewHost();
	const { t } = useMessages(messages);
	return (
		<IconButton
			aria-label={t("settings")}
			data-coding-thing-settings={target.thing}
			onClick={() => host.openTarget(target, { kind: "settings" })}
		>
			<SettingsIcon />
		</IconButton>
	);
}
