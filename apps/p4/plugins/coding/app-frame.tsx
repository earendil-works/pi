// The coding frame: keeps the main area mounted across desktop and phone layouts.
// The rail stays mounted at both widths (collapsed, the sidebar only hides it; closed, the drawer keeps it, hidden and
// inert), so what it holds, its folds and its scroll position wait for its return and reopening sends nothing. The
// phone drawer is a sheet, so Back closes it before leaving the screen. The sidebar's toggle is the title bar's first
// item at both widths and in every host (`RailToggleItem`): on a phone it opens and closes the drawer, on a desktop it
// collapses the sidebar to the compact rail and expands it again. The frame's other title bar items: Inbox after the
// toggle, Search at the bar's end. While the rail is out of view (a phone, a collapsed sidebar) the main area's screens name themselves
// in the title bar (`RailHidden`, `screen-title.tsx`); the expanded rail selects what shows, so the bar names nothing
// then. With `extendIntoTitleBar`, the chrome's items sit at the row's start and its end items at its end if it grants
// the request. A session's
// tabs go up into the row where they have room. Other screens leave it empty (`TitleRowSpacer`). In a browser the
// rail starts at the top if the row is free across its width. In a native window the entire app starts below the bar.

import { Drawer, IconButton, Sidebar } from "@earendil-works/elanor-react";
import { bool } from "@earendil-works/p4/v1";
import { DockToRightIcon, type Sheet, useMessages, useNarrowViewport, usePageSlot } from "@earendil-works/p4/v1/web";
import { TitleBarItem } from "@earendil-works/p4/v1/web/chrome";
import { CommandScopeMark } from "@earendil-works/p4/v1/web/kit";
import { type CSSProperties, createContext, type ReactNode, useCallback, useEffect, useMemo, useRef } from "react";
import styles from "./coding.module.css";
import { RailToggleItem } from "./contract.web.ts";
import { useDrawerSwipe } from "./drawer-swipe.ts";
import { messages } from "./messages.ts";
import { SidebarCommands } from "./pane-commands.tsx";
import type { RailFootProps } from "./rail-foot.tsx";
import { InboxTitleBarItem } from "./rail-inbox.tsx";
import { SearchTitleBarItem } from "./rail-search.tsx";
import { useRailWidth } from "./rail-width.ts";
import { codingWeb } from "./web-plugin.ts";

/**
 * Whether the person collapsed the desktop's sidebar, on this device: a stored page slot of its own, apart from the
 * rail's things switch, since how wide a window is belongs to the device.
 */
const Collapsed = codingWeb.pageSlot("sidebar-collapsed", {
	initial: false,
	stored: { version: 1, schema: bool() },
});

/** A drawer action returning to the previous screen closes the drawer's sheet first. */
const hidden = { kind: "hidden" } as const;
const expandedSidebar = { kind: "sidebar", collapsed: false } as const;
export const RailDisplay = createContext<RailFootProps["frame"] | typeof hidden>(expandedSidebar);

/**
 * Whether the main area shows without the rail beside it (a phone, its drawer open or not; a collapsed sidebar): its
 * screens then name what they show in the title bar.
 */
export const RailHidden = createContext(false);

/** The frame: the rail and the main area by the viewport. */
export function AppFrame({
	drawer: sheet,
	rail,
	foot,
	children,
}: {
	/** The phone drawer's sheet (`rail`), the app's frame's: the rail's Archive of the shown session closes it too. */
	readonly drawer: Sheet;
	readonly rail: ReactNode;
	/** The rail's foot gets the drawer's close action or the sidebar's collapsed state. */
	readonly foot: (frame: RailFootProps["frame"]) => ReactNode;
	readonly children: ReactNode;
}) {
	const narrow = useNarrowViewport();
	const [collapsed, setCollapsed] = usePageSlot(Collapsed);
	const { t } = useMessages(messages);
	const drawerOpen = sheet.isOpen("rail");
	const drawer = useMemo(() => ({ kind: "drawer" as const, close: sheet.close }), [sheet.close]);
	// Widened past the phone's form (a rotation, a resize) with the drawer open: it closes through its sheet, so no
	// invisible sheet keeps a history entry for Back to spend.
	useEffect(() => {
		if (!narrow && drawerOpen) sheet.close();
	}, [narrow, drawerOpen, sheet]);
	const { open } = sheet;
	const openDrawer = useCallback(() => open("rail"), [open]);
	const main = useRef<HTMLElement>(null);
	const swipe = useDrawerSwipe({ side: "start", within: main, enabled: narrow, open: drawerOpen, onOpen: openDrawer });
	// Opening the drawer (the toggle or a swipe) takes the focus from the main area: a field there keeping it (the
	// composer) leaves a phone's text caret handle floating over the drawer. Closing it gives the focus nothing back.
	const opening = drawerOpen || swipe.swiping;
	useEffect(() => {
		const focused = document.activeElement;
		// The page's focused element: the browser's, typed only as an `Element`.
		if (opening && focused instanceof HTMLElement && main.current?.contains(focused)) focused.blur();
	}, [opening]);
	// One toggle at both widths, the same element across them (it keeps the focus): the phone's drawer shown or hidden
	// (`expanded` while open), the desktop's sidebar expanded or collapsed to the compact rail. DockToRight's narrow
	// panel is on the physical left, as the sidebar.
	const expanded = narrow ? drawerOpen : !collapsed;
	const { close } = sheet;
	const button = useMemo(
		() => (
			<IconButton
				aria-expanded={expanded}
				aria-label={t(
					narrow ? (expanded ? "hideSidebar" : "showSidebar") : expanded ? "collapseRail" : "expandRail",
				)}
				data-coding-rail-toggle={expanded ? "expanded" : "collapsed"}
				density="compact"
				hierarchy="tertiary"
				onClick={narrow ? (expanded ? close : openDrawer) : () => setCollapsed(expanded)}
			>
				<DockToRightIcon />
			</IconButton>
		),
		[close, expanded, narrow, openDrawer, setCollapsed, t],
	);
	// One tree for both forms, the main area at the same place in it: a viewport crossing the phone's width keeps what
	// the main area shows mounted (a session's frame and its side pane's sheet, which moves to the desktop's pane).
	return (
		<div className={styles.app} data-coding-app={narrow ? "phone" : "desktop"}>
			<SidebarCommands
				collapsed={collapsed}
				drawerOpen={drawerOpen}
				narrow={narrow}
				openDrawer={openDrawer}
				setCollapsed={setCollapsed}
			/>
			{narrow ? null : <DesktopSidebar collapsed={collapsed} setCollapsed={setCollapsed} rail={rail} foot={foot} />}
			{/* The frame's start items lead the bar, before any screen's: the toggle, then Inbox; Search at its end. */}
			<TitleBarItem id={RailToggleItem}>{button}</TitleBarItem>
			<SearchTitleBarItem />
			<InboxTitleBarItem />
			<main className={styles.main} data-narrow={narrow ? "" : undefined} ref={main}>
				<RailHidden.Provider value={narrow || collapsed}>{children}</RailHidden.Provider>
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
								{/* Marked with the frame's command scope: the rail it shows is the app's (target §21). */}
								<CommandScopeMark>
									<Drawer.Title className={styles.drawerTitle}>{t("rail")}</Drawer.Title>
									<div className={styles.railScroll} data-coding-rail-scroll="">
										<RailDisplay.Provider value={drawerOpen ? drawer : hidden}>{rail}</RailDisplay.Provider>
									</div>
									{foot(drawer)}
								</CommandScopeMark>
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
	readonly foot: (frame: RailFootProps["frame"]) => ReactNode;
	readonly collapsed: boolean;
	readonly setCollapsed: (collapsed: boolean) => void;
}) {
	const { t } = useMessages(messages);
	const sidebar = useRef<HTMLElement>(null);
	const width = useRailWidth(sidebar);
	// The sidebar starts below the window's title row: the row's room above it is the title bar's (its items, the
	// window's drag), its hairline under the row as the tabs' beside it.
	return (
		<>
			<div
				className={styles.sidebarColumn}
				data-coding-sidebar-column=""
				data-collapsed={collapsed ? "" : undefined}
			>
				<TitleRowSpacer />
				<Sidebar.Root
					className={styles.sidebar}
					collapsed={collapsed}
					onCollapsedChange={setCollapsed}
					render={<aside aria-label={t("rail")} data-coding-sidebar="" ref={sidebar} />}
					style={width.width === undefined ? undefined : ({ "--rail-width": `${width.width}px` } as CSSProperties)}
				>
					{/* Collapsed, the rail stays mounted and only hidden (`.railContent`), so it keeps its holds, folds and
						    scroll position for its return. */}
					<div className={styles.railContent}>
						<Sidebar.Content data-coding-rail-scroll="">
							<RailDisplay.Provider value={collapsed ? hidden : expandedSidebar}>{rail}</RailDisplay.Provider>
						</Sidebar.Content>
					</div>
					<Sidebar.Footer>{foot({ kind: "sidebar", collapsed })}</Sidebar.Footer>
				</Sidebar.Root>
			</div>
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

/** A screen of the main area: below the window's title row, inset from the frame's edges as the chrome insets a view. */
export function Inset({ children }: { readonly children: ReactNode }) {
	return (
		<BelowTitleRow>
			<div className={styles.inset}>{children}</div>
		</BelowTitleRow>
	);
}

/**
 * Keeps the window's title row clear without adding a screen inset. Start and loading or error states keep
 * their own spacing; `Inset` adds the app's padding for other screens.
 */
export function BelowTitleRow({ children }: { readonly children: ReactNode }) {
	return (
		<div className={styles.belowTitleRow}>
			<TitleRowSpacer />
			{children}
		</div>
	);
}

/**
 * Empty space for dragging the window above a screen or the rail. It needs its own element since `--app-region`
 * inherits: marking the screen would make its content drag. Under a separate bar the spacer has no height.
 */
function TitleRowSpacer() {
	return <div className={styles.titleRow} data-coding-title-row="" />;
}
