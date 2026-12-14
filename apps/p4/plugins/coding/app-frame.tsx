// The coding frame keeps the main area mounted across desktop and phone layouts. The desktop sidebar collapses in
// place; the phone drawer is a sheet, so Back closes it before leaving the screen. The rail stays mounted at both
// widths: collapsed, the sidebar only hides it; closed, the drawer keeps it (`keepMounted`, hidden and inert), so what
// the rail holds, its folds and its scroll position wait for its return and reopening sends nothing. The app places the
// chrome's items itself (`frame: "own"`): on a desktop the chrome's switcher, its statuses and the collapse control
// lead the window's title bar, the same whether the sidebar is expanded or collapsed; on a phone ☰ leads the bar, the
// switcher is at the drawer's head and the statuses at the end of each screen's items (`MainHeader`). The person is at
// the rail's foot.

import { Drawer, IconButton, Sidebar } from "@earendil-works/elanor-react";
import { MenuIcon, useMessages, useNarrowViewport, useSheet } from "@earendil-works/p4/v1/web";
import { AppSwitcher, ChromeMenu, type ChromeVariant, TitleBarItem } from "@earendil-works/p4/v1/web/chrome";
import { useStoredGrid } from "@earendil-works/p4/v1/web/layout";
import { type CSSProperties, type ReactNode, useEffect, useRef } from "react";
import styles from "./coding.module.css";
import { messages } from "./messages.ts";
import { codingPlugin } from "./plugin.ts";
import { useRailSwipe } from "./rail-swipe.ts";
import { useRailWidth } from "./rail-width.ts";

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
	readonly foot: (variant: ChromeVariant, closeDrawer?: () => void) => ReactNode;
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
			{narrow ? (
				<TitleBarItem slot="leading">
					<IconButton
						aria-label={t("openRail")}
						className={styles.railOpen}
						data-coding-rail-open=""
						hierarchy="tertiary"
						onClick={() => sheet.open("rail")}
					>
						<MenuIcon />
					</IconButton>
				</TitleBarItem>
			) : null}
			<main className={styles.main} data-narrow={narrow ? "" : undefined} ref={swipe.main}>
				{children}
			</main>
			{narrow ? (
				<Drawer.Root
					onOpenChange={(open) => (open ? undefined : sheet.close())}
					open={opening}
					swipeDirection="left"
				>
					<Drawer.Portal keepMounted>
						<Drawer.Backdrop ref={swipe.backdrop} />
						<Drawer.Viewport>
							<Drawer.Popup
								className={styles.drawer}
								// The drawer while open; kept, hidden while closed (`data-coding-drawer-kept` either way).
								data-coding-drawer={opening ? "" : undefined}
								data-coding-drawer-kept=""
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
								{foot("default", sheet.close)}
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
	return (
		<>
			<Sidebar.Root
				className={styles.sidebar}
				collapsed={collapsed}
				onCollapsedChange={setCollapsed}
				render={<aside aria-label={t("rail")} data-coding-sidebar="" ref={sidebar} />}
				style={width.width === undefined ? undefined : ({ "--rail-width": `${width.width}px` } as CSSProperties)}
			>
				{/* Inside the sidebar, so the control is the sidebar's; drawn in the window's title bar, the same in both
				    states, so the focus stays on it. */}
				<TitleBarItem slot="leading">
					<span className={styles.barRail} data-coding-rail-head="">
						<AppSwitcher />
						<ChromeMenu />
						<Sidebar.Trigger
							aria-expanded={!collapsed}
							aria-label={t(collapsed ? "expandRail" : "collapseRail")}
							// biome-ignore lint/a11y/useValidAriaValues: omit Elanor’s default toggle state; this disclosure announces aria-expanded instead.
							aria-pressed={undefined}
							className={styles.collapse}
							data-coding-rail-collapse=""
						/>
					</span>
				</TitleBarItem>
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
