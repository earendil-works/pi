// The built-in `PaneTabBar` and `PaneTab`: a tab group's band from 48rem over the model `pane-band.tsx` gathers, Elanor's
// tabs, one per pane, a group of one pane too, drawn as a code editor's view tabs (the look in `tab-bar.module.css`),
// each tab through the `PaneTab` token. Each tab is its pane's icon (`Pane.icon`, if it has one), its title (in italics
// while the group's pending tab, `PaneGroup.pending`: a double-click keeps it, `keep`), its dot while unseen
// (`Pane.unseen`, "New" for those who listen) and its × (Elanor's icon button) where the person may close it, the dot
// and × at its end (in one place where a pointer hovers, side by side on touch: `tab-bar.module.css`); the tab in use is
// the one the group shows. A press on a tab shows its pane and makes it the focus (also a press on the tab in use of a
// group not focused); a tab is dragged to reorder, move or split (its drag begins here), and a tab dropped on the band
// joins the group at the insertion mark. A tab's context menu starts with the items plugins add for it
// (`TabMenuActions`), a separator after them. Closing: the ×, a middle click, the tab's context menu, or the band's ⋯
// (Elanor's menu, the same items for the tab in use, reachable by keyboard and touch): Close, and with more than one
// tab Close others, Close to the right, Close all. The ⋯ lists the tabs in order above those actions (tab-menu.tsx).
// Right after the tabs, kept in sight however many there are, what the host shows
// at the group's end (`PaneLayoutProps.groupEnd`: a "+" adding a view). Closing asks the host (`onClose`), which closes
// them and moves the history; the menus close when the page traverses (`usePopup`). A tab is at least 60 px wide and
// grows with its title up to its maximum, then cuts it; tabs that don't fit scroll, the scroller fading at each edge
// where a tab is cut (`data-cut`). A top band of a layout drawing in the window's top row (`band`'s ref) fills the row
// over its group where its layout's tabs go up, its tabs and controls of their own height and shape at its bottom, on
// the row's bottom edge, kept in the row's free span over its group; the window drags from its empty parts, never from
// a tab (tab-bar.module.css).

import { IconButton, Tabs } from "@earendil-works/elanor-react";
import { CloseIcon, ContextMenu, useMessages, usePopup, useRegistry } from "@earendil-works/pi-roam/v1/web";
import { type ComponentType, Fragment, useLayoutEffect, useRef } from "react";
import { PaneTab, type PaneTabBarProps, PaneTabMenu, type PaneTabProps, TabMenuActions } from "./contract.web.ts";
import { messages } from "./messages.ts";
import styles from "./tab-bar.module.css";
import { closeItems, Unseen, UnseenLabel } from "./tab-menu.tsx";
import { actionsOf } from "./tab-menu-actions.ts";
import { menuItem, NoIcon, TabMenuItems } from "./tab-menu-items.tsx";

/** The built-in band over its model (see the file's head). */
export function PaneTabBarImpl({ band, tabs, focused, insertBefore, end, actions }: PaneTabBarProps) {
	const { t } = useMessages(messages);
	const scroller = useRef<HTMLDivElement>(null);
	useCutEdges(scroller);
	const active = tabs.find((tab) => tab.active);
	const insert = <span className={styles.insert} data-pane-insert="" />;
	return (
		<div
			{...band}
			className={styles.band}
			data-focused={focused ? "" : undefined}
			data-pane-solo={tabs.length === 1 ? tabs[0]!.pane : undefined}
		>
			<Tabs.Root className={styles.tabs} value={active?.pane ?? null}>
				<div className={styles.scroller} ref={scroller}>
					<Tabs.List aria-label={t("tabs")} className={styles.list}>
						{tabs.map((tab, index) => (
							<Fragment key={tab.pane}>
								{insertBefore === tab.pane ? insert : null}
								<PaneTab actions={actions} index={index} tab={tab} tabs={tabs} />
							</Fragment>
						))}
						{insertBefore === null ? insert : null}
					</Tabs.List>
				</div>
			</Tabs.Root>
			{end === undefined || end === null ? null : (
				<span className={styles.end} data-pane-group-end="">
					{end}
				</span>
			)}
			{active && (
				<PaneTabMenu
					tabs={tabs}
					shown={active.pane}
					onShow={(pane) => {
						scroller.current
							?.querySelector(`[data-pane-tab="${CSS.escape(pane)}"]`)
							?.scrollIntoView({ block: "nearest", inline: "nearest" });
						actions.show(pane);
					}}
					onClose={actions.close}
				/>
			)}
		</div>
	);
}

/**
 * The built-in tab with its context menu: the plugins' items for this tab (`TabMenuItems`), then `closeItems`; the menu
 * closes when the page traverses (`usePopup`).
 */
export function PaneTabImpl({ tab, index, tabs, actions }: PaneTabProps) {
	const { t } = useMessages(messages);
	const popup = usePopup();
	const { pane } = tab;
	return (
		<ContextMenu.Root popup={popup}>
			<ContextMenu.Trigger
				render={
					<span
						{...tab.mark}
						className={styles.tab}
						data-active={tab.active ? "" : undefined}
						data-pane-pending={tab.pending ? "" : undefined}
					/>
				}
			>
				{/* A press, not Tabs' value change: a press on the tab in use still makes its pane the focus. */}
				<Tabs.Tab
					className={styles.tabButton}
					value={pane}
					onAuxClick={(event) => {
						if (event.button === MIDDLE && tab.closable) actions.close([pane]);
					}}
					onClick={() => actions.show(pane)}
					onDoubleClick={() => {
						if (tab.pending) actions.keep(pane);
					}}
					onPointerDown={(event) => actions.drag(pane, event)}
				>
					<PaneIcon icon={tab.icon} />
					<span className={styles.title} data-pane-title="">
						{tab.title}
					</span>
					<UnseenLabel pane={tab} />
				</Tabs.Tab>
				{tab.closable || tab.unseen ? (
					<span className={styles.trail}>
						<Unseen pane={tab} />
						{tab.closable ? (
							<IconButton
								aria-label={t("close", tab.title)}
								className={styles.close}
								data-pane-close={pane}
								onClick={() => actions.close([pane])}
							>
								<CloseIcon />
							</IconButton>
						) : null}
					</span>
				) : null}
			</ContextMenu.Trigger>
			<ContextMenu.Portal>
				<ContextMenu.Positioner>
					<ContextMenu.Popup data-pane-menu={pane}>
						<TabContextItems
							actions={actions}
							close={() => popup.onOpenChange(false)}
							index={index}
							tab={tab}
							tabs={tabs}
						/>
					</ContextMenu.Popup>
				</ContextMenu.Positioner>
			</ContextMenu.Portal>
		</ContextMenu.Root>
	);
}

/** What the tab's open context menu holds: mounted with it, so no plugin's `appliesTo` runs for a closed one. */
function TabContextItems({ tab, index, tabs, actions, close }: PaneTabProps & { readonly close: () => void }) {
	const { t } = useMessages(messages);
	const offered = actionsOf(useRegistry(TabMenuActions), tab.shows).length > 0;
	return (
		<>
			<TabMenuItems close={close} shows={tab.shows}>
				{(items) => (
					<>
						{items.map(menuItem)}
						<ContextMenu.Separator />
					</>
				)}
			</TabMenuItems>
			{closeItems(index, tabs).map((item) => (
				<ContextMenu.Item
					disabled={item.disabled}
					icon={offered ? <NoIcon /> : undefined}
					key={item.label}
					onClick={() => actions.close(item.closes())}
				>
					{t(item.label)}
				</ContextMenu.Item>
			))}
		</>
	);
}

/** A tab's icon before its title, if it has one; decorative: the title names the tab. */
function PaneIcon({ icon: Icon }: { readonly icon: ComponentType | undefined }) {
	if (Icon === undefined) return null;
	return (
		<span aria-hidden="true" className={styles.icon}>
			<Icon />
		</span>
	);
}

/** The middle mouse button. */
const MIDDLE = 1;

/**
 * Marks on `scroller` the edges where a tab is cut (`data-cut`: `left`, `right` or both),
 * following its scroll and the sizes of it and its tabs' list; no render, the attribute alone. Before the first paint.
 */
function useCutEdges(scroller: { readonly current: HTMLElement | null }): void {
	useLayoutEffect(() => {
		const element = scroller.current;
		if (element === null) return;
		const list = element.firstElementChild;
		if (list === null) return;
		const mark = () => {
			// WebKit rounds scrollWidth and clientWidth separately at fractional zoom. Compare the rendered
			// edges and allow a pixel for rounding at the end of a scroll, as on the phone strip.
			const viewport = element.getBoundingClientRect();
			const tabs = list.getBoundingClientRect();
			const left = tabs.left < viewport.left - 1;
			const right = tabs.right > viewport.right + 1;
			const cut = left ? (right ? "left right" : "left") : right ? "right" : null;
			if (element.getAttribute("data-cut") === cut) return;
			if (cut === null) element.removeAttribute("data-cut");
			else element.setAttribute("data-cut", cut);
		};
		const resized = new ResizeObserver(mark);
		resized.observe(element);
		resized.observe(list);
		element.addEventListener("scroll", mark, { passive: true });
		mark();
		return () => {
			resized.disconnect();
			element.removeEventListener("scroll", mark);
		};
	}, [scroller]);
}
