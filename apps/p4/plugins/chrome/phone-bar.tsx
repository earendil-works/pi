// The chrome's own end items in a phone's title bar, for a page whose app doesn't place them itself.
// The buttons are touch targets of 48 px (Elanor's x-large size). Phone Back is the browser's history: the account
// sheet is an entry of it (`useSheet`), nothing is kept besides.

import { IconButton } from "@earendil-works/elanor-react";
import type { PluginsStatus } from "@earendil-works/p4/v1/control";
import { PersonIcon, useMe, useMessages, useSheet } from "@earendil-works/p4/v1/web";
import { ConnectionStatus } from "./connection.tsx";
import { messages } from "./messages.ts";
import { AccountSheet } from "./page-sheets.tsx";
import { PluginsChip } from "./plugins-chip.tsx";
import styles from "./top-bar.module.css";

/** The phone's own end items: the owner's Plugins chip (`chip`), the connection, the account. */
export function PhoneBarActions({ chip }: { readonly chip: PluginsStatus }) {
	const { t } = useMessages(messages);
	const sheet = useSheet();
	const me = useMe();
	return (
		<>
			{chip.kind === "none" ? null : <PluginsChip compact state={chip} />}
			<ConnectionStatus narrow />
			{me?.kind === "person" ? (
				<IconButton
					aria-label={t("account")}
					className={styles.touch}
					data-account-menu=""
					onClick={() => sheet.open("account")}
				>
					<PersonIcon />
				</IconButton>
			) : null}
			{sheet.isOpen("account") ? <AccountSheet chip={chip} sheet={sheet} /> : null}
		</>
	);
}
