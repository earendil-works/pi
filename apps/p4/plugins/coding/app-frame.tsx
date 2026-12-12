// The coding frame keeps the main area mounted across desktop and phone layouts. The desktop sidebar collapses in
// place; the phone drawer is a sheet, so Back closes it before leaving the screen.

import { Drawer, IconButton, Sidebar } from "@earendil-works/elanor-react";
import { MenuIcon, useMessages, useNarrowViewport, useSheet } from "@earendil-works/p4/v1/web";
import { AppSwitcher, ChromeMenu, type ChromeVariant } from "@earendil-works/p4/v1/web/chrome";
import { useStoredGrid } from "@earendil-works/p4/v1/web/layout";
import { type CSSProperties, createContext, type ReactNode, useContext, useEffect, useMemo, useRef } from "react";
import styles from "./coding.module.css";
import { messages } from "./messages.ts";
import { codingPlugin } from "./plugin.ts";
import { useRailSwipe } from "./rail-swipe.ts";
import { useRailWidth } from "./rail-width.ts";

/** Opens the phone's rail drawer; absent on a desktop (the sidebar is always there). */
const RailOpener = createContext<(() => void) | undefined>(undefined);

/** Whether the main area's header draws the chrome's statuses: on a phone, and on a desktop while the rail is narrow. */
const StatusesInMain = createContext(false);

/**
 * Whether the person collapsed the desktop's sidebar: one browser-storage record per person on this device, kept as the
 * pane grid keeps a host's arrangement (`useStoredGrid`), apart from the rail's things switch, since how wide a window
 * is belongs to the device.
 */
const COLLAPSED = codingPlugin.id("sidebar-collapsed");

/** The frame: the rail and the main area by the viewport. */
export function AppFrame({
	rail,
	foot,
	children,
}: {
	readonly rail: ReactNode;
	/** The rail's foot, whole or compact (the collapsed sidebar's). */
	readonly foot: (variant: ChromeVariant) => ReactNode;
	readonly children: ReactNode;
}) {
	const narrow = useNarrowViewport();
	const [collapsed, setCollapsed] = useStoredGrid(COLLAPSED, { parse: parseCollapsed, initial: false });
	const sheet = useSheet();
	const { t } = useMessages(messages);
	const drawerOpen = sheet.isOpen("rail");
	// Widened past the phone's form (a rotation, a resize) with the drawer open: it closes through its sheet, so no
	// invisible sheet keeps a history entry for Back to spend.
	useEffect(() => {
		if (!narrow && drawerOpen) sheet.close();
	}, [narrow, drawerOpen, sheet]);
	// One opener per form: `open` is one function for the sheet's life, so the main area's readers render only when the
	// form changes.
	const { open: openSheet } = sheet;
	const openRail = useMemo(() => (narrow ? () => openSheet("rail") : undefined), [narrow, openSheet]);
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
			{narrow ? null : (
				<DesktopSidebar
					collapsed={collapsed}
					setCollapsed={setCollapsed}
					rail={rail}
					foot={foot(collapsed ? "compact" : "default")}
				/>
			)}
			<RailOpener.Provider value={openRail}>
				<StatusesInMain.Provider value={narrow || collapsed}>
					<main className={styles.main} data-narrow={narrow ? "" : undefined} ref={swipe.main}>
						{children}
					</main>
				</StatusesInMain.Provider>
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
								<div className={styles.railHead} data-coding-rail-head="">
									<AppSwitcher />
								</div>
								<div className={styles.railScroll}>{rail}</div>
								{foot("default")}
							</Drawer.Popup>
						</Drawer.Viewport>
					</Drawer.Portal>
				</Drawer.Root>
			) : null}
		</div>
	);
}

/** Width changes redraw only the desktop sidebar and its splitter, not the main area. */
function DesktopSidebar({
	rail,
	foot,
	collapsed,
	setCollapsed,
}: {
	readonly rail: ReactNode;
	readonly foot: ReactNode;
	readonly collapsed: boolean;
	readonly setCollapsed: (collapsed: boolean) => void;
}) {
	const { t } = useMessages(messages);
	const sidebar = useRef<HTMLElement>(null);
	const width = useRailWidth(sidebar);
	const variant = collapsed ? "compact" : "default";
	return (
		<>
			<Sidebar.Root
				className={styles.sidebar}
				collapsed={collapsed}
				onCollapsedChange={setCollapsed}
				render={<aside aria-label={t("rail")} data-coding-sidebar="" ref={sidebar} />}
				style={width.width === undefined ? undefined : ({ "--rail-width": `${width.width}px` } as CSSProperties)}
			>
				{/* The control keeps its place in the head in both states, so the focus stays on it. */}
				<Sidebar.Header className={styles.railHead} data-coding-rail-head="">
					<AppSwitcher variant={variant} />
					{collapsed ? null : (
						<span className={styles.railHeadEnd}>
							<ChromeMenu />
						</span>
					)}
					<Sidebar.Trigger
						aria-expanded={!collapsed}
						aria-label={t(collapsed ? "expandRail" : "collapseRail")}
						// biome-ignore lint/a11y/useValidAriaValues: omit Elanor’s default toggle state; this disclosure announces aria-expanded instead.
						aria-pressed={undefined}
						className={styles.collapse}
						data-coding-rail-collapse=""
					/>
				</Sidebar.Header>
				{/* Collapsed, the rail stays mounted and only hidden (`.railContent`), so it keeps its holds, folds and
					    scroll position for its return. */}
				<div className={styles.railContent}>
					<Sidebar.Content data-coding-rail-scroll="">{rail}</Sidebar.Content>
				</div>
				<Sidebar.Footer>{foot}</Sidebar.Footer>
			</Sidebar.Root>
			{collapsed ? null : (
				// biome-ignore lint/a11y/useSemanticElements: a focusable separator is the ARIA pattern for a splitter; <hr> takes no focus.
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
			)}
		</>
	);
}

/** A stored record read back (a trust boundary: storage holds whatever any version wrote); `undefined`: not one. */
function parseCollapsed(value: unknown): boolean | undefined {
	return typeof value === "boolean" ? value : undefined;
}

/** Whether the main area's header draws the chrome's statuses (`ChromeMenu`): the rail's head can't show them. */
export function useStatusesInMain(): boolean {
	return useContext(StatusesInMain);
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
