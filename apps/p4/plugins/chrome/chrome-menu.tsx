// `ChromeMenu` (the token is `/v1/web`'s, `contract.web.ts`): the chrome's way in from an app that draws a phone's one
// bar itself (`appView`'s `phoneBar: "own"`). The frame gives the app's view what its bar would have had (`OwnBar`:
// the page, its crumbs, the View menu, the Plugins chip); the menu opens the places sheet over it (the app switcher,
// the way up, the View menu's choices, the account's entries), one history entry, as the phone's bar and corner button
// do. Without children it is one icon, the connection beside it while not connected and the owner's Plugins chip;
// with children it is those as a button with ▾. Outside an own bar (a desktop, an app under the chrome's bar) the
// children render as they are, and the icon not at all.

import { Button, IconButton } from "@earendil-works/elanor-react";
import { KeyboardArrowDownIcon, type PageShown, PersonIcon, useMessages, useSheet } from "@earendil-works/p4/v1/web";
import { createContext, type ReactNode, useContext } from "react";
import { type Crumbs, ownerName } from "./breadcrumb.tsx";
import type { ChipState } from "./chip-state.ts";
import { ConnectionStatus } from "./connection.tsx";
import { messages } from "./messages.ts";
import { PlacesSheet } from "./page-sheets.tsx";
import { PluginsChip } from "./plugins-chip.tsx";
import styles from "./top-bar.module.css";
import type { ViewMenuChoices } from "./view-menu.tsx";

/** What an app's own bar gets from the frame; `undefined`: the chrome draws its bar. */
export const OwnBar = createContext<
	| {
			readonly page: PageShown;
			readonly crumbs: Crumbs | undefined;
			readonly menu: ViewMenuChoices | undefined;
			readonly chip: ChipState;
	  }
	| undefined
>(undefined);

/** The menu (see the file's head). */
export function ChromeMenuPart({ children }: { readonly children?: ReactNode }) {
	const { t } = useMessages(messages);
	const own = useContext(OwnBar);
	const sheet = useSheet();
	if (own === undefined) return children === undefined ? null : children;
	const open = () => sheet.open("places");
	return (
		<>
			{children === undefined ? (
				<>
					<ConnectionStatus narrow />
					{own.chip.kind === "none" ? null : <PluginsChip compact state={own.chip} />}
					<IconButton aria-label={t("menu")} className={styles.touch} data-chrome-menu="icon" onClick={open}>
						<PersonIcon />
					</IconButton>
				</>
			) : (
				<Button
					className={styles.place}
					data-chrome-menu="title"
					hierarchy="tertiary"
					iconEnd={<KeyboardArrowDownIcon />}
					onClick={open}
				>
					{children}
				</Button>
			)}
			{sheet.isOpen("places") ? (
				<PlacesSheet
					account
					crumbs={own.crumbs}
					menu={own.menu}
					page={own.page}
					sheet={sheet}
					title={(own.crumbs === undefined ? undefined : ownerName(own.crumbs)) ?? t("menu")}
				/>
			) : null}
		</>
	);
}
