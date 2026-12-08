// The coding app's frame (ERNDL-1277, "The frame"): on a desktop (from 48rem of the viewport) the rail is a fixed
// sidebar beside the main area; on a phone it is a left drawer behind ☰, opened through `useSheet` so Back closes it
// first, and a pick inside it navigates while it is open, which takes the sheet's history entry. At the app's start on
// a phone the rail is the main area itself (no history entry), so the person starts with the sessions in view, under
// a header with the start's own actions (the root's gear). Every main-area header starts with `RailButton`, the ☰
// (nothing on a desktop). Widening the viewport with the drawer open closes it. The main area keeps its place in the
// tree across both forms, so what it shows (a session's frame, its side pane) stays mounted when the viewport crosses.

import { Drawer, IconButton } from "@earendil-works/elanor-react";
import { ChromeMenu, MenuIcon, useMessages, useNarrowViewport, useSheet } from "@earendil-works/p4/v1/web";
import { createContext, type ReactNode, useContext, useEffect } from "react";
import styles from "./coding.module.css";
import { messages } from "./messages.ts";

/** Opens the phone's rail drawer; absent on a desktop (the sidebar is always there). */
const RailOpener = createContext<(() => void) | undefined>(undefined);

/**
 * The frame: the rail and the main area by the viewport; `start` says the main area shows the app's start, and
 * `startActions` go above the rail when a phone shows it in the start's place.
 */
export function AppFrame({
	rail,
	start,
	startActions,
	children,
}: {
	readonly rail: ReactNode;
	readonly start: boolean;
	readonly startActions: ReactNode;
	readonly children: ReactNode;
}) {
	const narrow = useNarrowViewport();
	const sheet = useSheet();
	const { t } = useMessages(messages);
	const drawerOpen = sheet.isOpen("rail");
	// Widened past the phone's form (a rotation, a resize) with the drawer open: it closes through its sheet, so no
	// invisible sheet keeps a history entry for Back to spend.
	useEffect(() => {
		if (!narrow && drawerOpen) sheet.close();
	}, [narrow, drawerOpen, sheet]);
	if (narrow && start)
		return (
			<div className={styles.app} data-coding-app="phone">
				<main className={styles.main} data-coding-rail-main="">
					<div className={styles.header}>
						<span className={styles.title} />
						{startActions}
						<ChromeMenu />
					</div>
					{rail}
				</main>
			</div>
		);
	// One tree for both forms, the main area at the same place in it: a viewport crossing the phone's width keeps what
	// the main area shows mounted (a session's frame and its side pane's sheet, which moves to the desktop's pane).
	return (
		<div className={styles.app} data-coding-app={narrow ? "phone" : "desktop"}>
			{narrow ? null : (
				<aside aria-label={t("rail")} className={styles.sidebar} data-coding-sidebar="">
					{rail}
				</aside>
			)}
			<RailOpener.Provider value={narrow ? () => sheet.open("rail") : undefined}>
				<main className={styles.main}>{children}</main>
			</RailOpener.Provider>
			{narrow && drawerOpen ? (
				<Drawer.Root onOpenChange={(open) => (open ? undefined : sheet.close())} open swipeDirection="left">
					<Drawer.Portal>
						<Drawer.Backdrop />
						<Drawer.Viewport>
							<Drawer.Popup className={styles.drawer} data-coding-drawer="">
								<Drawer.Title className={styles.drawerTitle}>{t("rail")}</Drawer.Title>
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
		<IconButton aria-label={t("openRail")} data-coding-rail-open="" hierarchy="tertiary" onClick={open}>
			<MenuIcon />
		</IconButton>
	);
}
