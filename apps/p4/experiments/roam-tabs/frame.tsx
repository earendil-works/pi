// The Tabs app's frame, as the coding app's: on a desktop (from 48rem of the viewport) the rail is a sidebar beside the
// main area; on a phone it is a left drawer behind ☰, opened through `useSheet` so Back closes it first, and a pick
// inside it navigates while it is open, which takes the sheet's history entry. At the app's start on a phone the rail
// is the main area itself. Widening the viewport with the drawer open closes it.

import { Drawer, IconButton } from "@earendil-works/elanor-react";
import { MenuIcon, useMessages, useNarrowViewport, useSheet } from "@earendil-works/p4/v1/web";
import { createContext, type ReactNode, useContext, useEffect } from "react";
import { messages } from "./messages.ts";
import styles from "./tabs.module.css";

/** Opens the phone's rail drawer; absent on a desktop (the sidebar is always there). */
const RailOpener = createContext<(() => void) | undefined>(undefined);

/** The frame: the rail and the main area by the viewport; `start`: the main area shows the app's start. */
export function Frame({
	rail,
	start,
	children,
}: {
	readonly rail: ReactNode;
	readonly start: boolean;
	readonly children: ReactNode;
}) {
	const narrow = useNarrowViewport();
	const sheet = useSheet();
	const { t } = useMessages(messages);
	const drawerOpen = sheet.isOpen("rail");
	// Widened past the phone's form with the drawer open: it closes through its sheet, so no invisible sheet keeps a
	// history entry for Back to spend.
	useEffect(() => {
		if (!narrow && drawerOpen) sheet.close();
	}, [narrow, drawerOpen, sheet]);
	if (!narrow)
		return (
			<div className={styles.app} data-roam-tabs="desktop">
				<nav aria-label={t("rail")} className={styles.sidebar}>
					{rail}
				</nav>
				<main className={styles.main}>{children}</main>
			</div>
		);
	return (
		<div className={styles.app} data-roam-tabs="phone">
			<RailOpener.Provider value={() => sheet.open("rail")}>
				<main className={styles.main}>
					{children}
					{start ? <div className={styles.phoneRail}>{rail}</div> : null}
				</main>
			</RailOpener.Provider>
			{drawerOpen ? (
				<Drawer.Root onOpenChange={(open) => (open ? undefined : sheet.close())} open swipeDirection="left">
					<Drawer.Portal>
						<Drawer.Backdrop />
						<Drawer.Viewport>
							<Drawer.Popup className={styles.drawer} data-roam-tabs-drawer="">
								<Drawer.Title>{t("rail")}</Drawer.Title>
								{rail}
							</Drawer.Popup>
						</Drawer.Viewport>
					</Drawer.Portal>
				</Drawer.Root>
			) : null}
		</div>
	);
}

/** The ☰ at the start of a main-area header on a phone: opens the rail drawer. Nothing on a desktop. */
export function RailButton() {
	const open = useContext(RailOpener);
	const { t } = useMessages(messages);
	if (open === undefined) return null;
	return (
		<IconButton aria-label={t("openRail")} data-roam-tabs-rail-open="" hierarchy="tertiary" onClick={open}>
			<MenuIcon />
		</IconButton>
	);
}
