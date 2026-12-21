// Actions for a thing row in Settings: an anchored menu on desktop or a row sheet on phones.

import type {
	ConfigLayer,
	Context,
	KeptFrom,
	KindName,
	ManagedRow,
	MessageData,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import {
	ActionRow,
	AddThing,
	ChevronRightIcon,
	DeleteIcon,
	EditIcon,
	Menu,
	MoveDialog,
	MoveUpIcon,
	RowList,
	RowSheet,
	useAction,
	useKindIcon,
	useMessages,
	useMessageText,
	useNames,
	usePopup,
	useRegistry,
	useWorkspace,
	VisibilityOffIcon,
} from "@earendil-works/pi-roam/v1/web";
import { ThingPages, useOpenThing, WorkspacePages } from "@earendil-works/pi-roam/v1/web/kit";
import { type ComponentType, Fragment, type ReactElement, useMemo, useState } from "react";
import { ErrorLine } from "./error-line.tsx";
import type { LockedSeeds } from "./file-policy-lines.tsx";
import { useKindsData } from "./kinds-data.ts";
import { page } from "./page-messages.ts";
import { type SheetActions, useSheetActions } from "./row-actions.ts";
import { ConfirmSheet } from "./row-sheet.tsx";
import styles from "./rows.module.css";
import { INFO } from "./workspace-info.ts";

type RowScope = {
	readonly workspace: WorkspaceId;
	readonly row: ManagedRow;
	readonly locked: LockedSeeds;
	readonly destination: "settings" | "view";
	readonly from: string;
};

type RowDialog = "rename" | "move" | "delete" | "override";
type RowAction = RowDialog | "hide" | "view";
type RowItem = {
	readonly id: RowAction;
	readonly Icon: ComponentType;
	readonly label: string;
	readonly shown: boolean;
	readonly danger?: boolean;
	readonly disabled?: boolean;
};

type RowNote =
	| { readonly kind: "blocked"; readonly reason: RowBlock["reason"]; readonly text: string }
	| { readonly kind: "fixed"; readonly workspaceKind: KindName; readonly text: string }
	| { readonly kind: "kept"; readonly layer: ConfigLayer; readonly text: string }
	| { readonly kind: "delete" | "hide"; readonly text: string };

/** The phone row sheet and the thing's Manage section use the same explanatory copy. */
export function useThingRowNote(
	{ workspace, row, from }: Pick<RowScope, "workspace" | "row" | "from">,
	shows: SheetActions,
): RowNote | undefined {
	const { t } = useMessages(page);
	const text = useMessageText();
	const fixed = useFixedLine(workspace);
	const pageOfKind = useRegistry(ThingPages)?.get(row.kind)?.value;
	const overrides = useKindsData(KINDS)?.kinds[row.kind]?.override === true;
	if (row.blocked !== null)
		return { kind: "blocked", reason: row.blocked.reason, text: text(blockedLine(row.blocked)) };
	if (row.from === null) {
		if (row.fixed)
			return fixed === undefined ? undefined : { kind: "fixed", workspaceKind: fixed.kind, text: fixed.line };
		if (row.kept !== null) return { kind: "kept", layer: row.kept.layer, text: text(keptLine(row.kept)) };
		return shows.remove ? { kind: "delete", text: t("deleteNote") } : undefined;
	}
	if (!shows.hide) return undefined;
	const hiddenLine = pageOfKind?.hiddenLine === undefined ? t("hiddenOverride") : text(pageOfKind.hiddenLine);
	return { kind: "hide", text: overrides ? hiddenLine : t("hideNote", from) };
}

/** The same actions and permission checks serve the desktop menu and the phone drawer. */
function useThingRowActions({ workspace, row, locked, destination, from }: RowScope) {
	const { t } = useMessages(page);
	const names = useNames();
	const icon = useKindIcon();
	const openThing = useOpenThing();
	const held = useWorkspace(workspace, NO_READ);
	const ready = held.kind === "ready" ? held.held : undefined;
	const rename = ready?.can.rename;
	const move = ready?.can.move;
	const hide = ready?.can.hide;
	const asked = useMemo(() => [row], [row]);
	const shows = useSheetActions(workspace, asked, destination, locked)(row);
	const action = useAction(ready);
	const name = names.thing(row.kind, row.name);
	const kind = names.kind(row.kind);
	const here = row.from === null;
	const line = here
		? name === kind
			? t("livesIn", from)
			: t("kindLivesIn", kind, from)
		: name === kind
			? t("fromPlace", from)
			: t("kindFrom", kind, from);
	const items: readonly RowItem[] = [
		{ id: "view", Icon: ChevronRightIcon, label: t("open"), shown: shows.open },
		{ id: "rename", Icon: EditIcon, label: t("rename"), shown: shows.rename },
		{ id: "move", Icon: MoveUpIcon, label: t("moveOpen"), shown: shows.move },
		{ id: "override", Icon: EditIcon, label: t("overrideHere"), shown: shows.override },
		{ id: "delete", Icon: DeleteIcon, label: t("delete"), shown: shows.remove, danger: true },
		{
			id: "hide",
			Icon: VisibilityOffIcon,
			label: t("hideHere"),
			shown: shows.hide && hide !== undefined,
			danger: true,
			disabled: action.pending,
		},
	];
	const choose = (id: RowAction, close: () => void, showDialog: (dialog: RowDialog) => void) => {
		switch (id) {
			case "view":
				openThing(workspace, row.thing, row);
				break;
			case "hide":
				if (hide !== undefined)
					void action.run(async (ctx) => {
						await hide.hideThing({ thing: row.thing, shown: false }, ctx);
						close();
					});
				break;
			default:
				showDialog(id);
		}
	};
	return {
		choose,
		error: action.error,
		Icon: icon(row.kind),
		items: items.filter((item) => item.shown),
		line,
		name,
		shows,
		onRename:
			shows.rename && rename !== undefined
				? (next: string, ctx: Context) => rename.renameThing({ thing: row.thing, name: next }, ctx)
				: undefined,
		remove:
			shows.remove && move !== undefined ? (ctx: Context) => move.removeThing({ thing: row.thing }, ctx) : undefined,
	};
}

/** The desktop row's ⋯ opens a menu anchored like the sidebar's. */
export function ThingRowMenu({ trigger, ...scope }: RowScope & { readonly trigger: ReactElement }) {
	const popup = usePopup();
	const [dialog, setDialog] = useState<RowDialog>();
	return (
		<>
			<Menu.Root popup={popup}>
				<Menu.Trigger render={trigger} />
				<Menu.Portal>
					<Menu.Positioner align="end" sideOffset={4}>
						<Menu.Popup
							data-things-row-menu={scope.row.thing}
							finalFocus={dialog === undefined ? undefined : false}
						>
							<ThingRowMenuItems close={() => popup.onOpenChange(false)} onDialog={setDialog} scope={scope} />
						</Menu.Popup>
					</Menu.Positioner>
				</Menu.Portal>
			</Menu.Root>
			{dialog === undefined ? null : <ThingRowSheet {...scope} only={dialog} onClose={() => setDialog(undefined)} />}
		</>
	);
}

/** The portal mounts these actions only while its menu is shown. */
function ThingRowMenuItems({
	close,
	onDialog,
	scope,
}: {
	readonly close: () => void;
	readonly onDialog: (dialog: RowDialog) => void;
	readonly scope: RowScope;
}) {
	const { choose, error, items } = useThingRowActions(scope);
	const firstDanger = items.find((item) => item.danger);
	return (
		<Menu.Group>
			{items.map(({ id, Icon, label, disabled, danger }) => (
				<Fragment key={id}>
					{id === firstDanger?.id && id !== items[0]?.id ? <Menu.Separator /> : null}
					<Menu.Item
						className={danger ? styles.dangerMenuItem : undefined}
						closeOnClick={id !== "hide"}
						disabled={disabled}
						icon={<Icon />}
						onClick={() => choose(id, close, onDialog)}
						{...{ [`data-things-row-${id}`]: scope.row.thing }}
					>
						{label}
					</Menu.Item>
				</Fragment>
			))}
			<ErrorLine text={error} />
		</Menu.Group>
	);
}

/** A phone drawer for the row, or the focused action picked from the desktop menu. */
export function ThingRowSheet({
	onClose,
	only,
	...scope
}: RowScope & { readonly onClose: () => void; readonly only?: RowDialog }) {
	const { choose, error, Icon, items, line, name, shows, onRename, remove } = useThingRowActions(scope);
	const note = useThingRowNote(scope, shows);
	const [open, setOpen] = useState<Exclude<RowDialog, "rename">>();
	if (only !== undefined && only !== "rename") {
		return (
			<ThingRowDialog
				dialog={only}
				name={name}
				onClose={onClose}
				onDone={onClose}
				remove={remove}
				scope={scope}
				shows={shows}
			/>
		);
	}
	return (
		<RowSheet
			data={{ "data-things-thing-sheet": scope.row.thing }}
			Icon={Icon}
			line={line}
			note={only === undefined ? note?.text : undefined}
			onClose={onClose}
			onRename={onRename}
			rename={only === "rename" ? "only" : undefined}
			title={name}
		>
			{({ close, rename }) =>
				only === "rename" ? null : (
					<>
						<RowList>
							{items.map(({ id, Icon, label, danger, disabled }) => (
								<ActionRow
									danger={danger}
									data={{ [`data-things-row-${id}`]: scope.row.thing }}
									disabled={disabled}
									Icon={Icon}
									key={id}
									label={label}
									onChoose={() =>
										choose(id, close, (dialog) => (dialog === "rename" ? rename() : setOpen(dialog)))
									}
									plain={!danger}
								/>
							))}
						</RowList>
						<ErrorLine text={error} />
						{open === undefined ? null : (
							<ThingRowDialog
								dialog={open}
								name={name}
								onClose={() => setOpen(undefined)}
								onDone={() => {
									setOpen(undefined);
									close();
								}}
								remove={remove}
								scope={scope}
								shows={shows}
							/>
						)}
					</>
				)
			}
		</RowSheet>
	);
}

/**
 * Longer actions use their existing focused dialogs from either surface; one whose offer goes while it is open (a
 * demotion, a switch from elsewhere) closes with it.
 */
function ThingRowDialog({
	dialog,
	name,
	onClose,
	onDone,
	remove,
	shows,
	scope: { row, workspace },
}: {
	readonly dialog: Exclude<RowDialog, "rename">;
	readonly name: string;
	readonly onClose: () => void;
	readonly onDone: () => void;
	readonly remove: ((ctx: Context) => Promise<unknown>) | undefined;
	readonly shows: SheetActions;
	readonly scope: RowScope;
}) {
	const { t } = useMessages(page);
	// Drawn while its offer stands: one gone (a demotion) unmounts it, and its sheet's end runs `onClose`, so it stays
	// closed when the offer comes back.
	if (!(dialog === "delete" ? shows.remove : shows[dialog])) return null;
	switch (dialog) {
		case "move":
			return (
				<MoveDialog
					from={workspace}
					kind={row.kind}
					moving="thing"
					name={name}
					onClose={onClose}
					thing={row.thing}
				/>
			);
		case "delete":
			return remove === undefined ? null : (
				<ConfirmSheet
					act={t("delete")}
					data={{ "data-things-confirm-delete": row.thing }}
					onClose={onClose}
					onConfirm={async (ctx) => {
						await remove(ctx);
						onDone();
					}}
					text={t("deleteNote")}
					title={t("deleteTitle", name)}
				/>
			);
		case "override":
			return (
				<AddThing
					onAdded={onDone}
					onClose={onClose}
					start={{ kind: row.kind, overrides: row.thing }}
					workspace={workspace}
				/>
			);
	}
}

/**
 * Why a fixed thing of `workspace` has no Move or Delete (target §8, "Things a workspace is made with"): worded by the
 * kind of `workspace`, the workspace it belongs to (`workspacePage`'s `fixedLine`), else the things layer's generic
 * one, with that kind; `undefined` until the kind is known, so the line never changes its words. The row sheet's note
 * and the thing's Settings face both say it so.
 */
export function useFixedLine(workspace: WorkspaceId): { readonly kind: KindName; readonly line: string } | undefined {
	const { t } = useMessages(page);
	const text = useMessageText();
	const pages = useRegistry(WorkspacePages);
	const held = useWorkspace(workspace, INFO);
	const info = held.kind === "ready" ? held.held.data.info : undefined;
	if (info === undefined || pages === undefined) return undefined;
	const line = pages.get(info.kind)?.value.fixedLine;
	return { kind: info.kind, line: line === undefined ? t("fixedLine") : text(line) };
}

/**
 * Why a kept thing has no Move or Delete (target §8, "Kept things"): where it is set, by the layer of its file's entry,
 * and to edit the file. The row sheet's note and the thing's Settings face both say it so.
 */
export function keptLine(kept: KeptFrom): MessageData {
	return page.message(KEPT_LINE[kept.layer], kept.file);
}

/** Why device policy holds a row's thing back (a list row's `blocked`). */
export type RowBlock = NonNullable<ManagedRow["blocked"]>;

/**
 * Why device policy holds a thing back (target §4, "Device policy"), as a manager's row and its Settings face say it:
 * not allowed by a layer, being checked or applied, a lock that can't be applied or that keeps another thing, or its
 * plugin missing.
 */
export function blockedLine(block: RowBlock): MessageData {
	const by = block.by ?? "";
	switch (block.reason) {
		case "noMake":
		case "notListed":
		case "notAllowed":
		case "invalid":
			return page.message("blockedByPolicy", by);
		case "checking":
			return page.message("blockedChecking");
		case "applying":
			return page.message("blockedApplying");
		case "unapplied":
			return page.message("blockedUnapplied", by);
		case "locked":
			return page.message("blockedNotAppliedHere", by);
		case "unregistered":
		case "gone":
			return page.message("notAvailable");
	}
}

/** A kept thing's line, by its layer. */
const KEPT_LINE = {
	admin: "keptAdmin",
	organization: "keptOrganization",
	pi: "keptPi",
} as const satisfies Readonly<Record<ConfigLayer, string>>;

/** A hold reading no member. */
const NO_READ = [] as const;

/** What the sheet reads of the kinds' data: whether a row's kind overrides. */
const KINDS = ["kinds"] as const;
