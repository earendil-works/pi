// The tabs' ⋯, shared by a desktop group, the phone chips and a session's phone strip. List tabs in strip
// order, including the ones in sight. The close actions are the same ones as a right-click on the shown tab.

import { IconButton } from "@earendil-works/elanor-react";
import {
	ActionRow,
	ChoiceRow,
	DescriptionIcon,
	Menu,
	MoreHorizIcon,
	RowList,
	RowSheet,
	useMessages,
	useNarrowViewport,
	usePopup,
	ViewAgendaIcon,
} from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import type { PaneTabMenuProps } from "./contract.web.ts";
import { messages } from "./messages.ts";
import styles from "./tab-bar.module.css";
import type { PaneId } from "./tree.ts";

type MenuTab = PaneTabMenuProps["tabs"][number];

/** Nothing to choose or close for a single permanent tab. */
export function PaneTabMenuImpl(props: PaneTabMenuProps) {
	const narrow = useNarrowViewport();
	const { tabs } = props;
	if (tabs.length === 0 || (tabs.length === 1 && !tabs[0]!.closable)) return null;
	return narrow ? <TabSheet {...props} /> : <TabMenu {...props} />;
}

/** A permanent tab (like Chat) is never a close target. Don't offer three ways to close the same set. */
function actionsForShown(tabs: readonly MenuTab[], pane: PaneId): readonly CloseItem[] {
	const index = tabs.findIndex((tab) => tab.pane === pane);
	if (index < 0) return [];
	const shown = tabs[index]!;
	const targets = tabs.filter((tab) => tab.closable);
	if (targets.length === 0) return [];
	if (!shown.closable) return [{ label: "closeAll", disabled: false, closes: () => closable(tabs) }];
	if (targets.length === 1) return closeItems(0, targets);
	return closeItems(index, tabs).filter((item) => !item.disabled);
}

function TabMenu(props: PaneTabMenuProps) {
	const { t } = useMessages(messages);
	const popup = usePopup();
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
					<Menu.Popup className={styles.tabMenu} data-pane-menu={props.shown}>
						<TabChoices {...props} />
					</Menu.Popup>
				</Menu.Positioner>
			</Menu.Portal>
		</Menu.Root>
	);
}

/** Build the full list only while the popup is mounted. */
function TabChoices({ tabs, shown, onShow, onClose }: PaneTabMenuProps) {
	const { t } = useMessages(messages);
	const items = actionsForShown(tabs, shown);
	return (
		<>
			{tabs.length > 1 &&
				tabs.map((tab) => {
					const Icon = tab.icon ?? DescriptionIcon;
					return (
						<Menu.Item
							aria-current={tab.pane === shown ? "true" : undefined}
							data-pane-pick={tab.pane}
							endAdornment={tab.unseen ? <Unseen pane={tab} /> : undefined}
							icon={<Icon />}
							key={tab.pane}
							onClick={() => onShow(tab.pane)}
							title={tab.title}
						>
							{tab.title}
							<UnseenLabel pane={tab} />
						</Menu.Item>
					);
				})}
			{tabs.length > 1 && items.length > 0 && <Menu.Separator className={styles.separator} />}
			{items.map((item) => (
				<Menu.Item key={item.label} onClick={() => onClose(item.closes())}>
					{t(item.label)}
				</Menu.Item>
			))}
		</>
	);
}

/** Close the sheet before asking the host to move the history, as in the phone's Add sheet. */
function TabSheet({ tabs, shown, onShow, onClose }: PaneTabMenuProps) {
	const { t } = useMessages(messages);
	const [open, setOpen] = useState(false);
	const items = open ? actionsForShown(tabs, shown) : [];
	return (
		<>
			<IconButton
				aria-haspopup="dialog"
				aria-label={t("groupMenu")}
				className={styles.phoneMenu}
				data-pane-group-menu=""
				onClick={() => setOpen(true)}
			>
				<MoreHorizIcon />
			</IconButton>
			{open && (
				<RowSheet
					data={{ "data-pane-menu": shown }}
					Icon={ViewAgendaIcon}
					line={null}
					onClose={() => setOpen(false)}
					title={t("openTabs", tabs.length)}
				>
					{({ close }) => (
						<div className={styles.sheetBody} ref={revealCurrent}>
							<RowList>
								{tabs.map((tab) => (
									<ChoiceRow
										current={tab.pane === shown}
										data={{ "data-pane-pick": tab.pane }}
										end={<Unseen pane={tab} />}
										Icon={tab.icon ?? DescriptionIcon}
										key={tab.pane}
										name={
											<>
												{tab.title}
												<UnseenLabel pane={tab} />
											</>
										}
										onChoose={() => {
											close();
											onShow(tab.pane);
										}}
									/>
								))}
							</RowList>
							{items.length > 0 && (
								<RowList>
									{items.map((item) => (
										<ActionRow
											key={item.label}
											label={t(item.label)}
											onChoose={() => {
												close();
												onClose(item.closes());
											}}
											plain
										/>
									))}
								</RowList>
							)}
						</div>
					)}
				</RowSheet>
			)}
		</>
	);
}

/** On opening a long list, keep the tab in use in sight. Leave subsequent scrolling to the person. */
function revealCurrent(list: HTMLDivElement | null) {
	list?.querySelector("[aria-current]")?.scrollIntoView({ block: "nearest" });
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
export function closeItems(index: number, tabs: readonly MenuTab[]): readonly CloseItem[] {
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

/** Of `tabs`, the panes the person may close. */
function closable(tabs: readonly MenuTab[]): readonly PaneId[] {
	return tabs.flatMap((tab) => (tab.closable ? [tab.pane] : []));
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
