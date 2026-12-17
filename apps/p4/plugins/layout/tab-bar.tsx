// A tab group's band from 48rem (`pane-splits.tsx`): Elanor's tabs, one per pane, a group of one pane too, drawn as a
// code editor's view tabs (the look in `tab-bar.module.css`). Each tab is its pane's icon (`Pane.Icon`, if it has one),
// its title (in italics while the group's pending tab, `PaneGroup.pending`: a double-click keeps it, `onKeep`), its dot
// while unseen (`Pane.unseen`, "New" for those who listen) and its × (Elanor's icon button) where the person may close
// it, the dot and × at its end (in one place where a pointer hovers, side by side on touch: `tab-bar.module.css`); the
// tab in use is the one the group shows. A press on a tab shows its pane and makes it the focus (also a press on the
// tab in use of a group not focused); a tab is dragged to reorder, move or split (its drag begins here), and a tab
// dropped on the band joins the group at the insertion mark. Closing: the ×, a middle click, the tab's context menu, or
// the band's ⋯ (Elanor's menu, the same items for the tab in use, reachable by keyboard and touch): Close, and with
// more than one tab Close others, Close to the right, Close all. A band wider than its group scrolls, with "+n" listing
// the tabs out of sight (Elanor's menu) to show one. Right after the tabs, kept in sight however many there are, what
// the host shows at the group's end (`PaneLayoutProps.groupEnd`: a "+" adding a view). Closing asks the host
// (`onClose`), which closes them and moves the history; the menus close when the page traverses (`usePopup`). A tab is
// at least 60 px wide and grows with its title up to its maximum, then cuts it; tabs that don't fit scroll, the
// scroller fading at each edge where a tab is cut (`data-cut`). A top band of a layout drawing in the window's top row
// (`topBand`, its ref) fills the row over its group where its layout's tabs go up, its tabs and controls of their own
// height and shape at its bottom, on the row's bottom edge, kept in the row's free span over its group; the window
// drags from its empty parts, never from a tab (tab-bar.module.css).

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
import {
	Fragment,
	type ReactNode,
	type PointerEvent as ReactPointerEvent,
	type RefCallback,
	useEffect,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import type { Pane } from "./contract.web.ts";
import { messages } from "./messages.ts";
import styles from "./tab-bar.module.css";
import type { PaneGroup, PaneId } from "./tree.ts";

/** What a group's band takes from its layout. */
export type TabBarProps = {
	readonly group: PaneGroup;
	readonly panes: ReadonlyMap<PaneId, Pane>;
	/** The tab in use as drawn: the group's active one where the host lists it, else its first listed tab. */
	readonly inUse: PaneId | undefined;
	/** Whether the layout's focused pane is in this group: only then the tab in use is framed in blue, its title full. */
	readonly focused: boolean;
	/** Where a tab dragged over this band would drop (before that tab; `null`: after the last), shown as a mark. */
	readonly insertBefore: PaneId | null | undefined;
	readonly onShow: (pane: PaneId) => void;
	readonly onClose: (panes: readonly PaneId[]) => void;
	readonly onKeep: (pane: PaneId) => void;
	readonly onDrag: (pane: PaneId, event: ReactPointerEvent) => void;
	/** What the host shows right after the tabs (`PaneLayoutProps.groupEnd`). */
	readonly end: ReactNode;
	/**
	 * A top band's (`PaneLayoutProps.titleRow`): its ref, by which the layout places it in the window's top row or
	 * leaves it in its group (the file's head). `undefined`: a band as any.
	 */
	readonly topBand: RefCallback<HTMLElement> | undefined;
};

/** A group's band (see the file's head). */
export function TabBar({
	group,
	panes,
	inUse,
	focused,
	insertBefore,
	onShow,
	onClose,
	onKeep,
	onDrag,
	end,
	topBand,
}: TabBarProps) {
	const { t } = useMessages(messages);
	const scroller = useRef<HTMLDivElement>(null);
	// The tabs drawn: the group's whose panes the host supplies (one array while both stay: the band renders on every
	// drag move).
	const shown = useMemo(() => group.tabs.filter((tab) => panes.has(tab)), [group.tabs, panes]);
	const hidden = useHiddenTabs(scroller, shown, panes);
	useCutEdges(scroller);
	// Whether a tab has a closable one to its right, from one walk: the band renders on every drag move.
	const lastClosable = shown.findLastIndex((tab) => panes.get(tab)!.closable);
	const active = inUse === undefined ? -1 : shown.indexOf(inUse);
	const insert = <span className={styles.insert} data-pane-insert="" />;
	return (
		<div
			className={styles.band}
			data-focused={focused ? "" : undefined}
			data-pane-solo={shown.length === 1 ? shown[0] : undefined}
			data-pane-tabs=""
			data-top-band={topBand === undefined ? undefined : ""}
			ref={topBand}
		>
			<Tabs.Root className={styles.tabs} value={inUse ?? null}>
				<div className={styles.scroller} ref={scroller}>
					<Tabs.List aria-label={t("tabs")} className={styles.list}>
						{shown.map((tab, index) => (
							<Fragment key={tab}>
								{insertBefore === tab ? insert : null}
								<PaneTab
									pane={tab}
									index={index}
									shown={shown}
									panes={panes}
									active={tab === inUse}
									pending={tab === group.pending}
									closesRight={index < lastClosable}
									onShow={onShow}
									onClose={onClose}
									onKeep={onKeep}
									onDrag={onDrag}
								/>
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
			{hidden.length === 0 ? null : <HiddenTabs hidden={hidden} onShow={onShow} />}
			{lastClosable === -1 || active === -1 ? null : (
				<GroupMenu
					pane={shown[active]!}
					index={active}
					shown={shown}
					panes={panes}
					closesRight={active < lastClosable}
					onClose={onClose}
				/>
			)}
		</div>
	);
}

/** One tab with its context menu (`closeItems`); the menu closes when the page traverses (`usePopup`). */
function PaneTab({
	pane,
	index,
	shown,
	panes,
	active,
	pending,
	closesRight,
	onShow,
	onClose,
	onKeep,
	onDrag,
}: {
	readonly pane: PaneId;
	readonly index: number;
	readonly shown: readonly PaneId[];
	readonly panes: ReadonlyMap<PaneId, Pane>;
	readonly active: boolean;
	/** Whether it is its group's pending tab. */
	readonly pending: boolean;
	/** Whether a closable tab is to its right (Close to the right is offered). */
	readonly closesRight: boolean;
	readonly onShow: (pane: PaneId) => void;
	readonly onClose: (panes: readonly PaneId[]) => void;
	readonly onKeep: (pane: PaneId) => void;
	readonly onDrag: (pane: PaneId, event: ReactPointerEvent) => void;
}) {
	const { t } = useMessages(messages);
	const popup = usePopup();
	const tab = panes.get(pane)!;
	return (
		<ContextMenu.Root popup={popup}>
			<ContextMenu.Trigger
				render={
					<span
						className={styles.tab}
						data-active={active ? "" : undefined}
						data-pane-pending={pending ? "" : undefined}
						data-pane-tab={pane}
					/>
				}
			>
				{/* A press, not Tabs' value change: a press on the tab in use still makes its pane the focus. */}
				<Tabs.Tab
					className={styles.tabButton}
					value={pane}
					onAuxClick={(event) => {
						if (event.button === MIDDLE && tab.closable) onClose([pane]);
					}}
					onClick={() => onShow(pane)}
					onDoubleClick={() => {
						if (pending) onKeep(pane);
					}}
					onPointerDown={(event) => onDrag(pane, event)}
				>
					<PaneIcon pane={tab} />
					<span className={styles.title} data-pane-title="">
						{tab.title}
					</span>
					<UnseenLabel pane={tab} />
				</Tabs.Tab>
				{tab.closable || tab.unseen === true ? (
					<span className={styles.trail}>
						<Unseen pane={tab} />
						{tab.closable ? (
							<IconButton
								aria-label={t("close", tab.title)}
								className={styles.close}
								data-pane-close={pane}
								onClick={() => onClose([pane])}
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
						{closeItems(pane, index, shown, panes, closesRight).map((item) => (
							<ContextMenu.Item disabled={item.disabled} key={item.label} onClick={() => onClose(item.closes())}>
								{t(item.label)}
							</ContextMenu.Item>
						))}
					</ContextMenu.Popup>
				</ContextMenu.Positioner>
			</ContextMenu.Portal>
		</ContextMenu.Root>
	);
}

/** A pane's icon before its title, if it has one; decorative: the title names the tab. */
function PaneIcon({ pane }: { readonly pane: Pane }) {
	const { icon: Icon } = pane;
	if (Icon === undefined) return null;
	return (
		<span aria-hidden="true" className={styles.icon}>
			<Icon />
		</span>
	);
}

/** A pane's dot while it is new to the person (no dot otherwise); decorative: `UnseenLabel` in its tab says it. */
export function Unseen({ pane }: { readonly pane: Pane }) {
	if (pane.unseen !== true) return null;
	return <span aria-hidden="true" className={styles.unseen} data-pane-unseen={pane.pane} />;
}

/** "New" after a tab's or chip's title while its pane is new to the person, for those who listen only. */
export function UnseenLabel({ pane }: { readonly pane: Pane }) {
	const { t } = useMessages(messages);
	if (pane.unseen !== true) return null;
	return <span className={styles.unseenLabel}>, {t("unseen")}</span>;
}

/** The band's ⋯ at its end: `closeItems` for the tab in use (`pane`). */
function GroupMenu(props: {
	readonly pane: PaneId;
	readonly index: number;
	readonly shown: readonly PaneId[];
	readonly panes: ReadonlyMap<PaneId, Pane>;
	readonly closesRight: boolean;
	readonly onClose: (panes: readonly PaneId[]) => void;
}) {
	const { t } = useMessages(messages);
	const popup = usePopup();
	const { pane, index, shown, panes, closesRight, onClose } = props;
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
					<Menu.Popup data-pane-menu={pane}>
						{closeItems(pane, index, shown, panes, closesRight).map((item) => (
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
 * The close menu of tab `pane` (at `index` among the group's `shown` tabs): Close (disabled where it can't close); with
 * more than one tab also Close others, Close to the right (disabled without a closable tab to its right,
 * `closesRight`) and Close all. Each item's panes are found at its click: a band renders on every drag move, and its
 * menus' items render with it while closed.
 */
function closeItems(
	pane: PaneId,
	index: number,
	shown: readonly PaneId[],
	panes: ReadonlyMap<PaneId, Pane>,
	closesRight: boolean,
): readonly CloseItem[] {
	const close: CloseItem = {
		label: "closeTab",
		disabled: panes.get(pane)?.closable !== true,
		closes: () => [pane],
	};
	if (shown.length === 1) return [close];
	return [
		close,
		{
			label: "closeOthers",
			disabled: false,
			closes: () =>
				closable(
					panes,
					shown.filter((other) => other !== pane),
				),
		},
		{ label: "closeRight", disabled: !closesRight, closes: () => closable(panes, shown.slice(index + 1)) },
		{ label: "closeAll", disabled: false, closes: () => closable(panes, shown) },
	];
}

/** "+n": the tabs out of sight, one shown on a pick. */
function HiddenTabs(props: { readonly hidden: readonly Pane[]; readonly onShow: (pane: PaneId) => void }) {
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
						{hidden.map((pane) => (
							<Menu.Item key={pane.pane} data-pane-hidden={pane.pane} onClick={() => props.onShow(pane.pane)}>
								{pane.title}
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

/** Of `closed`, the panes the person may close. */
function closable(panes: ReadonlyMap<PaneId, Pane>, closed: readonly PaneId[]): readonly PaneId[] {
	return closed.filter((pane) => panes.get(pane)?.closable === true);
}

/**
 * The panes of `tabs` (the tabs drawn, each one of `panes`) out of sight in `scroller` (scrolled out of its width),
 * following its scroll and size, and the tabs drawn: a tab no longer drawn is never among them, also before the
 * observer of the new set speaks.
 */
function useHiddenTabs(
	scroller: { readonly current: HTMLElement | null },
	tabs: readonly PaneId[],
	panes: ReadonlyMap<PaneId, Pane>,
): readonly Pane[] {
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
			const drawn = element.querySelector(`[data-pane-tab="${CSS.escape(tab)}"]`);
			if (drawn !== null) observer.observe(drawn);
		}
		return () => {
			live = false;
			observer.disconnect();
		};
	}, [scroller, tabs]);
	return useMemo(() => tabs.flatMap((tab) => (out.has(tab) ? [panes.get(tab)!] : [])), [tabs, out, panes]);
}

const NONE_OUT: ReadonlySet<PaneId> = new Set();

/**
 * Marks on `scroller` the edges where a tab is cut (`data-cut`: `start`, `end` or both, in the reading direction),
 * following its scroll and the sizes of it and its tabs' list; no render, the attribute alone. Before the first paint.
 */
function useCutEdges(scroller: { readonly current: HTMLElement | null }): void {
	useLayoutEffect(() => {
		const element = scroller.current;
		if (element === null) return;
		const mark = () => {
			// Right to left, the scroll runs from 0 into negative values: its distance from the start either way.
			const scrolled = Math.abs(element.scrollLeft);
			const start = scrolled > 0.5;
			const end = scrolled + element.clientWidth < element.scrollWidth - 0.5;
			const cut = start ? (end ? "start end" : "start") : end ? "end" : null;
			if (element.getAttribute("data-cut") === cut) return;
			if (cut === null) element.removeAttribute("data-cut");
			else element.setAttribute("data-cut", cut);
		};
		const resized = new ResizeObserver(mark);
		resized.observe(element);
		for (const child of element.children) resized.observe(child);
		element.addEventListener("scroll", mark, { passive: true });
		mark();
		return () => {
			resized.disconnect();
			element.removeEventListener("scroll", mark);
		};
	}, [scroller]);
}
