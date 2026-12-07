// Super Admin's actions (target §21, "Super Admin": the action table): each in a node's ⋯ menu and right click on a
// desktop, or a sheet on a long press (and its ⋯) on a phone; a desktop row also takes the tree's drag props
// (`rowProps`: a workspace dragged onto another, `useWorkspaceDrag`). An action shows only when the reference has the
// member its tick gives (`withTicks` on the node's `Workspace` reference, its parent's, or the row's own fields), so
// nothing is offered and then refused. Confirms name no counts; a refusal shows as the server words it, at the top of
// the tree.

import { Button, ContextMenu, Field, IconButton, Input, Menu, Stack, Text } from "@earendil-works/elanor-react";
import {
	type ArchivedRow,
	type Context,
	type Reference,
	type ThingListRow,
	Workspace,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/p4/v1";
import {
	AddThing,
	type DragProps,
	Invite,
	ManageDialog,
	MoreHorizIcon,
	type Sheet,
	SheetFrame,
	useAction,
	useHeld,
	useMessages,
	usePopup,
	useSheet,
	useWatch,
} from "@earendil-works/p4/v1/web";
import { type PointerEvent, type ReactNode, useEffect, useRef, useState } from "react";
import styles from "./admin.module.css";
import { useAdmin } from "./admin-context.ts";
import { messages } from "./messages.ts";

/**
 * One action of a node: its name (its `data-admin-action` hook), its label, and what it does (`open` navigates; `do`
 * opens a dialog or calls).
 */
export type ActionItem = {
	readonly action: string;
	readonly label: string;
	readonly kind: "open" | "do";
	readonly run: () => void;
};

/** A node's actions and the dialog one of them opened. */
export type Actions = { readonly items: readonly ActionItem[]; readonly dialog: ReactNode };

/**
 * A tree row with its actions: on a desktop its ⋯ menu and its right click, on a phone a sheet on a long press or its
 * ⋯; a row without actions is the row alone. `rowProps`: a desktop row's drag props, spread on the row.
 */
export function WithActions({
	name,
	items,
	narrow,
	rowProps,
	children,
}: {
	readonly name: string;
	readonly items: readonly ActionItem[];
	readonly narrow: boolean;
	readonly rowProps?: DragProps;
	readonly children: ReactNode;
}) {
	if (items.length === 0)
		return (
			<div className={styles.row} {...rowProps}>
				{children}
			</div>
		);
	return narrow ? (
		<PhoneActions name={name} items={items}>
			{children}
		</PhoneActions>
	) : (
		<DesktopActions name={name} items={items} rowProps={rowProps}>
			{children}
		</DesktopActions>
	);
}

/** The desktop's row: right click opens the actions, and so does its ⋯ menu. */
function DesktopActions({
	name,
	items,
	rowProps,
	children,
}: {
	readonly name: string;
	readonly items: readonly ActionItem[];
	readonly rowProps: DragProps | undefined;
	readonly children: ReactNode;
}) {
	const { t } = useMessages(messages);
	const context = usePopup();
	const menu = usePopup();
	return (
		<ContextMenu.Root {...context}>
			<ContextMenu.Trigger render={<div className={styles.row} {...rowProps} />}>
				{children}
				<Menu.Root {...menu}>
					<Menu.Trigger
						render={
							<IconButton
								aria-label={t("actions", name)}
								className={styles.more}
								data-admin-more=""
								density="compact"
								hierarchy="tertiary"
							/>
						}
					>
						<MoreHorizIcon />
					</Menu.Trigger>
					<Menu.Portal>
						<Menu.Positioner align="end" sideOffset={4}>
							<Menu.Popup data-admin-menu="">
								{items.map((item) => (
									<Menu.Item data-admin-action={item.action} key={item.action} onClick={item.run}>
										{item.label}
									</Menu.Item>
								))}
							</Menu.Popup>
						</Menu.Positioner>
					</Menu.Portal>
				</Menu.Root>
			</ContextMenu.Trigger>
			<ContextMenu.Portal>
				<ContextMenu.Positioner>
					<ContextMenu.Popup data-admin-context-menu="">
						{items.map((item) => (
							<ContextMenu.Item data-admin-action={item.action} key={item.action} onClick={item.run}>
								{item.label}
							</ContextMenu.Item>
						))}
					</ContextMenu.Popup>
				</ContextMenu.Positioner>
			</ContextMenu.Portal>
		</ContextMenu.Root>
	);
}

/**
 * The phone's row: a long press (or its ⋯) opens the actions as a sheet, one history entry, so Back closes it first. An
 * action that opens something navigates with the sheet open (its entry replaced by the page); one that opens a dialog
 * or calls closes the sheet first.
 */
function PhoneActions({
	name,
	items,
	children,
}: {
	readonly name: string;
	readonly items: readonly ActionItem[];
	readonly children: ReactNode;
}) {
	const { t } = useMessages(messages);
	const sheet = useSheet();
	const press = useLongPress(() => sheet.open(ACTIONS));
	return (
		<>
			<div className={styles.row} data-admin-long-press="" {...press}>
				{children}
				<IconButton
					aria-label={t("actions", name)}
					className={`${styles.more} ${styles.touch}`}
					data-admin-more=""
					hierarchy="tertiary"
					onClick={() => sheet.open(ACTIONS)}
				>
					<MoreHorizIcon />
				</IconButton>
			</div>
			{sheet.isOpen(ACTIONS) ? (
				<SheetFrame title={name} onClose={sheet.close}>
					<Stack data-admin-sheet="" gap="xSmall">
						{items.map((item) => (
							<Button
								className={styles.touch}
								data-admin-action={item.action}
								hierarchy="tertiary"
								key={item.action}
								onClick={() => {
									if (item.kind === "do") sheet.close();
									item.run();
								}}
							>
								{item.label}
							</Button>
						))}
					</Stack>
				</SheetFrame>
			) : null}
		</>
	);
}

/** The actions sheet's id (ids are each hook's own). */
const ACTIONS = "actions";

/** How long a press lasts before it opens the actions, in ms. */
const LONG_PRESS_MS = 500;

/**
 * A long press on an element: `onLong` after `LONG_PRESS_MS` of a touch or pen held still; the click that ends it is
 * swallowed, and so is the browser's own long-press menu.
 */
function useLongPress(onLong: () => void) {
	const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
	const fired = useRef(false);
	const cancel = () => {
		clearTimeout(timer.current);
		timer.current = undefined;
	};
	// A press still held when the row goes fires nothing.
	useEffect(() => () => clearTimeout(timer.current), []);
	return {
		onPointerDown: (event: PointerEvent) => {
			if (event.pointerType === "mouse") return;
			fired.current = false;
			cancel();
			timer.current = setTimeout(() => {
				fired.current = true;
				onLong();
			}, LONG_PRESS_MS);
		},
		onPointerUp: cancel,
		onPointerCancel: cancel,
		onPointerLeave: cancel,
		onClickCapture: (event: { preventDefault(): void; stopPropagation(): void }) => {
			if (!fired.current) return;
			fired.current = false;
			event.preventDefault();
			event.stopPropagation();
		},
		onContextMenu: (event: { preventDefault(): void }) => event.preventDefault(),
	};
}

/** A workspace node as its actions need it: the workspace and its name, its reference, its parent's, whether present there. */
export type WorkspaceNodeRef = {
	readonly workspace: WorkspaceId;
	readonly name: string;
	readonly ws: Reference<typeof Workspace> | undefined;
	readonly parent: Reference<typeof Workspace> | undefined;
	readonly present: boolean;
};

/** A dialog a workspace node's action opened. */
type WorkspaceDialog =
	| { readonly kind: "add" }
	| { readonly kind: "rename" }
	| { readonly kind: "delete" }
	| { readonly kind: "share" }
	| { readonly kind: "invite" }
	| { readonly kind: "makeGroup" };

/**
 * A workspace node's actions (an inert one has none): Open, New, Rename, Move to, Archive, Delete, Share, Invite,
 * Make group, each by its tick (Rename by its own Rename; Move to, Archive and Delete by the parent's Move; Move to
 * checks the destination's in its dialog; Invite and Make group by its Share).
 */
export function useWorkspaceActions(node: WorkspaceNodeRef): Actions {
	const { t } = useMessages(messages);
	const admin = useAdmin();
	const [dialog, setDialog] = useState<WorkspaceDialog | undefined>(undefined);
	const makes = useWatch(node.ws?.makes);
	// Its kind and its parent's workspace, for Move to, from its own info (a phone's level row has no row kind or path to pass).
	const info = useWatch(node.ws?.info);
	const { workspace, name, ws, parent } = node;
	if (!node.present || ws === undefined) return { items: [], dialog: null };
	const people = withTicks(ws, "share");
	const rename = withTicks(ws, "rename");
	const parentMove = parent && withTicks(parent, "move");
	const opened = (next: WorkspaceDialog) => () => setDialog(next);
	const ended = (shown: WorkspaceDialog) => () => setDialog((now) => (now === shown ? undefined : now));
	const items: ActionItem[] = [
		{ action: "open", label: t("open"), kind: "open", run: () => admin.open({ kind: "workspace", workspace }) },
	];
	if (makes !== undefined && makes.length > 0)
		items.push({ action: "new", label: t("newThing"), kind: "do", run: opened({ kind: "add" }) });
	if (rename) items.push({ action: "rename", label: t("rename"), kind: "do", run: opened({ kind: "rename" }) });
	if (parentMove) {
		// The app's dialog (`admin.move`): this node leaves its level when the move commits.
		if (info?.present === true && info.parent !== null) {
			const target = { moving: "workspace", parent: info.parent, workspace, kind: info.kind } as const;
			items.push({ action: "move", label: t("moveTo"), kind: "do", run: () => admin.move(target) });
		}
		items.push({
			action: "archive",
			label: t("archive"),
			kind: "do",
			run: () => admin.run((ctx) => parentMove.archiveWorkspace({ workspace, archived: true }, ctx)),
		});
		items.push({ action: "delete", label: t("delete"), kind: "do", run: opened({ kind: "delete" }) });
	}
	// Share for everyone present (its list read only), with role menus for a Share holder.
	items.push({ action: "share", label: t("share"), kind: "do", run: opened({ kind: "share" }) });
	if (people) {
		items.push({ action: "invite", label: t("invite"), kind: "do", run: opened({ kind: "invite" }) });
		items.push({ action: "makeGroup", label: t("makeGroup"), kind: "do", run: opened({ kind: "makeGroup" }) });
	}
	return { items, dialog: dialog === undefined ? null : workspaceDialog(dialog) };

	function workspaceDialog(shown: WorkspaceDialog): ReactNode {
		const close = ended(shown);
		switch (shown.kind) {
			case "add":
				return (
					<AddThing
						workspace={workspace}
						onClose={close}
						// The made one's tab opens at once, whichever level shows (its row follows).
						onAdded={(added) => {
							close();
							admin.open(added.kind === "workspace" ? added : { kind: "thing", workspace, thing: added.thing });
						}}
					/>
				);
			case "rename":
				return rename ? (
					<NameDialog
						title={t("rename")}
						label={t("name")}
						initial={name}
						onClose={close}
						onSave={(next, ctx) => rename.setName({ name: next }, ctx)}
					/>
				) : null;
			case "delete":
				return parentMove ? (
					<ConfirmDialog
						title={t("delete")}
						text={t("confirmDeleteWorkspace", name)}
						confirm={t("delete")}
						onClose={close}
						onConfirm={(ctx) => parentMove.removeWorkspace({ workspace }, ctx)}
					/>
				) : null;
			case "share":
				return <ManageDialog workspace={workspace} part="share" onClose={close} />;
			case "invite":
				return <Invite workspace={workspace} onClose={close} />;
			case "makeGroup":
				return people ? (
					<NameDialog
						title={t("makeGroup")}
						label={t("groupName")}
						initial=""
						onClose={close}
						onSave={(next, ctx) => people.makeGroup({ name: next }, ctx)}
					/>
				) : null;
		}
	}
}

/** A thing row in a workspace, as its actions need it: the workspace, its reference, the row. */
export type ThingRowRef = {
	readonly workspace: WorkspaceId;
	readonly ws: Reference<typeof Workspace>;
	readonly row: ThingListRow;
};

/** A dialog a thing row's action opened. */
type ThingDialog = { readonly kind: "rename" } | { readonly kind: "delete" } | { readonly kind: "share" };

/**
 * A thing row's actions: Open (a row the reader isn't let in on opens its Settings: they manage it there), Rename,
 * Move to and Delete (living here; Move to and Delete not for a fixed thing; Rename and Move to on a row let in on), and
 * Share: on a row let in on (read only without Share), on one they manage only where they may change its roles (Share
 * here and where it lives).
 */
export function useThingActions({ workspace, ws, row }: ThingRowRef): Actions {
	const { t } = useMessages(messages);
	const admin = useAdmin();
	const [dialog, setDialog] = useState<ThingDialog | undefined>(undefined);
	const rename = withTicks(ws, "rename");
	const move = withTicks(ws, "move");
	const here = row.from === null;
	// A bare row from above: Share where it lives too (no hold for a row let in on or living here).
	const shareHere = withTicks(ws, "share") !== undefined;
	const lives = useHeld(Workspace, !row.letIn && shareHere && row.from !== null ? { workspace: row.from } : undefined);
	const sharesBare = shareHere && (here || withTicks(lives, "share") !== undefined);
	const target = { kind: "thing", workspace, thing: row.thing } as const;
	const opened = (next: ThingDialog) => () => setDialog(next);
	// A row the reader isn't let in on is one they manage here (Move, Hide or Share): it opens its Settings.
	const items: ActionItem[] = [
		{
			action: "open",
			label: t("open"),
			kind: "open",
			run: () => admin.open(target, row.letIn ? undefined : "settings"),
		},
	];
	if (row.letIn && here && rename)
		items.push({ action: "rename", label: t("rename"), kind: "do", run: opened({ kind: "rename" }) });
	if (row.letIn && here && !row.fixed && move) {
		const moving = { moving: "thing", from: workspace, thing: row.thing, name: row.name } as const;
		items.push({ action: "move", label: t("moveTo"), kind: "do", run: () => admin.move(moving) });
	}
	if (here && !row.fixed && move)
		items.push({ action: "delete", label: t("delete"), kind: "do", run: opened({ kind: "delete" }) });
	if (row.letIn || sharesBare)
		items.push({ action: "share", label: t("share"), kind: "do", run: opened({ kind: "share" }) });
	return { items, dialog: dialog === undefined ? null : thingDialog(dialog) };

	function thingDialog(shown: ThingDialog): ReactNode {
		const close = () => setDialog((now) => (now === shown ? undefined : now));
		switch (shown.kind) {
			case "rename":
				return rename ? (
					<NameDialog
						title={t("rename")}
						label={t("name")}
						initial={row.name}
						onClose={close}
						onSave={(next, ctx) => rename.renameThing({ thing: row.thing, name: next }, ctx)}
					/>
				) : null;
			case "delete":
				return move ? (
					<ConfirmDialog
						title={t("delete")}
						text={t("confirmDeleteThing", row.name)}
						confirm={t("delete")}
						onClose={close}
						onConfirm={async (ctx) => {
							await move.removeThing({ thing: row.thing }, ctx);
							admin.marks.say(t("deleted", row.name));
						}}
					/>
				) : null;
			case "share":
				return <ManageDialog workspace={workspace} part="share" thing={row.thing} onClose={close} />;
		}
	}
}

/** An archived row's actions, for a Move holder in its fold's workspace: Restore and Delete. */
export function useArchivedActions({
	ws,
	row,
}: {
	readonly ws: Reference<typeof Workspace>;
	readonly row: Pick<ArchivedRow, "workspace" | "name">;
}): Actions {
	const { t } = useMessages(messages);
	const admin = useAdmin();
	const [deleting, setDeleting] = useState(false);
	const move = withTicks(ws, "move");
	if (!move) return { items: [], dialog: null };
	const items: ActionItem[] = [
		{
			action: "restore",
			label: t("restore"),
			kind: "do",
			run: () => admin.run((ctx) => move.archiveWorkspace({ workspace: row.workspace, archived: false }, ctx)),
		},
		{ action: "delete", label: t("delete"), kind: "do", run: () => setDeleting(true) },
	];
	return {
		items,
		dialog: deleting ? (
			<ConfirmDialog
				title={t("delete")}
				text={t("confirmDeleteWorkspace", row.name)}
				confirm={t("delete")}
				onClose={() => setDeleting(false)}
				onConfirm={(ctx) => move.removeWorkspace({ workspace: row.workspace }, ctx)}
			/>
		) : null,
	};
}

/** A dialog's sheet: open from its mount; `onClose` once its sheet ended (closed, Back, cancelled, never opened). */
function useDialog(onClose: () => void): { readonly sheet: Sheet; readonly open: boolean } {
	const sheet = useSheet();
	const closed = useRef(onClose);
	closed.current = onClose;
	// biome-ignore lint/correctness/useExhaustiveDependencies: opened once, at the mount.
	useEffect(() => sheet.open(DIALOG, { ended: () => closed.current() }), []);
	return { sheet, open: sheet.isOpen(DIALOG) };
}

/** A dialog's one sheet id. */
const DIALOG = "dialog";

/** A name to give (Rename, Make group): a field, Save; a refusal shown as the server words it. */
function NameDialog({
	title,
	label,
	initial,
	onSave,
	onClose,
}: {
	readonly title: string;
	readonly label: string;
	readonly initial: string;
	readonly onSave: (name: string, ctx: Context) => Promise<unknown>;
	readonly onClose: () => void;
}) {
	const { t } = useMessages(messages);
	const { sheet, open } = useDialog(onClose);
	const action = useAction();
	const [draft, setDraft] = useState(initial);
	if (!open) return null;
	const name = draft.trim();
	return (
		<SheetFrame title={title} onClose={sheet.close}>
			<form
				className={styles.dialog}
				data-admin-name-dialog=""
				onSubmit={(event) => {
					event.preventDefault();
					if (name === "") return;
					action.run(async (ctx) => {
						await onSave(name, ctx);
						sheet.close();
					});
				}}
			>
				<Field.Root>
					<Field.Label>{label}</Field.Label>
					<Input
						data-admin-name=""
						maxLength={200}
						value={draft}
						onValueChange={(value: string) => setDraft(value)}
					/>
				</Field.Root>
				{action.error === undefined ? null : <Text role="alert">{action.error}</Text>}
				<Stack direction="row" gap="small">
					<Button data-admin-save="" disabled={action.pending || name === ""} type="submit">
						{t("save")}
					</Button>
					<Button hierarchy="secondary" onClick={sheet.close}>
						{t("cancel")}
					</Button>
				</Stack>
			</form>
		</SheetFrame>
	);
}

/**
 * A confirm (Delete): its text, naming no counts, and the button; the sheet closes once `onConfirm` is done; a refusal
 * shown as the server words it.
 */
function ConfirmDialog({
	title,
	text,
	confirm,
	onConfirm,
	onClose,
}: {
	readonly title: string;
	readonly text: string;
	readonly confirm: string;
	readonly onConfirm: (ctx: Context) => Promise<unknown>;
	readonly onClose: () => void;
}) {
	const { t } = useMessages(messages);
	const { sheet, open } = useDialog(onClose);
	const action = useAction();
	if (!open) return null;
	return (
		<SheetFrame title={title} onClose={sheet.close}>
			<Stack data-admin-confirm="" gap="medium">
				<Text>{text}</Text>
				{action.error === undefined ? null : <Text role="alert">{action.error}</Text>}
				<Stack direction="row" gap="small">
					<Button
						data-admin-confirm-yes=""
						disabled={action.pending}
						semantic="negative"
						onClick={() =>
							action.run(async (ctx) => {
								await onConfirm(ctx);
								sheet.close();
							})
						}
					>
						{confirm}
					</Button>
					<Button hierarchy="secondary" onClick={sheet.close}>
						{t("cancel")}
					</Button>
				</Stack>
			</Stack>
		</SheetFrame>
	);
}
