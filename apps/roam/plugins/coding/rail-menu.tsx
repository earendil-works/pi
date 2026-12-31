// A rail row's menu (target §20, "The rail"): right click, ⋯ and Shift+F10 or the ContextMenu key on a desktop, the
// row's sheet from ⋯ on a phone. A move to a target is a link item, so it can be copied or opened elsewhere.
// `MenuActions` draws any line's menu (an archived row's too) and the line's end: one cell holding its words, or its
// status mark in their place where it has one, and on a desktop ⋯, which rail.module.css shows in place of either while
// the line is hovered, has keyboard focus or its menu is open (on a phone ⋯ after the cell). A fixed thing's menu heads
// its items with saying so, the reason it offers no Move or Delete; a failed session's with its failure, as ⋯ covers
// its mark on a hover. While the menu, or a dialog it opened, is open, a row holds the levels its items read, so what
// an item's call goes through stays held until the dialog closes; closed, it holds nothing. A dialog whose item went
// while it is open (a demotion took its Remove) closes with it. A call answering after its menu closed closes no menu
// opened since. The menus are the ones its `RailRowView` was given, never the app frame's: a view over a fixture has
// its menus too.

import { IconButton, type MenuPopupProps, Text } from "@earendil-works/elanor-react";
import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import {
	ActionRow,
	AddIcon,
	ArchiveIcon,
	ContextMenu,
	DeleteIcon,
	EditIcon,
	ErrorLine,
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
	useKeyMatch,
	useMessages,
	useMessageText,
	useNames,
	useNarrowViewport,
	usePopup,
	VisibilityIcon,
	VisibilityOffIcon,
} from "@earendil-works/pi-roam/v1/web";
import {
	type AnchorHTMLAttributes,
	type ComponentType,
	type Dispatch,
	Fragment,
	type KeyboardEvent,
	type ReactNode,
	type RefObject,
	type SetStateAction,
	useEffect,
	useLayoutEffect,
	useRef,
	useState,
} from "react";
import type { RailRow } from "./contract.web.ts";
import { messages } from "./messages.ts";
import { closeOf } from "./open-dialog.ts";
import styles from "./rail.module.css";
import { useCanPin, usePinSource } from "./rail-data.tsx";
import { RailDialogView } from "./rail-dialogs.tsx";
import { OpenRowMenu } from "./rail-keys.ts";
import {
	builtInMenu,
	type HideCall,
	type MenuIconName,
	type MenuItem,
	type MenuLevels,
	nextOf,
	type PinCall,
	type RailDialog,
	type RailMenus,
	type RowMenu,
} from "./rail-model.ts";
import { RenameField, useRenameLink } from "./rail-rename.tsx";
import { useFailure } from "./session-rows.tsx";

/**
 * A row's head in its sheets: its icon, its line (its kind, or nothing where its name says it) and its note (a fixed
 * thing's "Fixed: it comes with this place", a failed session's failure; else nothing), which its menu starts with.
 */
type RowHead = { readonly Icon: ComponentType; readonly line: string | null; readonly note: string | null };

/**
 * The row's lead and link with its menu, by the viewport's form, and `end` (its words at the line's
 * end) or in their place `status` (its status mark: given where the row's kind gives a mark, drawing nothing while it
 * has none), `access` (its access mark) before them; `Icon` the row's (its sheet's head).
 */
export function RowActions({
	row,
	link,
	lead,
	away,
	Icon,
	menus,
	end,
	status,
	access,
	children,
}: {
	readonly row: RailRow;
	readonly link: RefObject<HTMLAnchorElement | null>;
	readonly lead: ReactNode;
	readonly away: boolean;
	readonly Icon: ComponentType;
	readonly menus: RailMenus;
	readonly end: ReactNode;
	readonly status?: ReactNode;
	readonly access?: ReactNode;
	readonly children: (props: AnchorHTMLAttributes<HTMLAnchorElement>) => ReactNode;
}) {
	const { t } = useMessages(messages);
	const narrow = useNarrowViewport();
	const state = useMenuState();
	const names = useNames();
	const kind = names.kind(row.kind === "workspace" ? row.workspaceKind : row.thingKind);
	const failure = useFailure(row);
	// The row's head in its sheets: its icon, and its kind (a name that is its kind's title says the kind already).
	const head = {
		Icon,
		line: kind === row.name ? null : kind,
		note: row.kind === "thing" && row.fixed ? t("fixed") : failure,
	};
	const { dialog, setDialog } = state;
	const editing = dialog?.kind === "rename";
	const [checking, setChecking] = useState(false);
	const onLink = !narrow && !away && !state.open;
	const gesture = useRenameLink(() => setChecking(true));
	const levels = menus.levelsOf(row);
	const own = menus.source.useFacts(state.held || checking ? levels.own : undefined);
	// Rename uses only the row's own call. The other actions can also need its parent or its neighbours.
	const withNeighbours = state.held && !editing;
	const parent = menus.source.useFacts(withNeighbours || checking ? levels.parent : undefined);
	const sessions = menus.source.useLevel(
		withNeighbours ? levels.sessions?.at(-1) : undefined,
		levels.sessions ?? NO_PATH,
	);
	const canPin = useCanPin(state.open && levels.sessions !== undefined);
	const marks = usePinSource().usePin(canPin ? row : undefined);
	const move = useRowFocus(link, row, withNeighbours, sessions);
	const pin: PinCall | undefined =
		marks.kind === "ready"
			? (session, pinned, ctx) => {
					move.current = pinned ? { kind: "pin" } : { kind: "unpin", path: marks.value.path };
					return marks.value.pin(session, pinned, ctx);
				}
			: undefined;
	const hide: HideCall | undefined =
		marks.kind === "ready"
			? (session, hidden, ctx) => {
					move.current = hidden ? { kind: "hide" } : { kind: "unhide", path: row.path };
					return marks.value.hide(session, hidden, ctx);
				}
			: undefined;
	// Read while a dialog is open too, so a dialog whose item went closes with it.
	const items = state.held || checking ? builtInMenu(menus, row, { own, parent, sessions, pin, hide }) : LOADING;
	// A dialog whose item went while it is open (a demotion took its Remove or Move): it closes with it. An effect, not a
	// value derived in render: the items come from the row's levels' facts (its own, its parent's, the sessions'), each
	// its own hold answering in its own time, and the dialog is state of this row's menu that outlives their answers.
	useLayoutEffect(() => {
		if (dialog === undefined || dialog.kind === "rename" || items.kind !== "ready") return;
		const offered = [...items.items, ...items.end].some(
			(item) => item.kind === "dialog" && item.dialog.kind === dialog.kind,
		);
		if (!offered) setDialog(undefined);
	}, [dialog, items, setDialog]);
	const back = useRef(false);
	useLayoutEffect(() => {
		if (!editing && back.current) {
			back.current = false;
			if (document.activeElement === document.body) link.current?.focus();
		}
	}, [editing, link]);
	// The row may not be held yet. A key, moving focus or opening another menu withdraws the request.
	useLayoutEffect(() => {
		if (!checking || (onLink && items.kind === "loading")) return;
		setChecking(false);
		if (!onLink || link.current !== document.activeElement || items.kind !== "ready") return;
		for (const item of items.items) {
			if (item.kind === "dialog" && item.dialog.kind === "rename") {
				setDialog(item.dialog);
				break;
			}
		}
	}, [checking, items, onLink, link, setDialog]);
	const cancel = checking ? () => setChecking(false) : undefined;
	let menu: LineMenu = items;
	if (marks.kind === "failed") menu = { ...items, pinNotice: <ErrorLine text={marks.error} /> };
	if (marks.kind === "unavailable") menu = { ...items, pinNotice: <Text>{marks.why ?? t("notAvailable")}</Text> };
	return (
		<MenuActions
			access={access}
			end={end}
			head={head}
			menu={menu}
			name={row.name}
			narrow={narrow}
			state={state}
			status={status}
		>
			{lead}
			{children({
				...(onLink ? gesture : undefined),
				"aria-busy": checking || undefined,
				hidden: editing,
				onBlur: cancel,
				onKeyDown: cancel,
			})}
			{editing ? (
				<RenameField
					dialog={dialog}
					name={row.name}
					onEnd={(focus) => {
						back.current = focus === "row";
						closeOf(setDialog, dialog)();
					}}
				/>
			) : null}
		</MenuActions>
	);
}

/** A pin hold failure is a notice inside the menu, not a refusal of the row's other actions. */
type LineMenu = RowMenu & { readonly pinNotice?: ReactNode };

/** Where a pin or hide action sends its session; Unpin and Unhide can return it behind a fold. */
type PinMove = { kind: "pin" | "hide" } | { kind: "unpin" | "unhide"; path: readonly WorkspaceId[] };

/** A moved or archived row loses its trigger. Hand focus on after both sections have committed the move. */
function useRowFocus(
	link: RefObject<HTMLAnchorElement | null>,
	row: RailRow,
	held: boolean,
	sessions: MenuLevels["sessions"],
) {
	const move = useRef<PinMove | undefined>(undefined);
	const neighbour = useRef<WorkspaceId | undefined>(undefined);
	useLayoutEffect(() => {
		if (held && row.kind === "workspace") {
			neighbour.current = nextOf(row, sessions);
		}
	}, [held, row, sessions]);
	useLayoutEffect(() => {
		const anchor = link.current;
		if (!anchor || row.kind !== "workspace") return;
		return () => {
			// The menu can close before the Selection moves its row and leave focus on the body.
			const pending = move.current !== undefined && document.activeElement === document.body;
			if (!held && !pending && !anchor.parentElement?.contains(document.activeElement)) return;
			// The frame owns the scroll area even when a plugin replaces RailView. A plugin's section
			// may repeat the same session, so only look for links in the destination section.
			const rail = anchor.closest("[data-coding-rail-scroll]");
			if (!rail) return;
			const section = anchor.closest("[data-coding-pinned], [data-coding-hidden], [data-coding-places]");
			const rows = [...(section?.querySelectorAll<HTMLElement>("[data-coding-row]") ?? [])];
			const at = rows.indexOf(anchor);
			queueMicrotask(() => {
				if (anchor.isConnected || !rail.isConnected) return;
				const places = rail.querySelector("[data-coding-places]");
				const pinned = rail.querySelector("[data-coding-pinned]");
				const find = (where: Element | null, id: WorkspaceId | undefined) =>
					id === undefined ? null : where?.querySelector<HTMLElement>(`[data-coding-row='${id}']`);
				const destination = move.current;
				let target: HTMLElement | null | undefined;
				switch (destination?.kind) {
					case "pin":
						target = find(pinned, row.workspace);
						break;
					case "unpin":
					case "unhide":
						// An unhidden session can go back to Pinned.
						if (destination.kind === "unhide") target = find(pinned, row.workspace);
						// Neither opens a fold. Focus the nearest visible place if the row is behind one.
						for (let i = destination.path.length - 1; i >= 0 && !target; --i) {
							target = find(places, destination.path[i]);
						}
						break;
					case "hide":
					case undefined:
						target = find(places, neighbour.current) ?? find(pinned, neighbour.current);
						break;
				}
				const next =
					target ??
					rows.slice(at + 1).find((e) => e.isConnected) ??
					rows.slice(0, at).findLast((e) => e.isConnected) ??
					rail.querySelector<HTMLElement>("[data-coding-archive-fold]");
				next?.focus();
			});
		};
	}, [link, row.kind, row.workspace, held]);
	return move;
}

/**
 * What a line's menu has open: the desktop's popups (their open states theirs: Back closes them, and so lets go of
 * what they hold), the phone's sheet, the dialog an item opened. Only an `open` popup or sheet needs the pin call;
 * the row's levels stay `held` through a dialog too.
 */
export type MenuState = {
	readonly context: Popup;
	readonly more: Popup;
	readonly sheet: boolean;
	setSheet(open: boolean): void;
	readonly dialog: RailDialog | undefined;
	readonly setDialog: Dispatch<SetStateAction<RailDialog | undefined>>;
	readonly open: boolean;
	readonly held: boolean;
};

/** A line's menu state (see `MenuState`), nothing open at first. */
export function useMenuState(): MenuState {
	const [dialog, setDialog] = useState<RailDialog | undefined>(undefined);
	const [sheet, setSheet] = useState(false);
	const context = usePopup();
	const more = usePopup();
	const open = sheet || context.open || more.open;
	return { context, more, sheet, setSheet, dialog, setDialog, open, held: open || dialog !== undefined };
}

/**
 * `children` (a line's lead and name) with `menu`, by the viewport's form: right click and ⋯ on a desktop, ⋯ opening
 * the line's sheet (`head` its head) on a phone; the dialog an item opened beside it. The line ends with one cell: `end`
 * (its words), or `status` in their place while it draws a mark, and on a desktop ⋯ after `controls` (more buttons
 * shown with it, an archived row's Delete; a phone has them in the sheet), shown in their place; on a phone ⋯ after
 * the cell. `access` (a place's access mark) stands before the cell, shown also while ⋯ or a mark takes its place.
 */
export function MenuActions({
	menu,
	name,
	head,
	narrow,
	state,
	end,
	status,
	access,
	controls,
	children,
}: {
	readonly menu: LineMenu;
	readonly name: string;
	readonly head: RowHead;
	readonly narrow: boolean;
	readonly state: MenuState;
	readonly end: ReactNode;
	readonly status?: ReactNode;
	readonly access?: ReactNode;
	readonly controls?: ReactNode;
	readonly children: ReactNode;
}) {
	const { dialog, setDialog } = state;
	const shown =
		dialog === undefined || dialog.kind === "rename" ? null : (
			<RailDialogView dialog={dialog} onClose={closeOf(setDialog, dialog)} />
		);
	// The dialog sits beside the line, not in it: its events never reach the line's menu triggers.
	return (
		<>
			{narrow ? (
				<PhoneActions
					access={access}
					end={end}
					head={head}
					menu={menu}
					name={name}
					onDialog={setDialog}
					onOpen={state.setSheet}
					status={status}
				>
					{children}
				</PhoneActions>
			) : (
				<DesktopActions
					access={access}
					context={state.context}
					controls={controls}
					editing={dialog?.kind === "rename"}
					end={end}
					menu={menu}
					more={state.more}
					name={name}
					note={head.note}
					onDialog={setDialog}
					status={status}
				>
					{children}
				</DesktopActions>
			)}
			{shown}
		</>
	);
}

/**
 * A line's end: one cell at its end holding its words, or `status` (its status mark, where the row's kind gives one) in
 * their place while it draws a mark, so a column of rows' marks and words all end at one edge, with no box kept for a
 * mark a row hasn't; `children` (a desktop's ⋯ and the controls shown with it) in the same cell, shown in place of
 * either (rail.module.css); then `after` (a phone's ⋯). `access` (a place's access mark) stands before the cell: it
 * stays while ⋯ or a mark takes the words' place.
 */
export function LineEnd({
	status,
	words,
	access,
	after,
	children,
}: {
	readonly status?: ReactNode;
	readonly access?: ReactNode;
	readonly words: ReactNode;
	readonly after?: ReactNode;
	readonly children?: ReactNode;
}) {
	return (
		<span className={styles.end}>
			{access}
			<span className={styles.cell}>
				{/* The mark before the words: the rule hiding the words while a mark shows is a sibling rule (rail.module.css). */}
				{status === undefined ? null : (
					<span className={styles.status} data-coding-status="">
						{status}
					</span>
				)}
				<span className={styles.meta}>{words}</span>
				{children === undefined ? null : <span className={styles.reveal}>{children}</span>}
			</span>
			{after}
		</span>
	);
}

/** A menu closed: no items asked for. */
const LOADING: RowMenu = { kind: "loading" };

/** A row with no sessions level: its path, never read. */
const NO_PATH: readonly WorkspaceId[] = [];

/**
 * The desktop's row: right click opens the menu (`context`'s popup), and so does its ⋯ (`more`'s), which shares the
 * end's cell with `end` and `status`, and so do the menu's keys (`OpenRowMenu`: Shift+F10, the ContextMenu key) on
 * the line, opening ⋯'s menu: anchored at the row, not where a pointer last was, its close giving the focus back to
 * where the key was pressed. The row holds what the items need while either is open. A `note` labels the first group
 * of items in both popups (the items it explains).
 */
function DesktopActions({
	menu: items,
	name,
	note,
	onDialog,
	context,
	more: menu,
	editing,
	end,
	status,
	access,
	controls,
	children,
}: {
	readonly menu: LineMenu;
	readonly name: string;
	readonly note: string | null;
	readonly onDialog: (dialog: RailDialog) => void;
	readonly context: Popup;
	readonly more: Popup;
	readonly editing: boolean;
	readonly end: ReactNode;
	readonly status: ReactNode;
	readonly access: ReactNode;
	readonly controls: ReactNode;
	readonly children: ReactNode;
}) {
	const { t } = useMessages(messages);
	const isMenuKey = useKeyMatch(OpenRowMenu);
	// An item that opened a dialog: the menu's close leaves the focus to the dialog, not to its trigger.
	const toDialog = useRef(false);
	// Where the menu's key was pressed (the row's link): the menu's close gives it the focus back, not ⋯.
	const keyedFrom = useRef<HTMLElement | null>(null);
	const dialogOf = (dialog: RailDialog) => {
		toDialog.current = true;
		onDialog(dialog);
	};
	// A pointer dismissal must not refocus ⋯, which may still have a focus ring from an earlier Tab.
	const finalFocus: MenuPopupProps["finalFocus"] = (closeType) => {
		const back = !toDialog.current && (closeType === "keyboard" || closeType === "");
		const from = keyedFrom.current;
		toDialog.current = false;
		keyedFrom.current = null;
		return back && from !== null ? from : back;
	};
	const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
		// A DOM event's target: a trust boundary of the browser's. A press in the open menu (a portal, whose events
		// bubble here through React) is the menu's own.
		const { target } = event;
		if (!(target instanceof HTMLElement) || !event.currentTarget.contains(target) || !isMenuKey(event.nativeEvent))
			return;
		event.preventDefault();
		keyedFrom.current = target;
		menu.onOpenChange(true);
	};
	return (
		<ContextMenu.Root disabled={editing} popup={context}>
			<ContextMenu.Trigger onKeyDown={editing ? undefined : onKeyDown} render={<div className={styles.line} />}>
				{children}
				<LineEnd access={access} status={status} words={end}>
					{controls}
					<Menu.Root disabled={editing} popup={menu}>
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
										group={runsWith(Menu, note)}
									/>
								</Menu.Popup>
							</Menu.Positioner>
						</Menu.Portal>
					</Menu.Root>
				</LineEnd>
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
							group={runsWith(ContextMenu, note)}
						/>
					</ContextMenu.Popup>
				</ContextMenu.Positioner>
			</ContextMenu.Portal>
		</ContextMenu.Root>
	);
}

/** The parts a desktop popup draws its runs of items with (`Menu`'s, `ContextMenu`'s). */
type RunParts = Pick<typeof Menu, "Group" | "GroupLabel" | "Separator">;

/**
 * A desktop popup's runs of items (`Items`' `group`) drawn with `parts`: `note` (if any) labels the first run, the
 * items it explains; a separator stands between runs.
 */
function runsWith(parts: RunParts, note: string | null) {
	return (key: string, rows: ReactNode, first: boolean) =>
		first && note !== null ? (
			<parts.Group key={key}>
				<parts.GroupLabel data-coding-note="">{note}</parts.GroupLabel>
				{rows}
			</parts.Group>
		) : (
			<Fragment key={key}>
				{first ? null : <parts.Separator />}
				{rows}
			</Fragment>
		);
}

/**
 * The phone's row: its status mark and its words, then its ⋯ at the line's end, which opens the menu as the row's sheet
 * (`RowSheet`: the row's icon, name and kind, a fixed thing's note in the kind's place, above the items as
 * `ActionRow`s, the destructive ones last). Rename makes the sheet's name a field in place (Enter or leaving it saves).
 * Another item that opens a dialog closes the sheet and draws the dialog once the sheet ended (its hold handed on in
 * order: the sheet's released, then the dialog's taken); one that navigates does so with the sheet open (the page takes
 * its entry); one that calls closes it once done.
 */
function PhoneActions({
	menu,
	name,
	head,
	onDialog,
	onOpen,
	end,
	status,
	access,
	children,
}: {
	readonly menu: LineMenu;
	readonly name: string;
	readonly head: RowHead;
	readonly onDialog: (dialog: RailDialog) => void;
	readonly onOpen: (open: boolean) => void;
	readonly end: ReactNode;
	readonly status: ReactNode;
	readonly access: ReactNode;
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
				<LineEnd
					access={access}
					after={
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
					}
					status={status}
					words={end}
				/>
			</div>
			{open ? (
				<RowSheet
					data={{ "data-coding-menu-sheet": "" }}
					Icon={head.Icon}
					// A fixed thing's note says more than its kind, which its icon shows already.
					line={head.note ?? head.line}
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
 * The menu's items (`menu`, the row's: loading, then ready), its `end` (Archive, Delete…) apart, and a refusal above them;
 * `render` draws one with its click and whether it is held (a call out), `group` one run's drawn items.
 */
function Items({
	menu,
	render,
	group,
	close,
	onDialog,
}: {
	readonly menu: LineMenu;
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
			{menu.pinNotice}
			<ErrorLine text={action.error} />
			{[menu.items, menu.end]
				.filter((run) => run.length > 0)
				.map((items, at) =>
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
