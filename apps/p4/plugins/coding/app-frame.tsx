// The coding app's frame (ERNDL-1277, "The frame"): on a desktop (from 48rem of the viewport) the rail is a fixed
// sidebar beside the main area; on a phone it is a left drawer behind ☰, opened through `useSheet` so Back closes it
// first, and a pick inside it navigates while it is open, which takes the sheet's history entry; the app's start too
// (its start composer in the main area). The app draws its one bar itself at both widths (`frame: "own"`), so the
// chrome draws none over it: the rail's head (`RailHead`) is the chrome's app switcher (`AppSwitcher`: π Home and
// "Coding ▾"), as the chrome's bar has it elsewhere, at the sidebar's top on a desktop with the chrome's statuses after
// it (`ChromeMenu`: the Plugins chip, the connection while not connected), at the drawer's top on a phone (there the
// statuses are the main area's header's, `main-header.tsx`). Under the rail, which scrolls, its foot in both forms
// (`rail-foot.tsx`: the person, Pi's ⚙). A swipe toward the inline end on the main area drags it open too
// (`rail-swipe.ts`, p2's rules), through the same sheet. Every main-area header starts with `RailButton`, the ☰
// (nothing on a desktop). Opening the drawer takes the focus from the main area (a field's caret would float over it).
// Widening the viewport with the drawer open closes it. The main area keeps its place in the tree across both forms, so
// what it shows (a session's frame, its side pane) stays mounted when the viewport crosses.

import { Drawer, IconButton } from "@earendil-works/elanor-react";
import { MenuIcon, useMessages, useNarrowViewport, useSheet } from "@earendil-works/p4/v1/web";
import { AppSwitcher, ChromeMenu } from "@earendil-works/p4/v1/web/chrome";
import { type CSSProperties, createContext, type ReactNode, useContext, useEffect, useRef } from "react";
import styles from "./coding.module.css";
import { messages } from "./messages.ts";
import { useRailSwipe } from "./rail-swipe.ts";
import { useRailWidth } from "./rail-width.ts";

/** Opens the phone's rail drawer; absent on a desktop (the sidebar is always there). */
const RailOpener = createContext<(() => void) | undefined>(undefined);

/** The frame: the rail and the main area by the viewport. */
export function AppFrame({
	rail,
	foot,
	children,
}: {
	readonly rail: ReactNode;
	readonly foot: ReactNode;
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
	const swipe = useRailSwipe({ enabled: narrow, open: drawerOpen, onOpen: () => sheet.open("rail") });
	// Opening the drawer (☰ or a swipe) takes the focus from the main area, as p2 does: a field there keeping it (the
	// composer) leaves a phone's text caret handle floating over the drawer. Closing it gives the focus nothing back.
	const opening = drawerOpen || swipe.swiping;
	useEffect(() => {
		const focused = document.activeElement;
		// The page's focused element: the browser's, typed only as an `Element`.
		if (opening && focused instanceof HTMLElement && swipe.main.current?.contains(focused)) focused.blur();
	}, [opening, swipe.main]);
	// One tree for both forms, the main area at the same place in it: a viewport crossing the phone's width keeps what
	// the main area shows mounted (a session's frame and its side pane's sheet, which moves to the desktop's pane).
	return (
		<div className={styles.app} data-coding-app={narrow ? "phone" : "desktop"}>
			{narrow ? null : <Sidebar foot={foot} rail={rail} />}
			<RailOpener.Provider value={narrow ? () => sheet.open("rail") : undefined}>
				<main className={styles.main} data-narrow={narrow ? "" : undefined} ref={swipe.main}>
					{children}
				</main>
			</RailOpener.Provider>
			{narrow && (drawerOpen || swipe.swiping) ? (
				<Drawer.Root onOpenChange={(open) => (open ? undefined : sheet.close())} open swipeDirection="left">
					<Drawer.Portal>
						<Drawer.Backdrop ref={swipe.backdrop} />
						<Drawer.Viewport>
							<Drawer.Popup
								className={styles.drawer}
								data-coding-drawer=""
								// Opened by a swipe, the focus stays where it was (the swipe dropped the keyboard's): a
								// focus moved after a touch with no click would draw the popup's focus halo.
								initialFocus={swipe.swiping ? false : undefined}
								ref={swipe.popup}
							>
								<Drawer.Title className={styles.drawerTitle}>{t("rail")}</Drawer.Title>
								<RailHead menu={null} />
								<div className={styles.railScroll}>{rail}</div>
								{foot}
							</Drawer.Popup>
						</Drawer.Viewport>
					</Drawer.Portal>
				</Drawer.Root>
			) : null}
		</div>
	);
}

/** The desktop's sidebar and its splitter; a drag draws only these again. */
function Sidebar({ rail, foot }: { readonly rail: ReactNode; readonly foot: ReactNode }) {
	const { t } = useMessages(messages);
	const sidebar = useRef<HTMLElement>(null);
	const width = useRailWidth(sidebar);
	return (
		<>
			<aside
				aria-label={t("rail")}
				className={styles.sidebar}
				data-coding-sidebar=""
				ref={sidebar}
				// The width the person gave it, if any (its stylesheet clamps it to the app).
				style={width.width === undefined ? undefined : ({ "--rail-width": `${width.width}px` } as CSSProperties)}
			>
				<RailHead menu={<ChromeMenu />} />
				<div className={styles.railScroll}>{rail}</div>
				{foot}
			</aside>
			{/* biome-ignore lint/a11y/useSemanticElements: a focusable separator is the ARIA pattern for a splitter; <hr> takes no focus. */}
			<div
				aria-label={t("resizeRail")}
				aria-orientation="vertical"
				aria-valuemin={0}
				aria-valuenow={width.measured}
				className={styles.splitter}
				data-coding-splitter=""
				onKeyDown={width.onKeyDown}
				onPointerDown={width.onPointerDown}
				role="separator"
				tabIndex={0}
			/>
		</>
	);
}

/** The rail's head: the app switcher, then `menu` at the end (the chrome's statuses on a desktop). */
function RailHead({ menu }: { readonly menu: ReactNode }) {
	return (
		<div className={styles.railHead} data-coding-rail-head="">
			<AppSwitcher />
			{menu === null ? null : <span className={styles.railHeadEnd}>{menu}</span>}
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
