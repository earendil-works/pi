// A tab group's bar from 48rem (`pane-splits.tsx`): Elanor's tabs, one per pane, the active one selected; each tab is
// dragged to reorder, move or split (its drag begins here), closed by its × (Elanor's icon button), a middle click or
// its context menu (Close, Close others, Close to the right, Close all: the group's tabs), and a bar wider than its
// group scrolls, with "+n" listing the tabs out of sight (Elanor's menu) to show one. Closing asks the host
// (`onClose`), which closes them and moves the history; from a menu, once the closed menu has been painted.

import { Button, ContextMenu, IconButton, Menu, Tabs } from "@earendil-works/elanor-react";
import { CloseIcon, ExpandMoreIcon, useMenuPick, useMessages } from "@earendil-works/p4/v1/web";
import { Fragment, type PointerEvent as ReactPointerEvent, useEffect, useRef, useState } from "react";
import type { Pane } from "./contract.web.ts";
import { messages } from "./messages.ts";
import styles from "./tab-bar.module.css";
import type { PaneGroup } from "./tree.ts";

/** What a group's bar takes from its layout. */
export type TabBarProps = {
	readonly group: PaneGroup;
	readonly panes: ReadonlyMap<string, Pane>;
	/** Where a tab dragged over this bar would drop (an index among its tabs), shown as a mark. */
	readonly insertAt: number | undefined;
	readonly onShow: (pane: string) => void;
	readonly onClose: (panes: readonly string[]) => void;
	readonly onDrag: (pane: string, event: ReactPointerEvent) => void;
};

/** A group's tab bar (see the file's head). */
export function TabBar({ group, panes, insertAt, onShow, onClose, onDrag }: TabBarProps) {
	const scroller = useRef<HTMLDivElement>(null);
	const hidden = useHiddenTabs(scroller, group.tabs);
	const shown = group.tabs.filter((id) => panes.has(id));
	// Whether a tab has a closable one to its right, from one walk: the bar renders on every drag move.
	const lastClosable = shown.findLastIndex((id) => panes.get(id)!.closable);
	const insert = <span className={styles.insert} data-pane-insert="" />;
	return (
		<div className={styles.bar}>
			<Tabs.Root value={group.active} onValueChange={(value) => onShow(String(value))}>
				<div className={styles.scroller} ref={scroller}>
					<Tabs.List className={styles.list} data-pane-tabs="">
						{shown.map((id, index) => (
							<Fragment key={id}>
								{insertAt === index ? insert : null}
								<PaneTab
									id={id}
									index={index}
									shown={shown}
									panes={panes}
									active={id === group.active}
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
 * group's `shown` tabs, chosen at the click): a close from the menu runs once the closed menu has been painted
 * (`useMenuPick`), since it moves the history.
 */
function PaneTab({
	id,
	index,
	shown,
	panes,
	active,
	closesRight,
	onClose,
	onDrag,
}: {
	readonly id: string;
	readonly index: number;
	readonly shown: readonly string[];
	readonly panes: ReadonlyMap<string, Pane>;
	readonly active: boolean;
	/** Whether a closable tab is to its right (Close to the right is offered). */
	readonly closesRight: boolean;
	readonly onClose: (panes: readonly string[]) => void;
	readonly onDrag: (pane: string, event: ReactPointerEvent) => void;
}) {
	const { t } = useMessages(messages);
	const menu = useMenuPick();
	const pane = panes.get(id)!;
	const close = (ids: readonly string[]) => menu.pick(() => onClose(closable(panes, ids)));
	return (
		<ContextMenu.Root {...menu.root}>
			<ContextMenu.Trigger
				render={<span className={styles.tab} data-active={active ? "" : undefined} data-pane-tab={id} />}
			>
				<Tabs.Tab
					value={id}
					onAuxClick={(event) => {
						if (event.button === MIDDLE && pane.closable) onClose([id]);
					}}
					onPointerDown={(event) => onDrag(id, event)}
				>
					{pane.title}
				</Tabs.Tab>
				{pane.closable ? (
					<IconButton aria-label={t("close", pane.title)} data-pane-close={id} onClick={() => onClose([id])}>
						<CloseIcon />
					</IconButton>
				) : null}
			</ContextMenu.Trigger>
			<ContextMenu.Portal>
				<ContextMenu.Positioner>
					<ContextMenu.Popup data-pane-menu={id}>
						<ContextMenu.Item disabled={!pane.closable} onClick={() => close([id])}>
							{t("closeTab")}
						</ContextMenu.Item>
						<ContextMenu.Item onClick={() => close(shown.filter((other) => other !== id))}>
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

/** "+n": the tabs out of sight, one shown on a pick once the closed menu has been painted (it moves the history). */
function HiddenTabs(props: {
	readonly hidden: readonly string[];
	readonly panes: ReadonlyMap<string, Pane>;
	readonly onShow: (pane: string) => void;
}) {
	const { t } = useMessages(messages);
	const menu = useMenuPick();
	const { hidden, panes } = props;
	return (
		<Menu.Root {...menu.root}>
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
						{hidden.map((id) => (
							<Menu.Item key={id} data-pane-hidden={id} onClick={() => menu.pick(() => props.onShow(id))}>
								{panes.get(id)?.title ?? id}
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
function closable(panes: ReadonlyMap<string, Pane>, ids: readonly string[]): readonly string[] {
	return ids.filter((id) => panes.get(id)?.closable === true);
}

/** The tabs of `tabs` out of sight in `scroller` (scrolled out of its width), following its scroll and size. */
function useHiddenTabs(scroller: { readonly current: HTMLElement | null }, tabs: readonly string[]): readonly string[] {
	const [hidden, setHidden] = useState<readonly string[]>([]);
	useEffect(() => {
		const element = scroller.current;
		if (element === null) return;
		const out = new Set<string>();
		const observer = new IntersectionObserver(
			(entries) => {
				for (const entry of entries) {
					const id = (entry.target as HTMLElement).dataset.paneTab;
					if (id === undefined) continue;
					if (entry.intersectionRatio < 1) out.add(id);
					else out.delete(id);
				}
				setHidden(tabs.filter((id) => out.has(id)));
			},
			{ root: element, threshold: [1] },
		);
		for (const tab of element.querySelectorAll("[data-pane-tab]")) observer.observe(tab);
		return () => observer.disconnect();
	}, [scroller, tabs]);
	return hidden;
}
