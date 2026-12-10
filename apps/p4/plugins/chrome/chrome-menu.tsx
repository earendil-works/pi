// `ChromeMenu` (the token is `/v1/web`'s, `contract.web.ts`): the chrome's statuses and the account's way in from an
// app that draws its own bar (`appView`'s `bar: "own"`), at both widths: the connection while not connected and the
// owner's Plugins chip in its compact form at both (an app's own bar is short of room: a rail's head beside the
// switcher, a phone's header), then the account in the viewport's form: on a phone its icon opening the account sheet
// (your page, the status lines, Sign out; one history entry), on a desktop the account menu with the person's name, as
// the desktop's bar has it; no account while the app places it itself (`useOwnAccount`). The frame says whether an app
// draws its own bar now (`OwnBar`, with the Plugins chip's state); where it doesn't (an app under the chrome's bar, a
// page no app draws, the chrome hidden, the app's view failed) the menu draws nothing.
import { IconButton } from "@earendil-works/elanor-react";
import { PersonIcon, useMessages, useNarrowViewport, useSheet } from "@earendil-works/p4/v1/web";
import { useContext } from "react";
import { AccountMenu } from "./account-menu.tsx";
import type { ChipState } from "./chip-state.ts";
import { ConnectionStatus } from "./connection.tsx";
import { messages } from "./messages.ts";
import { AccountSheet } from "./page-sheets.tsx";
import { PluginsChip } from "./plugins-chip.tsx";
import { OwnBar, useOwnAccount } from "./shown-page.ts";
import styles from "./top-bar.module.css";

/** The menu (see the file's head). */
export function ChromeMenuPart() {
	const own = useContext(OwnBar);
	const ownAccount = useOwnAccount();
	const narrow = useNarrowViewport();
	if (own === undefined) return null;
	return (
		<>
			<ConnectionStatus narrow />
			{own.chip.kind === "none" ? null : <PluginsChip compact state={own.chip} />}
			{ownAccount ? null : narrow ? <AccountButton chip={own.chip} /> : <AccountMenu />}
		</>
	);
}

/** The account icon opening the account sheet (a phone's). */
function AccountButton({ chip }: { readonly chip: ChipState }) {
	const { t } = useMessages(messages);
	const sheet = useSheet();
	return (
		<>
			<IconButton
				aria-label={t("account")}
				className={styles.touch}
				data-chrome-menu="icon"
				hierarchy="tertiary"
				onClick={() => sheet.open("account")}
			>
				<PersonIcon />
			</IconButton>
			{sheet.isOpen("account") ? <AccountSheet chip={chip} sheet={sheet} /> : null}
		</>
	);
}
