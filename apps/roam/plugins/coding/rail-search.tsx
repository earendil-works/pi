// The rail's Search button opens the command menu, with the same contributions as the keyboard shortcut.

import { useMessages } from "@earendil-works/pi-roam/v1/web";
import { CommandMenuButton } from "@earendil-works/pi-roam/v1/web/commands";
import { useContext } from "react";
import { RailDisplay } from "./app-frame.tsx";
import { messages } from "./messages.ts";
import styles from "./rail.module.css";

/** The drawer closes before the menu opens. The button token renders nothing when no plugin provides it. */
export function SearchSection() {
	const frame = useContext(RailDisplay);
	const { t } = useMessages(messages);
	return (
		<CommandMenuButton onPress={frame.kind === "drawer" ? frame.close : undefined}>
			<span className={styles.name}>{t("search")}</span>
		</CommandMenuButton>
	);
}
