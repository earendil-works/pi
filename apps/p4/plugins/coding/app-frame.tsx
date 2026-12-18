// The coding frame: keeps the main area mounted across desktop and phone layouts.
// The rail stays mounted at both widths (collapsed, the sidebar only hides it; closed, the drawer keeps it, hidden and
// inert), so what it holds, its folds and its scroll position wait for its return and reopening sends nothing. The
// phone drawer is a sheet, so Back closes it before leaving the screen. A phone's title bar item opens the rail (in a
// shared bar, before the host's switcher); on a desktop the sidebar's collapse control is in its foot. While the
// rail is out of view (a phone, a collapsed sidebar) the main area's screens name themselves in the title bar
// (`RailHidden`, `screen-title.tsx`); the expanded rail selects what shows, so the bar names nothing then.
// With `extendIntoTitleBar`, the chrome's items sit at the row's end if it grants the request. A session's
// tabs go up into the row where they have room. Other screens leave it empty (`TitleRowSpacer`). In a browser the
// rail starts at the top if the row is free across its width. In a native window the entire app starts below the bar.

import { Drawer, IconButton, Sidebar } from "@earendil-works/elanor-react";
import { bool } from "@earendil-works/p4/v1";
import {
	DockToRightIcon,
	MenuIcon,
	useMessages,
	useNarrowViewport,
	usePageSlot,
	useSheet,
} from "@earendil-works/p4/v1/web";
import { TitleBarItem, useSharedPhoneBar, useTitleRow } from "@earendil-works/p4/v1/web/chrome";
import { CommandMenuButton } from "@earendil-works/p4/v1/web/commands";
import { CommandScopeMark } from "@earendil-works/p4/v1/web/kit";
import {
	type CSSProperties,
	createContext,
	type ReactNode,
	type RefObject,
	useCallback,
	useEffect,
	useLayoutEffect,
	useMemo,
	useRef,
} from "react";
import styles from "./coding.module.css";
import { messages } from "./messages.ts";
import { SidebarCommands } from "./pane-commands.tsx";
import type { RailFootProps } from "./rail-foot.tsx";
import { SharedNavigation } from "./rail-inbox.tsx";
import { useRailSwipe } from "./rail-swipe.ts";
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

/** Where the rail is visible. The drawer has a sheet entry that a same-address navigation first closes. */
export const RailDisplay = createContext<"sidebar" | "drawer" | "hidden">("sidebar");

/** The visible rail's scroller, so the search disclosure can return to the browse position. */
export const RailScroll = createContext<RefObject<HTMLDivElement | null> | null>(null);

/**
 * Whether the main area shows without the rail beside it (a phone, its drawer open or not; a collapsed sidebar): its
 * screens then name what they show in the title bar.
 */
export const RailHidden = createContext(false);

/** The frame: the rail and the main area by the viewport. */
export function AppFrame({
	rail,
	foot,
	children,
}: {
	readonly rail: ReactNode;
	/** The rail's foot, with what the frame gives it: its form, the drawer's close, the sidebar's collapse control. */
	readonly foot: (frame: RailFootProps["frame"]) => ReactNode;
	readonly children: ReactNode;
}) {
	const narrow = useNarrowViewport();
	const [collapsed, setCollapsed] = usePageSlot(Collapsed);
	const sheet = useSheet();
	const drawerScroll = useRef<HTMLDivElement>(null);
	const { t } = useMessages(messages);
	const drawerOpen = sheet.isOpen("rail");
	// Widened past the phone's form (a rotation, a resize) with the drawer open: it closes through its sheet, so no
	// invisible sheet keeps a history entry for Back to spend.
	useEffect(() => {
		if (!narrow && drawerOpen) sheet.close();
	}, [narrow, drawerOpen, sheet]);
	const { open } = sheet;
	const openDrawer = useCallback(() => open("rail"), [open]);
	const shared = useSharedPhoneBar();
	const belowBar = shared ? styles.belowBar : undefined;
	const swipe = useRailSwipe({ enabled: narrow, open: drawerOpen, onOpen: openDrawer });
	// Opening the drawer (☰ or a swipe) takes the focus from the main area: a field there keeping it (the
	// composer) leaves a phone's text caret handle floating over the drawer. Closing it gives the focus nothing back.
	const opening = drawerOpen || swipe.swiping;
	useEffect(() => {
		const focused = document.activeElement;
		// The page's focused element: the browser's, typed only as an `Element`.
		if (opening && focused instanceof HTMLElement && swipe.main.current?.contains(focused)) focused.blur();
	}, [opening, swipe.main]);
	// DockToRight is the same glyph as on the desktop sidebar: its narrow panel is on the physical left.
	const button = useMemo(
		() =>
			narrow ? (
				<IconButton
					aria-label={t("openRail")}
					className={shared ? undefined : styles.railOpen}
					data-coding-rail-open=""
					density={shared ? "default" : "compact"}
					hierarchy="tertiary"
					onClick={openDrawer}
				>
					{shared ? <DockToRightIcon /> : <MenuIcon />}
				</IconButton>
			) : null,
		[narrow, openDrawer, shared, t],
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
			{shared ? <SharedNavigation rail={button} /> : narrow ? <TitleBarItem>{button}</TitleBarItem> : null}
			<main className={styles.main} data-narrow={narrow ? "" : undefined} ref={swipe.main}>
				<RailHidden.Provider value={narrow || collapsed}>{children}</RailHidden.Provider>
			</main>
			{narrow ? (
				<Drawer.Root
					onOpenChange={(open) => (open ? undefined : sheet.close())}
					open={opening}
					swipeDirection="left"
				>
					<Drawer.Portal keepMounted>
						<Drawer.Backdrop className={belowBar} ref={swipe.backdrop} />
						<Drawer.Viewport className={belowBar}>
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
									<div className={styles.railHead} data-coding-rail-head="">
										<span className={styles.railSearch}>
											<CommandMenuButton onPress={sheet.close} />
										</span>
									</div>
									<div className={styles.railScroll} data-coding-rail-scroll="" ref={drawerScroll}>
										<RailDisplay.Provider value={drawerOpen ? "drawer" : "hidden"}>
											<RailScroll.Provider value={drawerScroll}>{rail}</RailScroll.Provider>
										</RailDisplay.Provider>
									</div>
									{foot({ kind: "drawer", close: sheet.close })}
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
	const scroll = useRef<HTMLDivElement>(null);
	const width = useRailWidth(sidebar);
	const row = useTitleRow();
	// The chrome's slots sit on the right even in RTL, and a plugin's items can reach the rail on the left too.
	// Follow the rail's actual width (text scaling can change it without a render) and the row's regions.
	useLayoutEffect(() => {
		const element = sidebar.current;
		if (element === null || row === null) return;
		const place = () => {
			const { left, right } = element.getBoundingClientRect();
			const free = row.free().some((span) => span.left <= left && right <= span.right);
			element.toggleAttribute("data-row-free", free);
		};
		const observer = new ResizeObserver(place);
		observer.observe(element, { box: "border-box" });
		const unwatch = row.watch(place);
		place();
		return () => {
			unwatch();
			observer.disconnect();
			element.removeAttribute("data-row-free");
		};
	}, [row]);
	return (
		<>
			<Sidebar.Root
				className={styles.sidebar}
				collapsed={collapsed}
				onCollapsedChange={setCollapsed}
				render={<aside aria-label={t("rail")} data-coding-sidebar="" ref={sidebar} />}
				style={width.width === undefined ? undefined : ({ "--rail-width": `${width.width}px` } as CSSProperties)}
			>
				<TitleRowSpacer />
				{/* Collapsed, the rail stays mounted and only hidden (`.railContent`), so it keeps its holds, folds and
					    scroll position for its return. */}
				<div className={styles.railContent}>
					<Sidebar.Content data-coding-rail-scroll="" ref={scroll}>
						<RailDisplay.Provider value={collapsed ? "hidden" : "sidebar"}>
							<RailScroll.Provider value={scroll}>{rail}</RailScroll.Provider>
						</RailDisplay.Provider>
					</Sidebar.Content>
				</div>
				<Sidebar.Footer>
					{foot({
						kind: "sidebar",
						collapsed,
						// Inside the sidebar, so the control is the sidebar's; the same element in both states, so the focus
						// stays on it.
						collapse: (
							<Sidebar.Trigger
								aria-expanded={!collapsed}
								aria-label={t(collapsed ? "expandRail" : "collapseRail")}
								// biome-ignore lint/a11y/useValidAriaValues: omit Elanor’s default toggle state; this disclosure announces aria-expanded instead.
								aria-pressed={undefined}
								className={styles.collapse}
								data-coding-rail-collapse=""
							>
								<DockToRightIcon aria-hidden="true" />
							</Sidebar.Trigger>
						),
					})}
				</Sidebar.Footer>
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

/** A screen of the main area: below the window's title row, inset from the frame's edges as the chrome insets a view. */
export function Inset({ children }: { readonly children: ReactNode }) {
	return (
		<BelowTitleRow>
			<div className={styles.inset}>{children}</div>
		</BelowTitleRow>
	);
}

/**
 * Keeps the window's title row clear without adding a screen inset. Start, Inbox and loading or error states keep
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
