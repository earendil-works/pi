// A tab group's bar from 48rem (`pane-splits.tsx`): Elanor's tabs, one per pane, the active one selected; each tab is
// dragged to reorder, move or split (its drag begins here), closed by its × (Elanor's icon button), a middle click or
// its context menu (Close, Close others, Close to the right, Close all: the group's tabs), and a bar wider than its
// group scrolls, with "+n" listing the tabs out of sight (Elanor's menu) to show one. A group of one pane has no tabs:
// its bar (`SoloBar`) is the pane's title, which drags it and takes a tab dropped on it, with its context menu (Close)
// and ×. A pane new to the person (`Pane.unseen`) has a dot after its title. Closing asks the host (`onClose`), which
// closes them and moves the history; its menus close when the page traverses (`usePopup`).

import { Button, ContextMenu, IconButton, Menu, Tabs } from "@earendil-works/elanor-react";
import { CloseIcon, ExpandMoreIcon, useMessages, usePopup } from "@earendil-works/p4/v1/web";
import { Fragment, type PointerEvent as ReactPointerEvent, useEffect, useRef, useState } from "react";
import type { Pane } from "./contract.web.ts";
import { messages } from "./messages.ts";
import styles from "./tab-bar.module.css";
import type { PaneGroup, PaneId } from "./tree.ts";

/** What a group's bar takes from its layout. */
export type TabBarProps = {
	readonly group: PaneGroup;
	readonly panes: ReadonlyMap<PaneId, Pane>;
	/** Where a tab dragged over this bar would drop (an index among its tabs), shown as a mark. */
	readonly insertAt: number | undefined;
	readonly onShow: (pane: PaneId) => void;
	readonly onClose: (panes: readonly PaneId[]) => void;
	readonly onDrag: (pane: PaneId, event: ReactPointerEvent) => void;
};

/** A group's tab bar (see the file's head). */
export function TabBar({ group, panes, insertAt, onShow, onClose, onDrag }: TabBarProps) {
	const scroller = useRef<HTMLDivElement>(null);
	const hidden = useHiddenTabs(scroller, group.tabs);
	const shown = group.tabs.filter((tab) => panes.has(tab));
	// Whether a tab has a closable one to its right, from one walk: the bar renders on every drag move.
	const lastClosable = shown.findLastIndex((tab) => panes.get(tab)!.closable);
	const insert = <span className={styles.insert} data-pane-insert="" />;
	return (
		<div className={styles.bar}>
			{/* Elanor's Tabs answers its value untyped: the values are this group's pane ids. */}
			<Tabs.Root value={group.active} onValueChange={(value) => onShow(value as PaneId)}>
				<div className={styles.scroller} ref={scroller}>
					<Tabs.List className={styles.list} data-pane-tabs="">
						{shown.map((tab, index) => (
							<Fragment key={tab}>
								{insertAt === index ? insert : null}
								<PaneTab
									pane={tab}
									index={index}
									shown={shown}
									panes={panes}
									active={tab === group.active}
									closesRight={index < lastClosable}
									onClose={onClose}
									onDrag={onDrag}
								/>
							</Fragment>
						))}
						{insertAt !== undefined && insertAt >= shown.length ? insert : null}
					</Tabs.List>
				</div>
			</Tabs.Root>
			{hidden.length === 0 ? null : <HiddenTabs hidden={hidden} panes={panes} onShow={onShow} />}
		</div>
	);
}

/**
 * One tab with its context menu (Close, Close others, Close to the right, Close all, of the closable panes among the
 * group's `shown` tabs, chosen at the click); the menu closes when the page traverses (`usePopup`).
 */
function PaneTab({
	pane,
	index,
	shown,
	panes,
	active,
	closesRight,
	onClose,
	onDrag,
}: {
	readonly pane: PaneId;
	readonly index: number;
	readonly shown: readonly PaneId[];
	readonly panes: ReadonlyMap<PaneId, Pane>;
	readonly active: boolean;
	/** Whether a closable tab is to its right (Close to the right is offered). */
	readonly closesRight: boolean;
	readonly onClose: (panes: readonly PaneId[]) => void;
	readonly onDrag: (pane: PaneId, event: ReactPointerEvent) => void;
}) {
	const { t } = useMessages(messages);
	const popup = usePopup();
	const tab = panes.get(pane)!;
	const close = (closed: readonly PaneId[]) => onClose(closable(panes, closed));
	return (
		<ContextMenu.Root {...popup}>
			<ContextMenu.Trigger
				render={<span className={styles.tab} data-active={active ? "" : undefined} data-pane-tab={pane} />}
			>
				<Tabs.Tab
					value={pane}
					onAuxClick={(event) => {
						if (event.button === MIDDLE && tab.closable) onClose([pane]);
					}}
					onPointerDown={(event) => onDrag(pane, event)}
				>
					{tab.title}
				</Tabs.Tab>
				<Unseen pane={tab} />
				{tab.closable ? (
					<IconButton aria-label={t("close", tab.title)} data-pane-close={pane} onClick={() => onClose([pane])}>
						<CloseIcon />
					</IconButton>
				) : null}
			</ContextMenu.Trigger>
			<ContextMenu.Portal>
				<ContextMenu.Positioner>
					<ContextMenu.Popup data-pane-menu={pane}>
						<ContextMenu.Item disabled={!tab.closable} onClick={() => close([pane])}>
							{t("closeTab")}
						</ContextMenu.Item>
						<ContextMenu.Item onClick={() => close(shown.filter((other) => other !== pane))}>
							{t("closeOthers")}
						</ContextMenu.Item>
						<ContextMenu.Item disabled={!closesRight} onClick={() => close(shown.slice(index + 1))}>
							{t("closeRight")}
						</ContextMenu.Item>
						<ContextMenu.Item onClick={() => close(shown)}>{t("closeAll")}</ContextMenu.Item>
					</ContextMenu.Popup>
				</ContextMenu.Positioner>
			</ContextMenu.Portal>
		</ContextMenu.Root>
	);
}

/** What a group of one pane draws in place of its tabs: the pane, and where a tab dragged over it would drop. */
export type SoloBarProps = Omit<TabBarProps, "group" | "panes"> & { readonly pane: Pane };

/**
 * The bar of a group of one pane: its title (a press focuses the pane, a drag moves it, a tab dropped on it joins the
 * group), its dot while unseen, its context menu (Close) and ×; nothing to close for a pane the person can't close.
 */
export function SoloBar({ pane, insertAt, onShow, onClose, onDrag }: SoloBarProps) {
	const { t } = useMessages(messages);
	const popup = usePopup();
	const insert = <span className={styles.insert} data-pane-insert="" />;
	return (
		<div className={styles.bar} data-pane-tabs="" data-pane-solo={pane.pane}>
			{insertAt === 0 ? insert : null}
			<ContextMenu.Root {...popup}>
				<ContextMenu.Trigger render={<span className={styles.solo} data-active="" data-pane-tab={pane.pane} />}>
					<Button
						className={styles.soloTitle}
						density="compact"
						hierarchy="tertiary"
						onAuxClick={(event) => {
							if (event.button === MIDDLE && pane.closable) onClose([pane.pane]);
						}}
						onClick={() => onShow(pane.pane)}
						onPointerDown={(event) => onDrag(pane.pane, event)}
					>
						{pane.title}
					</Button>
					<Unseen pane={pane} />
				</ContextMenu.Trigger>
				<ContextMenu.Portal>
					<ContextMenu.Positioner>
						<ContextMenu.Popup data-pane-menu={pane.pane}>
							<ContextMenu.Item disabled={!pane.closable} onClick={() => onClose([pane.pane])}>
								{t("closeTab")}
							</ContextMenu.Item>
						</ContextMenu.Popup>
					</ContextMenu.Positioner>
				</ContextMenu.Portal>
			</ContextMenu.Root>
			{insertAt !== undefined && insertAt >= 1 ? insert : null}
			{pane.closable ? (
				<IconButton
					aria-label={t("close", pane.title)}
					className={styles.soloClose}
					data-pane-close={pane.pane}
					onClick={() => onClose([pane.pane])}
				>
					<CloseIcon />
				</IconButton>
			) : null}
		</div>
	);
}

/** A pane's dot while it is new to the person, named for those who listen (no dot otherwise). */
export function Unseen({ pane }: { readonly pane: Pane }) {
	const { t } = useMessages(messages);
	if (pane.unseen !== true) return null;
	return <span aria-label={t("unseen")} className={styles.unseen} data-pane-unseen={pane.pane} role="img" />;
}

/** "+n": the tabs out of sight, one shown on a pick. */
function HiddenTabs(props: {
	readonly hidden: readonly PaneId[];
	readonly panes: ReadonlyMap<PaneId, Pane>;
	readonly onShow: (pane: PaneId) => void;
}) {
	const { t } = useMessages(messages);
	const popup = usePopup();
	const { hidden, panes } = props;
	return (
		<Menu.Root {...popup}>
			<Menu.Trigger
				render={
					<Button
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
							<Menu.Item key={pane} data-pane-hidden={pane} onClick={() => props.onShow(pane)}>
								{panes.get(pane)?.title ?? pane}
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

/** Of `ids`, the panes the person may close. */
function closable(panes: ReadonlyMap<PaneId, Pane>, closed: readonly PaneId[]): readonly PaneId[] {
	return closed.filter((pane) => panes.get(pane)?.closable === true);
}

/** The tabs of `tabs` out of sight in `scroller` (scrolled out of its width), following its scroll and size. */
function useHiddenTabs(scroller: { readonly current: HTMLElement | null }, tabs: readonly PaneId[]): readonly PaneId[] {
	const [hidden, setHidden] = useState<readonly PaneId[]>([]);
	useEffect(() => {
		const element = scroller.current;
		if (element === null) return;
		const out = new Set<PaneId>();
		const observer = new IntersectionObserver(
			(entries) => {
				for (const entry of entries) {
					// A tab's element carries its pane's id (`data-pane-tab`): read back as one here.
					const pane = (entry.target as HTMLElement).dataset.paneTab as PaneId | undefined;
					if (pane === undefined) continue;
					if (entry.intersectionRatio < 1) out.add(pane);
					else out.delete(pane);
				}
				setHidden(tabs.filter((tab) => out.has(tab)));
			},
			{ root: element, threshold: [1] },
		);
		for (const tab of element.querySelectorAll("[data-pane-tab]")) observer.observe(tab);
		return () => observer.disconnect();
	}, [scroller, tabs]);
	return hidden;
}
