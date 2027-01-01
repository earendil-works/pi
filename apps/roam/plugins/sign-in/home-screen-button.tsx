// "Add to home screen" on an iPhone or iPad (`AddToHomeScreen`, the plugin's page contract): what it does, and the
// button to the page with the steps (`home-screen-page.ts`), in the language Pi's page has. The press leaves its mark
// for that page, which then shows the steps at once.

import { ButtonLink, Stack } from "@earendil-works/elanor-react";
import { HOME_SCREEN_PATH } from "@earendil-works/pi-roam/v1";
import { RowNote, useMessages } from "@earendil-works/pi-roam/v1/web";
import styles from "./device-link-panel.module.css";
import { HOME_SCREEN_PRESSED } from "./home-screen-names.ts";
import { messages } from "./messages.ts";

/** `AddToHomeScreen`'s implementation (see the file's head). */
export function HomeScreenButton() {
	const { t } = useMessages(messages);
	return (
		<Stack align="stretch" className={styles.panel} gap="small">
			<RowNote>{t("homeText")}</RowNote>
			<ButtonLink
				className={styles.make}
				data-home-screen-show=""
				hierarchy="secondary"
				href={`${HOME_SCREEN_PATH}?language=${document.documentElement.lang}`}
				onClick={() => sessionStorage.setItem(HOME_SCREEN_PRESSED, "")}
			>
				{t("homeShow")}
			</ButtonLink>
		</Stack>
	);
}
