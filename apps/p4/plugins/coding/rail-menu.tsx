// A rail row's menu (target §20, "The rail"): on a desktop its right click and its ⋯ (Elanor's `ContextMenu` and
// `Menu`, each root with `usePopup`, so Back closes it); on a phone its ⋯ (only: no long press) opens it as the row's
// sheet (the things plugin's `RowSheet`, the one bottom sheet of every row: sized to its items, the row's icon, name
// and kind above them under a drag handle; one history entry: Back, a tap outside or a swipe down closes it). Each item
// has its icon, on a phone an `ActionRow` on the settings rows' grid; Delete comes last, apart, in the danger colour; a
// move to a target (Settings, "Open in") is a link item (`Menu.LinkItem`, a linked `ActionRow`), so it can be copied or
// opened elsewhere, and on a phone it goes with the sheet open (the page takes its entry).
// The items are the model's (`RailMenus.menu`: loading until the levels it reads are in, "You can't do that here any
// more" when the row's level went for the reader, its words when it failed): while the menu, or a dialog it opened, is
// open, the row holds those levels through the model's level source (`RailMenus.levelsOf`), so what an item's call goes
// through stays held until the dialog closes; closed, it holds nothing. An item that runs keeps the menu open while it
// runs and shows a refusal above the items, closing once it is done, and only the opening it ran in: a call answering
// after that menu closed (Escape, Back) closes no menu opened since. One that opens a dialog closes the menu and draws
// the dialog (`rail-dialogs.tsx`). The menus are the ones its `RailRowView` was given
// (`RailModel.menus`), never the app frame's: a view over a fixture has its menus too.

import { ContextMenu, IconButton, Menu, Text } from "@earendil-works/elanor-react";
import {
	ActionRow,
	AddIcon,
	ArchiveIcon,
	DeleteIcon,
	EditIcon,
	ErrorLine,
	LinkIcon,
	MoreHorizIcon,
	MoveUpIcon,
	PersonAddIcon,
	type Popup,
	RowList,
	RowSheet,
	SettingsIcon,
	useAction,
	useMessages,
	useMessageText,
	useNames,
	usePopup,
	VisibilityIcon,
	VisibilityOffIcon,
} from "@earendil-works/p4/v1/web";
import { type ComponentType, Fragment, type ReactNode, useEffect, useRef, useState } from "react";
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
	const [dialog, setDialog] = useState<RailDialog | undefined>(undefined);
	// The phone's sheet open; the desktop's menus' open states are their popups' (Back closes them, and so lets go of
	// what they hold).
	const [open, setOpen] = useState(false);
	const context = usePopup();
	const more = usePopup();
	const names = useNames();
	const kind = names.kind(row.kind === "workspace" ? row.workspaceKind : row.thingKind);
	// The row's head in its sheets: its icon, and its kind (a name that is its kind's title says the kind already).
	const head = { Icon, line: kind === name ? null : kind };
	// Held while the menu or a dialog it opened is open: what an item's call goes through stays held until it closes.
	const held = open || context.open || more.open || dialog !== undefined;
	const levels = menus.levelsOf(row);
	const own = menus.source.useFacts(held ? levels.own : undefined);
	const parent = menus.source.useFacts(held ? levels.parent : undefined);
	const menu = held ? menus.menu(row, { own, parent }) : LOADING;
	const shown =
		dialog === undefined ? null : <RailDialogView dialog={dialog} head={head} onClose={closeOf(setDialog, dialog)} />;
	// The dialog sits beside the row, not in it: its events never reach the row's menu triggers.
	return (
		<>
			{narrow ? (
				<PhoneActions head={head} menu={menu} name={name} onDialog={setDialog} onOpen={setOpen}>
					{children}
				</PhoneActions>
			) : (
				<DesktopActions context={context} menu={menu} more={more} name={name} onDialog={setDialog}>
					{children}
				</DesktopActions>
			)}
			{shown}
		</>
	);
}

/** A menu closed: no items asked for. */
const LOADING: RowMenu = { kind: "loading" };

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
		<ContextMenu.Root {...context}>
			<ContextMenu.Trigger render={<div className={styles.line} />}>
				{children}
				<Menu.Root {...menu}>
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
