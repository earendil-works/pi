// A rail row's menu (target §20, "The rail"): right click and ⋯ on a desktop, the row's sheet from ⋯ on a phone.
// A move to a target is a link item, so it can be copied or opened elsewhere. `MenuActions` draws any line's menu (an
// archived row's too). While the menu, or a dialog it opened, is open, a row holds the levels its items read, so what
// an item's call goes through stays held until the dialog closes; closed, it holds nothing. A call answering after its
// menu closed closes no menu opened since. The menus are the ones its `RailRowView` was given, never the app frame's: a
// view over a fixture has its menus too.

import { IconButton, Text } from "@earendil-works/elanor-react";
import type { WorkspaceId } from "@earendil-works/p4/v1";
import {
	ActionRow,
	AddIcon,
	ArchiveIcon,
	ContextMenu,
	DeleteIcon,
	EditIcon,
	ErrorLine,
	LinkIcon,
	Menu,
	MoreHorizIcon,
	MoveUpIcon,
	PersonAddIcon,
	type Popup,
	RowList,
	RowSheet,
	SettingsIcon,
	UnarchiveIcon,
	useAction,
	useMessages,
	useMessageText,
	useNames,
	usePopup,
	VisibilityIcon,
	VisibilityOffIcon,
} from "@earendil-works/p4/v1/web";
import {
	type ComponentType,
	type Dispatch,
	Fragment,
	type ReactNode,
	type SetStateAction,
	useEffect,
	useRef,
	useState,
} from "react";
import type { RailRow } from "./contract.web.ts";
import { messages } from "./messages.ts";
import { closeOf } from "./open-dialog.ts";
import styles from "./rail.module.css";
import { RailDialogView } from "./rail-dialogs.tsx";
import type { MenuIconName, MenuItem, RailDialog, RailMenus, RowMenu } from "./rail-model.ts";

/** A row's head in its sheets: its icon and its line (its kind, or nothing where its name says it). */
export type RowHead = { readonly Icon: ComponentType; readonly line: string | null };

/** `children` (a row's line) with the row's menu, by the viewport's form; `Icon` the row's (its sheet's head). */
export function RowActions({
	row,
	name,
	Icon,
	narrow,
	menus,
	children,
}: {
	readonly row: RailRow;
	readonly name: string;
	readonly Icon: ComponentType;
	readonly narrow: boolean;
	readonly menus: RailMenus;
	readonly children: ReactNode;
}) {
	const state = useMenuState();
	const names = useNames();
	const kind = names.kind(row.kind === "workspace" ? row.workspaceKind : row.thingKind);
	// The row's head in its sheets: its icon, and its kind (a name that is its kind's title says the kind already).
	const head = { Icon, line: kind === name ? null : kind };
	const levels = menus.levelsOf(row);
	const own = menus.source.useFacts(state.held ? levels.own : undefined);
	const parent = menus.source.useFacts(state.held ? levels.parent : undefined);
	const sessions = menus.source.useLevel(state.held ? levels.sessions?.at(-1) : undefined, levels.sessions ?? NO_PATH);
	const menu = state.held ? menus.menu(row, { own, parent, sessions }) : LOADING;
	return (
		<MenuActions head={head} menu={menu} name={name} narrow={narrow} state={state}>
			{children}
		</MenuActions>
	);
}

/**
 * What a line's menu has open: the desktop's popups (their open states theirs: Back closes them, and so lets go of
 * what they hold), the phone's sheet, the dialog an item opened; `held` while any is, so the line holds what its items
 * read until it closes.
 */
export type MenuState = {
	readonly context: Popup;
	readonly more: Popup;
	readonly sheet: boolean;
	setSheet(open: boolean): void;
	readonly dialog: RailDialog | undefined;
	readonly setDialog: Dispatch<SetStateAction<RailDialog | undefined>>;
	readonly held: boolean;
};

/** A line's menu state (see `MenuState`), nothing open at first. */
export function useMenuState(): MenuState {
	const [dialog, setDialog] = useState<RailDialog | undefined>(undefined);
	const [sheet, setSheet] = useState(false);
	const context = usePopup();
	const more = usePopup();
	const held = sheet || context.open || more.open || dialog !== undefined;
	return { context, more, sheet, setSheet, dialog, setDialog, held };
}

/**
 * `children` (a line) with `menu`, by the viewport's form: right click and ⋯ on a desktop, ⋯ opening the line's sheet
 * (`head` its head) on a phone; the dialog an item opened beside it.
 */
export function MenuActions({
	menu,
	name,
	head,
	narrow,
	state,
	children,
}: {
	readonly menu: RowMenu;
	readonly name: string;
	readonly head: RowHead;
	readonly narrow: boolean;
	readonly state: MenuState;
	readonly children: ReactNode;
}) {
	const { dialog, setDialog } = state;
	const shown =
		dialog === undefined ? null : <RailDialogView dialog={dialog} head={head} onClose={closeOf(setDialog, dialog)} />;
	// The dialog sits beside the line, not in it: its events never reach the line's menu triggers.
	return (
		<>
			{narrow ? (
				<PhoneActions head={head} menu={menu} name={name} onDialog={setDialog} onOpen={state.setSheet}>
					{children}
				</PhoneActions>
			) : (
				<DesktopActions context={state.context} menu={menu} more={state.more} name={name} onDialog={setDialog}>
					{children}
				</DesktopActions>
			)}
			{shown}
		</>
	);
}

/** A menu closed: no items asked for. */
const LOADING: RowMenu = { kind: "loading" };

/** A row with no sessions level: its path, never read. */
const NO_PATH: readonly WorkspaceId[] = [];

/**
 * The desktop's row: right click opens the menu (`context`'s popup), and so does its ⋯ (`more`'s); the row holds what
 * the items need while either is open.
 */
function DesktopActions({
	menu: items,
	name,
	onDialog,
	context,
	more: menu,
	children,
}: {
	readonly menu: RowMenu;
	readonly name: string;
	readonly onDialog: (dialog: RailDialog) => void;
	readonly context: Popup;
	readonly more: Popup;
	readonly children: ReactNode;
}) {
	const { t } = useMessages(messages);
	// An item that opened a dialog: the menu's close leaves the focus to the dialog, not to its trigger.
	const toDialog = useRef(false);
	const dialogOf = (dialog: RailDialog) => {
		toDialog.current = true;
		onDialog(dialog);
	};
	const finalFocus = () => {
		const back = !toDialog.current;
		toDialog.current = false;
		return back;
	};
	return (
		<ContextMenu.Root popup={context}>
			<ContextMenu.Trigger render={<div className={styles.line} />}>
				{children}
				<Menu.Root popup={menu}>
					<Menu.Trigger
						render={
							<IconButton
								aria-label={t("actions", name)}
								className={styles.more}
								data-coding-more=""
								density="compact"
								hierarchy="tertiary"
							/>
						}
					>
						<MoreHorizIcon />
					</Menu.Trigger>
					<Menu.Portal>
						<Menu.Positioner align="end" sideOffset={4}>
							<Menu.Popup data-coding-menu="" finalFocus={finalFocus}>
								<Items
									close={() => menu.onOpenChange(false)}
									menu={items}
									onDialog={dialogOf}
									render={(item, run, disabled) =>
										item.kind === "link" ? (
											<Menu.LinkItem
												closeOnClick
												data-coding-action={item.id}
												href={item.href}
												icon={<ItemIcon item={item} />}
												key={item.id}
											>
												<ItemTitle item={item} />
											</Menu.LinkItem>
										) : (
											<Menu.Item
												className={item.danger ? styles.danger : undefined}
												closeOnClick={item.kind === "dialog"}
												data-coding-action={item.id}
												disabled={disabled}
												icon={<ItemIcon item={item} />}
												key={item.id}
												onClick={run}
											>
												<ItemTitle item={item} />
											</Menu.Item>
										)
									}
									group={(key, rows, first) => (
										<Fragment key={key}>
											{first ? null : <Menu.Separator />}
											{rows}
										</Fragment>
									)}
								/>
							</Menu.Popup>
						</Menu.Positioner>
					</Menu.Portal>
				</Menu.Root>
			</ContextMenu.Trigger>
			<ContextMenu.Portal>
				<ContextMenu.Positioner>
					<ContextMenu.Popup data-coding-context-menu="" finalFocus={finalFocus}>
						<Items
							close={() => context.onOpenChange(false)}
							menu={items}
							onDialog={dialogOf}
							render={(item, run, disabled) =>
								item.kind === "link" ? (
									<ContextMenu.LinkItem
										closeOnClick
										data-coding-action={item.id}
										href={item.href}
										icon={<ItemIcon item={item} />}
										key={item.id}
									>
										<ItemTitle item={item} />
									</ContextMenu.LinkItem>
								) : (
									<ContextMenu.Item
										className={item.danger ? styles.danger : undefined}
										closeOnClick={item.kind === "dialog"}
										data-coding-action={item.id}
										disabled={disabled}
										icon={<ItemIcon item={item} />}
										key={item.id}
										onClick={run}
									>
										<ItemTitle item={item} />
									</ContextMenu.Item>
								)
							}
							group={(key, rows, first) => (
								<Fragment key={key}>
									{first ? null : <ContextMenu.Separator />}
									{rows}
								</Fragment>
							)}
						/>
					</ContextMenu.Popup>
				</ContextMenu.Positioner>
			</ContextMenu.Portal>
		</ContextMenu.Root>
	);
}

/**
 * The phone's row: its ⋯ opens the menu as the row's sheet (`RowSheet`: the row's icon, name and kind above the items
 * as `ActionRow`s, the destructive ones last). Rename makes the sheet's name a field in place (Enter or leaving it
 * saves). Another item that opens a dialog closes the sheet and draws the dialog once the sheet ended (its hold handed
 * on in order: the sheet's released, then the dialog's taken); one that navigates does so with the sheet open (the
 * page takes its entry); one that calls closes it once done.
 */
function PhoneActions({
	menu,
	name,
	head,
	onDialog,
	onOpen,
	children,
}: {
	readonly menu: RowMenu;
	readonly name: string;
	readonly head: RowHead;
	readonly onDialog: (dialog: RailDialog) => void;
	readonly onOpen: (open: boolean) => void;
	readonly children: ReactNode;
}) {
	const { t } = useMessages(messages);
	const [open, setOpen] = useState(false);
	// Rename's call, once the sheet's Rename made its name a field.
	const [renaming, setRenaming] = useState<Extract<RailDialog, { readonly kind: "rename" }> | undefined>(undefined);
	// The dialog an item asked for, drawn once the sheet ended.
	const asked = useRef<RailDialog | undefined>(undefined);
	const ended = () => {
		setOpen(false);
		setRenaming(undefined);
		onOpen(false);
		const dialog = asked.current;
		asked.current = undefined;
		if (dialog !== undefined) onDialog(dialog);
	};
	return (
		<>
			<div className={styles.line}>
				{children}
				<IconButton
					aria-label={t("actions", name)}
					className={styles.touch}
					data-coding-more=""
					hierarchy="tertiary"
					onClick={() => {
						onOpen(true);
						setOpen(true);
					}}
				>
					<MoreHorizIcon />
				</IconButton>
			</div>
			{open ? (
				<RowSheet
					data={{ "data-coding-menu-sheet": "" }}
					Icon={head.Icon}
					line={head.line}
					onClose={ended}
					onRename={renaming?.rename}
					title={name}
				>
					{({ close, rename }) => (
						<Items
							close={close}
							group={(key, rows) => <RowList key={key}>{rows}</RowList>}
							menu={menu}
							onDialog={(dialog) => {
								if (dialog.kind === "rename") {
									setRenaming(dialog);
									rename();
									return;
								}
								asked.current = dialog;
								close();
							}}
							render={(item, run, disabled) => {
								const row = {
									danger: item.danger,
									data: { "data-coding-action": item.id },
									Icon: iconOf(item),
									label: <ItemTitle item={item} />,
									plain: !item.danger,
								};
								// A link or an action, never both (the row's press).
								return item.kind === "link" ? (
									<ActionRow key={item.id} {...row} href={item.href} />
								) : (
									<ActionRow key={item.id} {...row} disabled={disabled} onChoose={run} />
								);
							}}
						/>
					)}
				</RowSheet>
			) : null}
		</>
	);
}

/** The base items' icons, by name. */
const ICONS: Readonly<Record<MenuIconName, ComponentType>> = {
	new: AddIcon,
	settings: SettingsIcon,
	rename: EditIcon,
	link: LinkIcon,
	share: PersonAddIcon,
	move: MoveUpIcon,
	archive: ArchiveIcon,
	remove: DeleteIcon,
	restore: UnarchiveIcon,
	hide: VisibilityOffIcon,
	show: VisibilityIcon,
};

/** An item's icon: a base item's by name, a plugin action's own, or none. */
function iconOf(item: MenuItem): ComponentType | undefined {
	return typeof item.icon === "string" ? ICONS[item.icon] : item.icon;
}

/** An item's icon in a menu; none keeps its place empty. */
function ItemIcon({ item }: { readonly item: MenuItem }) {
	const Icon = iconOf(item);
	return Icon === undefined ? null : <Icon />;
}

/** An item's title in the reader's language. */
function ItemTitle({ item }: { readonly item: MenuItem }) {
	const text = useMessageText();
	return <>{text(item.title)}</>;
}

/**
 * The menu's items (`menu`, the row's: loading, then ready), the destructive ones apart, and a refusal above them;
 * `render` draws one with its click and whether it is held (a call out), `group` one run's drawn items.
 */
function Items({
	menu,
	render,
	group,
	close,
	onDialog,
}: {
	readonly menu: RowMenu;
	readonly render: (item: MenuItem, run: () => void, disabled: boolean) => ReactNode;
	readonly group: (key: string, rows: ReactNode, first: boolean) => ReactNode;
	readonly close: () => void;
	readonly onDialog: (dialog: RailDialog) => void;
}) {
	const { t } = useMessages(messages);
	const action = useAction();
	// This opening's items are drawn: a call answering once they are gone (the menu closed) closes nothing.
	const shown = useRef(false);
	useEffect(() => {
		shown.current = true;
		return () => {
			shown.current = false;
		};
	}, []);
	if (menu.kind === "loading") return <Text data-coding-menu-loading="">{t("loadingThings")}</Text>;
	if (menu.kind === "unavailable") return <Text data-coding-menu-unavailable="">{t("notAllowed")}</Text>;
	if (menu.kind === "failed") return <ErrorLine text={menu.error} />;
	return (
		<>
			<ErrorLine text={action.error} />
			{groupsOf(menu.items).map((items, at) =>
				group(
					`group-${items[0]!.id}`,
					items.map((item) =>
						render(
							item,
							() => {
								// A link is followed by the page's listener: nothing to run.
								if (item.kind === "link") return;
								if (item.kind === "dialog") {
									onDialog(item.dialog);
									return;
								}
								void action.run(item.run).then((result) => {
									if (result.kind === "done" && shown.current) close();
								});
							},
							action.pending,
						),
					),
					at === 0,
				),
			)}
		</>
	);
}

/** `items` cut into their runs: the items, then the destructive ones apart. */
function groupsOf(items: readonly MenuItem[]): MenuItem[][] {
	const groups: MenuItem[][] = [];
	for (const item of items) {
		const last = groups.at(-1);
		if (last !== undefined && last[0]!.danger === item.danger) last.push(item);
		else groups.push([item]);
	}
	return groups;
}
