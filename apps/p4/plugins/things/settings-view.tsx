// `Settings` (target §18): the generic Settings view of a workspace or a thing, its sections stacked and each
// collapsible (all open on a wide viewport, the first on a phone's; a collapsed section renders nothing, so it holds no
// list). A workspace: General (its name with Rename and Opens with, its views and the apps (`OpensWithChoice`), on
// itself with its own Rename, read-only without it; Archive where the parent gives Move: archived, it is unreadable
// until restored from its parent's archive), What is here, Share. A thing as seen from the workspace it lives in or
// comes down to: its name; living there, Rename, Opens with, Move and, unless fixed, Delete (removing is deleting), a
// fixed one a line saying why it has none (worded by its workspace kind); from above, its Hide switch and where it
// comes from; then its kind's Settings part, then Share. A row the reader isn't let in on (they manage it here: Move,
// Hide or Share) is its Settings face: its name, where it lives, and exactly those actions: Delete, the Hide switch,
// Share; never a "no access" mark.

import {
	Button,
	Collapsible,
	Heading,
	SelectionControlAndLabel,
	Stack,
	Switch,
	Text,
} from "@earendil-works/elanor-react";
import {
	type Context,
	type KindName,
	type OpensWith,
	type ManagedRow,
	type ThingId,
	type WithTicks,
	type Workspace,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/p4/v1";
import {
	ChevronRightIcon,
	FromLabel,
	LockIcon,
	MoveDialog,
	type SettingsTarget,
	Share,
	SheetFrame,
	ThingPart,
	useAction,
	useHeld,
	useLocate,
	useMessages,
	useMessageText,
	useNames,
	useNarrowViewport,
	useRegistry,
	useViewHost,
	useWatch,
	useWorkspace,
	WhatIsHere,
} from "@earendil-works/p4/v1/web";
import { type ReactNode, useState } from "react";
import { ActionError } from "./action-error.tsx";
import { useDialog } from "./dialog.ts";
import { OpensWithChoice, viewOpensWith } from "./opens-with-choice.tsx";
import { ThingKindsView } from "./kinds-view.ts";
import { page } from "./page-messages.ts";
import styles from "./page-parts.module.css";
import { RenameField } from "./rename-field.tsx";
import { useShareTicks } from "./share-ticks.ts";
import { WorkspacePages } from "./thing-page.ts";

/** The Settings view of `target`. */
export function Settings({ target }: { readonly target: SettingsTarget }) {
	const narrow = useNarrowViewport();
	return (
		<div className={styles.part} data-narrow={narrow ? "" : undefined} data-things-settings={target.kind}>
			{target.kind === "workspace" ? (
				<WorkspaceSettings narrow={narrow} workspace={target.workspace} />
			) : (
				<ThingSettings narrow={narrow} thing={target.thing} workspace={target.workspace} />
			)}
		</div>
	);
}

/** A workspace's sections. */
function WorkspaceSettings({ workspace, narrow }: { readonly workspace: WorkspaceId; readonly narrow: boolean }) {
	const { t } = useMessages(page);
	const held = useWorkspace(workspace);
	const info = useWatch(held.kind === "ready" ? held.ref.info : undefined);
	// An inert holder has no settings (nothing here is theirs to change).
	if (info?.present !== true) return null;
	const parent = info.parent ?? undefined;
	return (
		<>
			<Section first marker="general" narrow={narrow} title={t("general")}>
				<General
					kind={info.kind}
					name={info.name}
					parent={parent}
					opensWith={info.opensWith}
					target={{ kind: "workspace", workspace }}
				/>
				{parent === undefined ? null : <ArchiveButton parent={parent} workspace={workspace} />}
			</Section>
			<Section marker="what" narrow={narrow} title={t("whatIsHere")}>
				<WhatIsHere workspace={workspace} />
			</Section>
			<Section marker="share" narrow={narrow} title={t("share")}>
				<Share workspace={workspace} />
			</Section>
		</>
	);
}

/**
 * A thing's sections, as seen from `workspace`. A row the reader is let in on: General (living here: Rename, Opens with,
 * Move, Delete; from above: where from, Hide), its kind's Settings part, Share. A row they only manage (its Settings
 * face, D898 addendum 4): its name, where it lives, the fixed line, and exactly their actions there: Delete (Move here,
 * a thing living here, not fixed), Hide or Show (Hide, a thing from above), Share (Share here and where it lives).
 */
function ThingSettings({
	workspace,
	thing,
	narrow,
}: {
	readonly workspace: WorkspaceId;
	readonly thing: ThingId;
	readonly narrow: boolean;
}) {
	const { t } = useMessages(page);
	const names = useNames();
	const located = useLocate({ workspace, thing });
	const share = useShareTicks(workspace, thing);
	if (located.kind !== "ready" || located.placement === "people" || located.placement === "workspace") return null;
	const { row } = located;
	const name = names.thing(row.kind, row.name);
	return (
		<>
			<Section first marker="general" narrow={narrow} title={t("general")}>
				{row.from === null ? (
					<>
						{row.letIn ? (
							<General
								kind={row.kind}
								name={row.name}
								parent={workspace}
								opensWith={viewOpensWith(row.view)}
								target={{ kind: "thing", workspace, thing }}
							/>
						) : (
							<Stack gap="xSmall">
								<Heading level={4}>{name}</Heading>
								<Text className={styles.hint}>{t("livesHere")}</Text>
							</Stack>
						)}
						{row.fixed ? (
							<FixedLine workspace={workspace} />
						) : (
							<Stack direction="row" gap="small" wrap="wrap">
								{row.letIn ? <MoveButton name={name} thing={thing} workspace={workspace} /> : null}
								<Remove name={name} thing={thing} workspace={workspace} />
							</Stack>
						)}
					</>
				) : (
					<Stack gap="small">
						<Heading level={4}>{name}</Heading>
						<FromLabel from={row.from} />
						<HideSwitch row={row} workspace={workspace} />
					</Stack>
				)}
				{row.letIn ? <ThingPart part="Settings" thing={thing} workspace={workspace} /> : null}
			</Section>
			{row.letIn || share !== undefined ? (
				<Section marker="share" narrow={narrow} title={t("share")}>
					<Share thing={thing} workspace={workspace} />
				</Section>
			) : null}
		</>
	);
}

/**
 * A thing from above's Hide switch, for a Hide holder here: hiding one of an `override` kind is refused (it would bring
 * back the one above: Override here instead), so such a thing has a switch only while hidden, to show it again.
 */
function HideSwitch({ workspace, row }: { readonly workspace: WorkspaceId; readonly row: ManagedRow }) {
	const { t } = useMessages(page);
	const held = useWorkspace(workspace);
	const hide = withTicks(held.kind === "ready" ? held.ref : undefined, "hide");
	const kinds = useWatch(useHeld(ThingKindsView, {})?.kinds);
	const action = useAction();
	const kind = kinds?.[row.kind];
	if (hide === undefined || kind === undefined || (kind.override && !row.hidden)) return null;
	return (
		<>
			<SelectionControlAndLabel
				control={
					<Switch.Root
						checked={!row.hidden}
						data-things-hide={row.thing}
						onCheckedChange={(shown) => action.run((ctx) => hide.hideThing({ thing: row.thing, shown }, ctx))}
					>
						<Switch.Thumb />
					</Switch.Root>
				}
			>
				{t("shownHere")}
			</SelectionControlAndLabel>
			<ActionError text={action.error} />
		</>
	);
}

/** Move (a thing living here the reader is let in on), where the reference gives Move: `MoveDialog`, then its new place. */
function MoveButton({
	workspace,
	thing,
	name,
}: {
	readonly workspace: WorkspaceId;
	readonly thing: ThingId;
	readonly name: string;
}) {
	const { t } = useMessages(page);
	const held = useWorkspace(workspace);
	const host = useViewHost();
	const [moving, setMoving] = useState(false);
	if (withTicks(held.kind === "ready" ? held.ref : undefined, "move") === undefined) return null;
	return (
		<>
			<Button data-things-move-open="" hierarchy="secondary" onClick={() => setMoving(true)}>
				{t("move")}
			</Button>
			{moving ? (
				<MoveDialog
					from={workspace}
					moving="thing"
					name={name}
					onClose={() => setMoving(false)}
					onMoved={(to) => host.openTarget({ kind: "thing", workspace: to, thing }, SETTINGS)}
					thing={thing}
				/>
			) : null}
		</>
	);
}

/**
 * Why a fixed thing has no Remove, Delete or Move (target §8, "Things a workspace is made with"): one line under its
 * name, worded by the kind of `workspace`, the workspace it belongs to (`workspacePage`'s `fixedLine`), else the things
 * layer's generic one; nothing until that kind is known, so the line never changes its words.
 */
function FixedLine({ workspace }: { readonly workspace: WorkspaceId }) {
	const { t } = useMessages(page);
	const text = useMessageText();
	const pages = useRegistry(WorkspacePages);
	const held = useWorkspace(workspace);
	const info = useWatch(held.kind === "ready" ? held.ref.info : undefined);
	if (info === undefined || pages === undefined) return null;
	const line = pages.get(info.kind)?.value.fixedLine;
	return (
		<Text className={styles.fixed} data-things-fixed-line={info.kind}>
			<LockIcon size={16} />
			{line === undefined ? t("fixedLine") : text(line)}
		</Text>
	);
}

/**
 * One collapsible section: open at first on a wide viewport, only the first on a phone's; its open state is page
 * state only. A closed section renders nothing inside, so it holds nothing.
 */
function Section({
	title,
	marker,
	first,
	narrow,
	children,
}: {
	readonly title: string;
	readonly marker: string;
	readonly first?: boolean;
	readonly narrow: boolean;
	readonly children: ReactNode;
}) {
	const [chosen, setOpen] = useState<boolean | undefined>(undefined);
	const open = chosen ?? (first === true || !narrow);
	return (
		<Collapsible.Root className={styles.section} data-things-section={marker} onOpenChange={setOpen} open={open}>
			<Collapsible.Trigger className={styles.toggle} data-things-section-toggle={marker}>
				<ChevronRightIcon />
				<Heading level={3}>{title}</Heading>
			</Collapsible.Trigger>
			<Collapsible.Panel>
				{open ? (
					<div className={styles.fields} data-things-section-fields={marker}>
						{children}
					</div>
				) : null}
			</Collapsible.Panel>
		</Collapsible.Root>
	);
}

/**
 * What General shows of `target` (a workspace, or a thing seen from a workspace): its name, its kind (a thing kind or a
 * workspace kind) and what it opens with (a thing: a view, or its default).
 */
type GeneralProps = {
	readonly name: string;
	readonly target: SettingsTarget;
	readonly kind: KindName;
	readonly opensWith: OpensWith;
};

/**
 * The name and, where the holder's reference gives them (Rename), Rename and Opens with: a workspace's on itself
 * (Rename there renames it), a thing's on the workspace it lives in.
 */
function General({ parent, ...props }: GeneralProps & { readonly parent: WorkspaceId | undefined }) {
	const holder = props.target.kind === "workspace" ? props.target.workspace : parent;
	return holder === undefined ? (
		<GeneralView {...props} parentHeld rename={undefined} />
	) : (
		<GeneralOf holder={holder} {...props} />
	);
}

/** General, with `holder` held for its Rename. */
function GeneralOf({ holder, ...props }: GeneralProps & { readonly holder: WorkspaceId }) {
	const held = useWorkspace(holder);
	return (
		<GeneralView
			{...props}
			parentHeld={held.kind !== "loading"}
			rename={held.kind === "ready" ? withTicks(held.ref, "rename") : undefined}
		/>
	);
}

/**
 * General as shown: the name with Rename, and Opens with (`OpensWithChoice`: a workspace's views and apps, a thing's
 * views), both given by the holder's Rename and shown read-only without it (the name as text, the choice disabled).
 */
function GeneralView({
	name,
	target,
	kind,
	opensWith,
	rename,
	parentHeld,
}: GeneralProps & {
	readonly rename: WithTicks<typeof Workspace, ["rename"]> | undefined;
	/** Whether the parent's reference is in (or there is none): Rename's absence means no Rename only then. */
	readonly parentHeld: boolean;
}) {
	const names = useNames();
	// Rename and Opens with: a workspace's own (`setName`, `setOpensWith`), a thing's on the workspace it lives in.
	type Renamer = NonNullable<typeof rename>;
	const renamed = (by: Renamer, next: string, ctx: Context) =>
		target.kind === "workspace"
			? by.setName({ name: next }, ctx)
			: by.renameThing({ thing: target.thing, name: next }, ctx);
	const opened = (by: Renamer, next: OpensWith, ctx: Context) =>
		target.kind === "workspace"
			? by.setOpensWith({ opensWith: next }, ctx)
			: by.setView({ thing: target.thing, view: next?.kind === "view" ? next.view : null }, ctx);
	const action = useAction();
	return (
		<Stack data-things-general={parentHeld ? "held" : "loading"} gap="small">
			{rename === undefined ? (
				<Heading data-things-name="" level={4}>
					{names.thing(kind, name)}
				</Heading>
			) : (
				<RenameField name={name} onRename={(next, ctx) => renamed(rename, next, ctx)} />
			)}
			<OpensWithChoice
				onChoose={rename === undefined ? undefined : (next) => action.run((ctx) => opened(rename, next, ctx))}
				opensWith={opensWith}
				target={target}
			/>
			<ActionError text={action.error} />
		</Stack>
	);
}

/**
 * Archive a workspace right below `parent`, where `parent`'s reference gives Move: it leaves this page's reach (the
 * page shows it not available), restored from the parent's archive.
 */
function ArchiveButton({ workspace, parent }: { readonly workspace: WorkspaceId; readonly parent: WorkspaceId }) {
	const { t } = useMessages(page);
	const held = useWorkspace(parent);
	const move = held.kind === "ready" ? withTicks(held.ref, "move") : undefined;
	const action = useAction();
	if (move === undefined) return null;
	return (
		<Stack gap="xSmall">
			<Button
				data-things-archive="archive"
				hierarchy="secondary"
				onClick={() => action.run((ctx) => move.archiveWorkspace({ workspace, archived: true }, ctx))}
			>
				{t("archive")}
			</Button>
			<ActionError text={action.error} />
		</Stack>
	);
}

/**
 * Delete (a thing living here: removing is deleting, target §8), behind a confirm, where the reference gives Move.
 * Done, it opens the workspace's Settings (pushed, so Back returns to the removed thing's address): the navigation
 * leaves the confirm's sheet first.
 */
function Remove({
	workspace,
	thing,
	name,
}: {
	readonly workspace: WorkspaceId;
	readonly thing: ThingId;
	readonly name: string;
}) {
	const { t } = useMessages(page);
	const held = useWorkspace(workspace);
	const move = held.kind === "ready" ? withTicks(held.ref, "move") : undefined;
	const [asking, setAsking] = useState(false);
	if (move === undefined) return null;
	return (
		<>
			<Button data-things-delete="" hierarchy="secondary" onClick={() => setAsking(true)} semantic="negative">
				{t("delete")}
			</Button>
			{asking ? (
				<Confirm
					name={name}
					onClose={() => setAsking(false)}
					onConfirm={(ctx) => move.removeThing({ thing }, ctx)}
					workspace={workspace}
				/>
			) : null}
		</>
	);
}

/** The Delete confirm, in a sheet. */
function Confirm({
	workspace,
	name,
	onConfirm,
	onClose,
}: {
	readonly workspace: WorkspaceId;
	readonly name: string;
	readonly onConfirm: (ctx: Context) => Promise<unknown>;
	readonly onClose: () => void;
}) {
	const { t } = useMessages(page);
	const host = useViewHost();
	const { sheet, open } = useDialog(onClose);
	const action = useAction();
	if (!open) return null;
	return (
		<SheetFrame onClose={sheet.close} title={t("delete")}>
			<Stack data-things-confirm="delete" gap="medium">
				<Text>{t("confirmDelete", name)}</Text>
				<ActionError text={action.error} />
				<Stack direction="row" gap="small">
					<Button
						data-things-confirm-yes=""
						disabled={action.pending}
						onClick={() =>
							action.run(async (ctx) => {
								await onConfirm(ctx);
								host.openTarget({ kind: "workspace", workspace }, SETTINGS);
							})
						}
						semantic="negative"
					>
						{t("delete")}
					</Button>
					<Button hierarchy="secondary" onClick={sheet.close}>
						{t("cancel")}
					</Button>
				</Stack>
			</Stack>
		</SheetFrame>
	);
}

/** The Settings face, as a view host takes it. */
const SETTINGS = { kind: "settings" } as const;
