// A rail row's menu (target §20, "The rail"): on a desktop its right click and its ⋯ (Elanor's `ContextMenu` and
// `Menu`, each root with `usePopup`, so Back closes it); on a phone its ⋯ (only: no long press) opens it as the row's
// sheet (the things plugin's `RowSheet`, the one bottom sheet of every row: sized to its items, the row's icon, name
// and kind above them under a drag handle; one history entry: Back, a tap outside or a swipe down closes it). Each item
// has its icon, on a phone an `ActionRow` on the settings rows' grid; Remove comes last, apart, in the danger colour.
// The items are the model's (`menu(row)`: loading until the ticks it needs are held, which opening asks for through
// `openMenu`); an item that runs keeps the menu open while it runs and shows a refusal above the items, closing once
// it is done; one that opens a dialog closes the menu and draws the dialog (`rail-dialogs.tsx`), the row's menu kept
// open for the model while the dialog is (what its call needs stays held). The menu reads the model its `RailRowView`
// was given (`RowMenuModel`), never the app frame's: a view over a fixture has its menus too. The rows' open handlers
// read it through one stable box per row, so a new model renders again only the menus that are open.

import { ContextMenu, IconButton, Menu, Text } from "@earendil-works/elanor-react";
import {
	ActionRow,
	AddIcon,
	ArchiveIcon,
	DeleteIcon,
	EditIcon,
	LinkIcon,
	MoreHorizIcon,
	MoveUpIcon,
	PersonAddIcon,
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
import {
	type ComponentType,
	createContext,
	Fragment,
	type ReactNode,
	type RefObject,
	useContext,
	useEffect,
	useRef,
	useState,
} from "react";
import type { RailRow } from "./contract.web.ts";
import { messages } from "./messages.ts";
import { closeOf } from "./open-dialog.ts";
import styles from "./rail.module.css";
import { RailDialogView } from "./rail-dialogs.tsx";
import type { MenuIconName, MenuItem, RailDialog, RailModel } from "./rail-model.ts";

/** A row's head in its sheets: its icon and its line (its kind, or nothing where its name says it). */
export type RowHead = { readonly Icon: ComponentType; readonly line: string | null };

/** The model the row's open menu reads. */
const MenuModel = createContext<RailModel | undefined>(undefined);

/** The row's latest model, in a box the row keeps: what its handlers call. */
const MenuOpener = createContext<RefObject<RailModel> | undefined>(undefined);

/** Gives the menu of the row in `children` the model `model` (see the file's head). */
export function RowMenuModel({ model, children }: { readonly model: RailModel; readonly children: ReactNode }) {
	const box = useRef(model);
	box.current = model;
	return (
		<MenuOpener.Provider value={box}>
			<MenuModel.Provider value={model}>{children}</MenuModel.Provider>
		</MenuOpener.Provider>
	);
}

/** The row's model box (the row's `RailRowView` provides it). */
function useOpener(): RefObject<RailModel> {
	// Every row renders inside its RailRowView, which provides it.
	return useContext(MenuOpener)!;
}

/** `children` (a row's line) with the row's menu, by the viewport's form; `Icon` the row's (its sheet's head). */
export function RowActions({
	row,
	name,
	Icon,
	narrow,
	children,
}: {
	readonly row: RailRow;
	readonly name: string;
	readonly Icon: ComponentType;
	readonly narrow: boolean;
	readonly children: ReactNode;
}) {
	const [dialog, setDialog] = useState<RailDialog | undefined>(undefined);
	const opener = useOpener();
	const names = useNames();
	const kind = names.kind(row.kind === "workspace" ? row.workspaceKind : row.thingKind);
	// The row's head in its sheets: its icon, and its kind (a name that is its kind's title says the kind already).
	const head = { Icon, line: kind === name ? null : kind };
	// A dialog keeps its row's menu open for the model: what its call goes through stays held until it closes.
	useEffect(() => {
		if (dialog === undefined) return;
		opener.current.openMenu(row);
		return () => opener.current.openMenu(undefined);
	}, [dialog, row, opener]);
	const shown =
		dialog === undefined ? null : <RailDialogView dialog={dialog} head={head} onClose={closeOf(setDialog, dialog)} />;
	// The dialog sits beside the row, not in it: its events never reach the row's menu triggers.
	return (
		<>
			{narrow ? (
				<PhoneActions head={head} name={name} onDialog={setDialog} row={row}>
					{children}
				</PhoneActions>
			) : (
				<DesktopActions name={name} onDialog={setDialog} row={row}>
					{children}
				</DesktopActions>
			)}
			{shown}
		</>
	);
}

/** The menu's open state: `usePopup`'s, telling the model which row's menu is open (it holds what the items need). */
function useRowPopup(row: RailRow) {
	const opener = useOpener();
	const popup = usePopup();
	return {
		open: popup.open,
		onOpenChange: (open: boolean) => {
			popup.onOpenChange(open);
			opener.current.openMenu(open ? row : undefined);
		},
	};
}

/** The desktop's row: right click opens the menu, and so does its ⋯. */
function DesktopActions({
	row,
	name,
	onDialog,
	children,
}: {
	readonly row: RailRow;
	readonly name: string;
	readonly onDialog: (dialog: RailDialog) => void;
	readonly children: ReactNode;
}) {
	const { t } = useMessages(messages);
	const context = useRowPopup(row);
	const menu = useRowPopup(row);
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
									onDialog={dialogOf}
									render={(item, run, disabled) => (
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
									)}
									row={row}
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
							onDialog={dialogOf}
							render={(item, run, disabled) => (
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
							)}
							row={row}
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
	row,
	name,
	head,
	onDialog,
	children,
}: {
	readonly row: RailRow;
	readonly name: string;
	readonly head: RowHead;
	readonly onDialog: (dialog: RailDialog) => void;
	readonly children: ReactNode;
}) {
	const { t } = useMessages(messages);
	const opener = useOpener();
	const [open, setOpen] = useState(false);
	// Rename's call, once the sheet's Rename made its name a field.
	const [renaming, setRenaming] = useState<Extract<RailDialog, { readonly kind: "rename" }> | undefined>(undefined);
	// The dialog an item asked for, drawn once the sheet ended.
	const asked = useRef<RailDialog | undefined>(undefined);
	const ended = () => {
		setOpen(false);
		setRenaming(undefined);
		opener.current.openMenu(undefined);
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
						opener.current.openMenu(row);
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
							onDialog={(dialog) => {
								if (dialog.kind === "rename") {
									setRenaming(dialog);
									rename();
									return;
								}
								asked.current = dialog;
								close();
							}}
							render={(item, run, disabled) => (
								<ActionRow
									danger={item.danger}
									data={{ "data-coding-action": item.id }}
									disabled={disabled}
									Icon={iconOf(item)}
									key={item.id}
									label={<ItemTitle item={item} />}
									onChoose={run}
									plain={!item.danger}
								/>
							)}
							row={row}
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
 * The menu's items from the model (re-read as it changes: loading, then ready), the destructive ones apart, and a
 * refusal above them; `render` draws one with its click and whether it is held (a call out), `group` one run's drawn
 * items.
 */
function Items({
	row,
	render,
	group,
	close,
	onDialog,
}: {
	readonly row: RailRow;
	readonly render: (item: MenuItem, run: () => void, disabled: boolean) => ReactNode;
	readonly group: (key: string, rows: ReactNode, first: boolean) => ReactNode;
	readonly close: () => void;
	readonly onDialog: (dialog: RailDialog) => void;
}) {
	const { t } = useMessages(messages);
	// Inside the row's RailRowView, which provides it.
	const menu = useContext(MenuModel)!.menu(row);
	const action = useAction();
	if (menu.kind === "loading") return <Text data-coding-menu-loading="">{t("loadingThings")}</Text>;
	return (
		<>
			{action.error === undefined ? null : (
				<Text data-coding-menu-error="" role="alert">
					{action.error}
				</Text>
			)}
			{groupsOf(menu.items).map((items, at) =>
				group(
					`group-${items[0]!.id}`,
					items.map((item) =>
						render(
							item,
							() => {
								if (item.kind === "dialog") {
									onDialog(item.dialog);
									return;
								}
								action.run(async (ctx) => {
									await item.run(ctx);
									close();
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
