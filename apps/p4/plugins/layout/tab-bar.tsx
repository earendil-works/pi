// The built-in `PaneTabBar` and `PaneTab`: a tab group's band from 48rem over the model `pane-band.tsx` gathers, Elanor's
// tabs, one per pane, a group of one pane too, drawn as a code editor's view tabs (the look in `tab-bar.module.css`),
// each tab through the `PaneTab` token. Each tab is its pane's icon (`Pane.icon`, if it has one), its title (in italics
// while the group's pending tab, `PaneGroup.pending`: a double-click keeps it, `keep`), its dot while unseen
// (`Pane.unseen`, "New" for those who listen) and its × (Elanor's icon button) where the person may close it, the dot
// and × at its end (in one place where a pointer hovers, side by side on touch: `tab-bar.module.css`); the tab in use is
// the one the group shows. A press on a tab shows its pane and makes it the focus (also a press on the tab in use of a
// group not focused); a tab is dragged to reorder, move or split (its drag begins here), and a tab dropped on the band
// joins the group at the insertion mark. Closing: the ×, a middle click, the tab's context menu, or the band's ⋯
// (Elanor's menu, the same items for the tab in use, reachable by keyboard and touch): Close, and with more than one
// tab Close others, Close to the right, Close all. A band wider than its group scrolls, with "+n" listing the tabs out
// of sight (Elanor's menu) to show one. Right after the tabs, kept in sight however many there are, what the host shows
// at the group's end (`PaneLayoutProps.groupEnd`: a "+" adding a view). Closing asks the host (`onClose`), which closes
// them and moves the history; the menus close when the page traverses (`usePopup`). A tab is at least 60 px wide and
// grows with its title up to its maximum, then cuts it; tabs that don't fit scroll, the scroller fading at each edge
// where a tab is cut (`data-cut`). A top band of a layout drawing in the window's top row (`band`'s ref) fills the row
// over its group where its layout's tabs go up, its tabs and controls of their own height and shape at its bottom, on
// the row's bottom edge, kept in the row's free span over its group; the window drags from its empty parts, never from
// a tab (tab-bar.module.css).

import { Button, IconButton, Tabs } from "@earendil-works/elanor-react";
import {
	CloseIcon,
	ContextMenu,
	ExpandMoreIcon,
	Menu,
	MoreHorizIcon,
	useMessages,
	usePopup,
} from "@earendil-works/p4/v1/web";
import { type ComponentType, Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { PaneTab, type PaneTabBarProps, type PaneTabModel, type PaneTabProps } from "./contract.web.ts";
import { messages } from "./messages.ts";
import styles from "./tab-bar.module.css";
import type { PaneId } from "./tree.ts";

/** The built-in band over its model (see the file's head). */
export function PaneTabBarImpl({ band, tabs, focused, insertBefore, end, actions }: PaneTabBarProps) {
	const { t } = useMessages(messages);
	const scroller = useRef<HTMLDivElement>(null);
	const hidden = useHiddenTabs(scroller, tabs);
	useCutEdges(scroller);
	// Whether a tab has a closable one to its right, from one walk: the band renders on every drag move.
	const lastClosable = tabs.findLastIndex((tab) => tab.closable);
	const active = tabs.findIndex((tab) => tab.active);
	const insert = <span className={styles.insert} data-pane-insert="" />;
	return (
		<div
			{...band}
			className={styles.band}
			data-focused={focused ? "" : undefined}
			data-pane-solo={tabs.length === 1 ? tabs[0]!.pane : undefined}
		>
			<Tabs.Root className={styles.tabs} value={active === -1 ? null : tabs[active]!.pane}>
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
			{hidden.length === 0 ? null : <HiddenTabs hidden={hidden} onShow={actions.show} />}
			{lastClosable === -1 || active === -1 ? null : (
				<GroupMenu index={active} onClose={actions.close} tabs={tabs} />
			)}
		</div>
	);
}

/** The built-in tab with its context menu (`closeItems`); the menu closes when the page traverses (`usePopup`). */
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
						{closeItems(index, tabs).map((item) => (
							<ContextMenu.Item
								disabled={item.disabled}
								key={item.label}
								onClick={() => actions.close(item.closes())}
							>
								{t(item.label)}
							</ContextMenu.Item>
						))}
					</ContextMenu.Popup>
				</ContextMenu.Positioner>
			</ContextMenu.Portal>
		</ContextMenu.Root>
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

/** What a dot or a "New" reads of a pane: its id and whether it is new to the person (a `Pane`, a `PaneTabModel`). */
type Seen = { readonly pane: PaneId; readonly unseen?: boolean };

/** A pane's dot while it is new to the person (no dot otherwise); decorative: `UnseenLabel` in its tab says it. */
export function Unseen({ pane }: { readonly pane: Seen }) {
	if (pane.unseen !== true) return null;
	return <span aria-hidden="true" className={styles.unseen} data-pane-unseen={pane.pane} />;
}

/** "New" after a tab's or chip's title while its pane is new to the person, for those who listen only. */
export function UnseenLabel({ pane }: { readonly pane: Seen }) {
	const { t } = useMessages(messages);
	if (pane.unseen !== true) return null;
	return <span className={styles.unseenLabel}>, {t("unseen")}</span>;
}

/** The band's ⋯ at its end: `closeItems` for the tab in use (at `index` among `tabs`). */
function GroupMenu(props: {
	readonly index: number;
	readonly tabs: readonly PaneTabModel[];
	readonly onClose: (panes: readonly PaneId[]) => void;
}) {
	const { t } = useMessages(messages);
	const popup = usePopup();
	const { index, tabs, onClose } = props;
	return (
		<Menu.Root popup={popup}>
			<Menu.Trigger
				render={
					<IconButton aria-label={t("groupMenu")} className={styles.menu} data-pane-group-menu="">
						<MoreHorizIcon />
					</IconButton>
				}
			/>
			<Menu.Portal>
				<Menu.Positioner align="end" sideOffset={4}>
					<Menu.Popup data-pane-menu={tabs[index]!.pane}>
						{closeItems(index, tabs).map((item) => (
							<Menu.Item disabled={item.disabled} key={item.label} onClick={() => onClose(item.closes())}>
								{t(item.label)}
							</Menu.Item>
						))}
					</Menu.Popup>
				</Menu.Positioner>
			</Menu.Portal>
		</Menu.Root>
	);
}

/**
 * One item of a tab's close menu: its text's key, whether it is offered disabled, and the closable panes it closes,
 * found at the click.
 */
type CloseItem = {
	readonly label: "closeTab" | "closeOthers" | "closeRight" | "closeAll";
	readonly disabled: boolean;
	readonly closes: () => readonly PaneId[];
};

/**
 * The close menu of the tab at `index` among the band's `tabs`: Close (disabled where it can't close); with more than
 * one tab also Close others, Close to the right (disabled without a closable tab to its right) and Close all. Each
 * item's panes are found at its click: a band renders on every drag move, and its menus' items render with it while
 * closed.
 */
function closeItems(index: number, tabs: readonly PaneTabModel[]): readonly CloseItem[] {
	const tab = tabs[index]!;
	const close: CloseItem = { label: "closeTab", disabled: !tab.closable, closes: () => [tab.pane] };
	if (tabs.length === 1) return [close];
	const right = tabs.slice(index + 1);
	return [
		close,
		{ label: "closeOthers", disabled: false, closes: () => closable(tabs.filter((other) => other !== tab)) },
		{ label: "closeRight", disabled: !right.some((other) => other.closable), closes: () => closable(right) },
		{ label: "closeAll", disabled: false, closes: () => closable(tabs) },
	];
}

/** "+n": the tabs out of sight, one shown on a pick. */
function HiddenTabs(props: { readonly hidden: readonly PaneTabModel[]; readonly onShow: (pane: PaneId) => void }) {
	const { t } = useMessages(messages);
	const popup = usePopup();
	const { hidden } = props;
	return (
		<Menu.Root popup={popup}>
			<Menu.Trigger
				render={
					<Button
						className={styles.more}
						hierarchy="tertiary"
						density="compact"
						iconEnd={<ExpandMoreIcon aria-hidden />}
						data-pane-more=""
						aria-label={t("hiddenTabs", hidden.length)}
					/>
				}
			>
				+{hidden.length}
			</Menu.Trigger>
			<Menu.Portal>
				<Menu.Positioner align="end" sideOffset={4}>
					<Menu.Popup>
						{hidden.map((tab) => (
							<Menu.Item key={tab.pane} data-pane-hidden={tab.pane} onClick={() => props.onShow(tab.pane)}>
								{tab.title}
							</Menu.Item>
						))}
					</Menu.Popup>
				</Menu.Positioner>
			</Menu.Portal>
		</Menu.Root>
	);
}

/** The middle mouse button. */
const MIDDLE = 1;

/** Of `tabs`, the panes the person may close. */
function closable(tabs: readonly PaneTabModel[]): readonly PaneId[] {
	return tabs.flatMap((tab) => (tab.closable ? [tab.pane] : []));
}

/**
 * The tabs of `tabs` (the tabs drawn) out of sight in `scroller` (scrolled out of its width), following its scroll and
 * size, and the tabs drawn: a tab no longer drawn is never among them, also before the observer of the new set speaks.
 */
function useHiddenTabs(
	scroller: { readonly current: HTMLElement | null },
	tabs: readonly PaneTabModel[],
): readonly PaneTabModel[] {
	const [out, setOut] = useState<ReadonlySet<PaneId>>(NONE_OUT);
	useEffect(() => {
		const element = scroller.current;
		if (element === null) return;
		const seen = new Set<PaneId>();
		// An observer of an earlier set of tabs says nothing once replaced.
		let live = true;
		const observer = new IntersectionObserver(
			(entries) => {
				if (!live) return;
				for (const entry of entries) {
					// A tab's element carries its pane's id (`data-pane-tab`): read back as one here.
					const pane = (entry.target as HTMLElement).dataset.paneTab as PaneId | undefined;
					if (pane === undefined) continue;
					if (entry.intersectionRatio < 1) seen.add(pane);
					else seen.delete(pane);
				}
				setOut(new Set(seen));
			},
			{ root: element, threshold: [1] },
		);
		// The tabs drawn now, each by its pane's id: a new set observes its own elements.
		for (const tab of tabs) {
			const drawn = element.querySelector(`[data-pane-tab="${CSS.escape(tab.pane)}"]`);
			if (drawn !== null) observer.observe(drawn);
		}
		return () => {
			live = false;
			observer.disconnect();
		};
	}, [scroller, tabs]);
	return useMemo(() => tabs.filter((tab) => out.has(tab.pane)), [tabs, out]);
}

const NONE_OUT: ReadonlySet<PaneId> = new Set();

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
			// At fractional zoom WebKit can round scrollWidth and clientWidth differently even when the edges coincide.
			const viewport = element.getBoundingClientRect();
			const tabs = list.getBoundingClientRect();
			const left = tabs.left < viewport.left - 0.5;
			const right = tabs.right > viewport.right + 0.5;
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
