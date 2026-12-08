// `ChromeMenu` (the token is `/v1/web`'s, `contract.web.ts`): the account's way in from an app that draws a phone's one
// bar itself (`appView`'s `phoneBar: "own"`), as the phone's bar has it: the connection while not connected, the
// owner's Plugins chip, and the account icon opening the account sheet (your page, Admin for an owner, the status
// lines, Sign out), one history entry. The frame says whether an app draws its own bar (`OwnBar`, with the Plugins
// chip's state); where it doesn't (a desktop, an app under the chrome's bar) the menu draws nothing: the chrome's bar
// has the account.

import { IconButton } from "@earendil-works/elanor-react";
import { PersonIcon, useMessages, useSheet } from "@earendil-works/p4/v1/web";
import { createContext, useContext } from "react";
import type { ChipState } from "./chip-state.ts";
import { ConnectionStatus } from "./connection.tsx";
import { messages } from "./messages.ts";
import { AccountSheet } from "./page-sheets.tsx";
import { PluginsChip } from "./plugins-chip.tsx";
import styles from "./top-bar.module.css";

/** What an app's own bar gets from the frame (the Plugins chip's state); `undefined`: the chrome draws its bar. */
export const OwnBar = createContext<{ readonly chip: ChipState } | undefined>(undefined);

/** The menu (see the file's head). */
export function ChromeMenuPart() {
	const { t } = useMessages(messages);
	const own = useContext(OwnBar);
	const sheet = useSheet();
	if (own === undefined) return null;
	return (
		<>
			<ConnectionStatus narrow />
			{own.chip.kind === "none" ? null : <PluginsChip compact state={own.chip} />}
			<IconButton
				aria-label={t("account")}
				className={styles.touch}
				data-chrome-menu="icon"
				hierarchy="tertiary"
				onClick={() => sheet.open("account")}
			>
				<PersonIcon />
			</IconButton>
			{sheet.isOpen("account") ? <AccountSheet chip={own.chip} sheet={sheet} /> : null}
		</>
	);
}
