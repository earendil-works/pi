// The tabs' ⋯, shared by a desktop group, the phone chips and a session's phone strip. List tabs in strip
// order, including the ones in sight. The close actions are the same ones as a right-click on the shown tab. Plugins'
// items for a tab (`TabMenuActions`): on a desktop the shown tab's stand before its close actions, under its name, so
// with several panes it is plain which tab is meant (every tab has its own in its context menu too, tab-bar.tsx). On a
// phone a tab with items has a ⋯ of its own at its row's end, which turns the sheet to that tab's page: its name, an
// arrow back to the list, the items, Close where it may close; a lone tab that can't close has no list, its page opens at
// once. One sheet, its pages its own state, as the add sheet's
// steps: Back closes it at any page.

import { IconButton } from "@earendil-works/elanor-react";
import {
	ActionRow,
	ChoiceRow,
	CloseIcon,
	DescriptionIcon,
	Menu,
	MoreHorizIcon,
	RowList,
	RowSheet,
	useMessages,
	useNarrowViewport,
	usePopup,
	useRegistry,
	ViewAgendaIcon,
} from "@earendil-works/pi-roam/v1/web";
import { useLayoutEffect, useRef, useState } from "react";
import { type PaneTabMenuProps, TabMenuActions } from "./contract.web.ts";
import { messages } from "./messages.ts";
import styles from "./tab-bar.module.css";
import { actionsOf, type TabMenuAction } from "./tab-menu-actions.ts";
import { menuItem, NoIcon, TabMenuItems } from "./tab-menu-items.tsx";
import type { PaneId } from "./tree.ts";

type MenuTab = PaneTabMenuProps["tabs"][number];

/**
 * Nothing to choose, close or run for a single permanent tab without items of plugins. Only such a tab asks the items
 * while no menu is open.
 */
export function PaneTabMenuImpl(props: PaneTabMenuProps) {
	const narrow = useNarrowViewport();
	const actions = useRegistry(TabMenuActions);
	const [first, second] = props.tabs;
	if (first === undefined) return null;
	if (second === undefined && !first.closable && actionsOf(actions, first.shows).length === 0) return null;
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

/** The only tab of `tabs`, where it can't close either: its menu is of it alone, with no list to choose from. */
function loneTab(tabs: readonly MenuTab[]): MenuTab | undefined {
	return tabs.length === 1 && !tabs[0]!.closable ? tabs[0] : undefined;
}

function TabMenu(props: PaneTabMenuProps) {
	const { t } = useMessages(messages);
	const popup = usePopup();
	const lone = loneTab(props.tabs);
	return (
		<Menu.Root popup={popup}>
			<Menu.Trigger
				render={
					<IconButton
						aria-label={lone === undefined ? t("groupMenu") : t("tabMenu", lone.title)}
						className={styles.menu}
						data-pane-group-menu=""
					>
						<MoreHorizIcon />
					</IconButton>
				}
			/>
			<Menu.Portal>
				<Menu.Positioner align="end" sideOffset={4}>
					<Menu.Popup className={styles.tabMenu} data-pane-menu={props.shown}>
						<TabChoices {...props} close={() => popup.onOpenChange(false)} />
					</Menu.Popup>
				</Menu.Positioner>
			</Menu.Portal>
		</Menu.Root>
	);
}

/** Build the full list only while the popup is mounted. */
function TabChoices({ tabs, shown, onShow, onClose, close }: PaneTabMenuProps & { readonly close: () => void }) {
	const { t } = useMessages(messages);
	const tab = tabs.find((each) => each.pane === shown);
	const offered = actionsOf(useRegistry(TabMenuActions), tab?.shows).length > 0;
	const items = actionsForShown(tabs, shown);
	const closes = items.map((item) => (
		<Menu.Item icon={offered ? <NoIcon /> : undefined} key={item.label} onClick={() => onClose(item.closes())}>
			{t(item.label)}
		</Menu.Item>
	));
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
			{tabs.length > 1 && (offered || items.length > 0) && <Menu.Separator className={styles.separator} />}
			{tab !== undefined && offered ? (
				// The items keyed by their tab: another one shown meanwhile never gets this one's call or refusal.
				<Menu.Group>
					<Menu.GroupLabel className={styles.tabName} data-tab-menu-name="">
						{tab.title}
					</Menu.GroupLabel>
					<TabMenuItems close={close} key={tab.pane} shows={tab.shows}>
						{(drawn) => drawn.map(menuItem)}
					</TabMenuItems>
					{closes}
				</Menu.Group>
			) : (
				closes
			)}
		</>
	);
}

/**
 * The open sheet's page: the list (`from`, the tab whose page it came back from: its ⋯ takes the focus), or one tab's
 * (`height`, the list's it was turned from, so the sheet keeps its height; none for a lone tab's, which opens at once).
 */
type Page =
	| { readonly kind: "list"; readonly from: PaneId | undefined }
	| { readonly kind: "tab"; readonly pane: PaneId; readonly height: number | undefined };

/** Close the sheet before asking the host to move the history, as in the phone's Add sheet. */
function TabSheet({ tabs, shown, onShow, onClose }: PaneTabMenuProps) {
	const { t } = useMessages(messages);
	const [page, setPage] = useState<Page>();
	const actions = useRegistry(TabMenuActions);
	const body = useRef<HTMLDivElement>(null);
	// A tab that closed meanwhile has no page: the list again.
	const tab = page?.kind === "tab" ? tabs.find((each) => each.pane === page.pane) : undefined;
	const lone = loneTab(tabs);
	return (
		<>
			<IconButton
				aria-haspopup="dialog"
				aria-label={lone === undefined ? t("groupMenu") : t("tabMenu", lone.title)}
				className={styles.phoneMenu}
				data-pane-group-menu=""
				onClick={() =>
					setPage(
						lone === undefined
							? { kind: "list", from: undefined }
							: { kind: "tab", pane: lone.pane, height: undefined },
					)
				}
			>
				<MoreHorizIcon />
			</IconButton>
			{page && (
				<RowSheet
					back={
						tab === undefined || tab === lone
							? undefined
							: { label: t("backToTabs"), onChoose: () => setPage({ kind: "list", from: tab.pane }) }
					}
					data={{ "data-pane-menu": shown }}
					Icon={tab === undefined ? ViewAgendaIcon : (tab.icon ?? DescriptionIcon)}
					line={null}
					onClose={() => setPage(undefined)}
					title={tab === undefined ? t("openTabs", tabs.length) : tab.title}
				>
					{({ close }) =>
						tab === undefined ? (
							<div className={styles.sheetBody} ref={body}>
								<TabList
									actions={actions}
									close={close}
									from={page.kind === "list" ? page.from : page.pane}
									onClose={onClose}
									onPage={(pane) => setPage({ kind: "tab", pane, height: body.current?.offsetHeight })}
									onShow={onShow}
									shown={shown}
									tabs={tabs}
								/>
							</div>
						) : (
							<div
								data-tab-menu={tab.pane}
								key={tab.pane}
								style={{ minBlockSize: page.kind === "tab" ? page.height : undefined }}
							>
								<TabPage close={close} onClose={onClose} tab={tab} />
							</div>
						)
					}
				</RowSheet>
			)}
		</>
	);
}

/** The sheet's first page: every tab, then the shown one's close actions. */
function TabList({
	tabs,
	shown,
	onShow,
	onClose,
	actions,
	from,
	close,
	onPage,
}: PaneTabMenuProps & {
	readonly actions: readonly TabMenuAction[] | undefined;
	readonly from: PaneId | undefined;
	readonly close: () => void;
	readonly onPage: (pane: PaneId) => void;
}) {
	const { t } = useMessages(messages);
	const list = useRef<HTMLDivElement>(null);
	// Where the person was: the row whose page they come back from, its ⋯ focused; else the tab in use in sight. At the
	// list's mount only: the scrolling after it is the person's.
	// biome-ignore lint/correctness/useExhaustiveDependencies: the list is another mount each time the sheet turns to it.
	useLayoutEffect(() => {
		const more =
			from === undefined
				? null
				: list.current?.querySelector<HTMLElement>(`[data-tab-menu-open="${CSS.escape(from)}"]`);
		more?.focus({ preventScroll: true });
		(more ?? list.current?.querySelector("[aria-current]"))?.scrollIntoView({ block: "nearest" });
	}, []);
	const items = actionsForShown(tabs, shown);
	return (
		<>
			<div className={styles.sheetList} ref={list}>
				<RowList>
					{tabs.map((tab) => (
						<ChoiceRow
							current={tab.pane === shown}
							data={{ "data-pane-pick": tab.pane }}
							end={<Unseen pane={tab} />}
							Icon={tab.icon ?? DescriptionIcon}
							key={tab.pane}
							more={
								actionsOf(actions, tab.shows).length === 0
									? undefined
									: {
											label: t("tabMenu", tab.title),
											onChoose: () => onPage(tab.pane),
											data: { "data-tab-menu-open": tab.pane },
										}
							}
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
			</div>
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
		</>
	);
}

/** One tab's page: the plugins' items for it, a refusal above them, then Close where it may close. */
function TabPage({
	tab,
	close,
	onClose,
}: {
	readonly tab: MenuTab;
	readonly close: () => void;
	readonly onClose: PaneTabMenuProps["onClose"];
}) {
	const { t } = useMessages(messages);
	return (
		<>
			<TabMenuItems close={close} shows={tab.shows}>
				{(items) => (
					<RowList>
						{items.map(({ id, label, Icon, disabled, running, run }) => (
							<ActionRow
								data={{ "data-tab-action": id }}
								// The row pressed stays enabled while its call is out: disabled, it would lose the focus for good.
								disabled={disabled && !running}
								Icon={Icon}
								key={id}
								label={label}
								onChoose={run}
								plain
							/>
						))}
					</RowList>
				)}
			</TabMenuItems>
			{tab.closable && (
				<RowList>
					<ActionRow
						data={{ "data-tab-menu-close": tab.pane }}
						Icon={CloseIcon}
						label={t("closeTab")}
						onChoose={() => {
							close();
							onClose([tab.pane]);
						}}
						plain
					/>
				</RowList>
			)}
		</>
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
