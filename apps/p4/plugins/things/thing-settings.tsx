// A thing's Settings face (target §18 `Settings`, a thing's branch): one list of rows (`rows.tsx`), desktop and phone
// alike, every control applying on change (no Save anywhere).
// - The head: its kind's icon, its name as the title (tapped, a text field in place where the workspace gives Rename:
//   Enter or leaving it saves, Escape cancels), "<kind> · in <place>" or "<kind> · from <place>", and the kind's status
//   line where it gives one (`thingPage`'s `Status`).
// - From above: one line over the part, "From Pi · read only here" with Override here for a kind of one per place (an
//   `override` kind), "From Pi · Hide here" with its switch for the rest (a Hide holder; a hidden one turns it back).
// - The kind's Settings part (`ThingPart`), read only for a thing from above.
// - Share (`ShareRows`): its parties, then Add people and Invite link for a Share holder, then its open invite links.
// - Manage, for a thing living here: Opens with (a kind with views), Move…, Delete in the danger colour; a fixed thing
//   the one 🔒 line saying why it has none.
// A row the reader isn't let in on (they manage it here: Move, Hide or Share) shows the head, Share and Manage only.
// Titled by its host (`titled: "host"`: the coding app's header names it with `ThingTitle`, the same title renamed in
// place), the face has no head: the kind's status line alone comes first.
// The face shows at once, whole: hidden while its parts load (the kind's part and status line, each drawn by its own
// plugin once its hold answers, and Share's list), at most `DRAW_WAIT_MS`, so it never arrives in stages.

import { Button, Heading, Input, Stack, Switch, Text } from "@earendil-works/elanor-react";
import {
	type Context,
	type ManagedRow,
	type PathRow,
	type ThingId,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/p4/v1";
import {
	ActionRow,
	AddThing,
	LockIcon,
	MoveDialog,
	RowHeading,
	RowList,
	RowNote,
	SheetFrame,
	ThingPart,
	useAction,
	useHeld,
	useKindIcon,
	useLocate,
	useMessages,
	useMessageText,
	useNames,
	usePeople,
	useRegistry,
	useViewHost,
	useWatch,
	useWorkspace,
} from "@earendil-works/p4/v1/web";
import { type KeyboardEvent, type RefObject, useLayoutEffect, useRef, useState } from "react";
import { ActionError } from "./action-error.tsx";
import { useDialog } from "./dialog.ts";
import { ThingKindsView } from "./kinds-view.ts";
import { OpensWithRow, viewOpensWith } from "./opens-with-choice.tsx";
import { page } from "./page-messages.ts";
import { ShareRows } from "./share-rows.tsx";
import { useShareTicks } from "./share-ticks.ts";
import { ThingPages, WorkspacePages } from "./thing-page.ts";
import styles from "./thing-settings.module.css";

/** Thing `thing` as seen from `workspace` (see the file's head). */
export function ThingSettings({
	workspace,
	thing,
	titled,
}: {
	readonly workspace: WorkspaceId;
	readonly thing: ThingId;
	readonly titled?: "host";
}) {
	// Another thing is another face: it shows whole again.
	return <Face key={thing} thing={thing} titled={titled} workspace={workspace} />;
}

/**
 * Thing `thing`'s name as seen from `workspace`, for a host's header that titles its Settings face: plain text in the
 * header's type, pressed (where the workspace gives Rename) a text field in place, as the face's own title.
 */
export function ThingTitle({ workspace, thing }: { readonly workspace: WorkspaceId; readonly thing: ThingId }) {
	const located = useLocate({ workspace, thing });
	if (located.kind !== "ready" || located.placement === "people" || located.placement === "workspace") return null;
	return <Name inline row={located.row} workspace={workspace} />;
}

/** The face (see the file's head). */
function Face({
	workspace,
	thing,
	titled,
}: {
	readonly workspace: WorkspaceId;
	readonly thing: ThingId;
	readonly titled: "host" | undefined;
}) {
	const located = useLocate({ workspace, thing });
	const share = useShareTicks(workspace, thing);
	const people = usePeople(workspace, { thing });
	const pages = useRegistry(ThingPages);
	const root = useRef<HTMLDivElement>(null);
	const drawn = useDrawn(root, pages === undefined || people.kind === "loading");
	if (located.kind !== "ready" || located.placement === "people" || located.placement === "workspace") return null;
	const { row, path } = located;
	const here = row.from === null;
	const page = pages?.get(row.kind)?.value;
	return (
		<div
			className={styles.face}
			data-drawing={drawn ? undefined : ""}
			data-things-thing-settings={here ? "here" : "above"}
			ref={root}
		>
			{titled === "host" ? (
				row.letIn ? (
					<Status awaits={page?.Status !== undefined} row={row} workspace={workspace} />
				) : null
			) : (
				<Head awaits={page?.Status !== undefined} path={path} row={row} workspace={workspace} />
			)}
			{here ? null : <FromLine path={path} row={row} workspace={workspace} />}
			{row.letIn ? (
				<div className={styles.part} data-things-awaits={page?.Settings === undefined ? undefined : ""}>
					<ThingPart part="Settings" readOnly={!here} thing={thing} workspace={workspace} />
				</div>
			) : null}
			{row.letIn || share !== undefined ? <ShareRows thing={thing} workspace={workspace} /> : null}
			{here ? <Manage row={row} workspace={workspace} /> : null}
		</div>
	);
}

/** How long a face waits for its parts before it shows without them (a part that draws nothing for this reader). */
const DRAW_WAIT_MS = 400;

/**
 * Whether the face under `root` has drawn: nothing is `waiting` (the face's own reads) and every part it awaits
 * (`data-things-awaits`) has drawn something, or `DRAW_WAIT_MS` passed; once drawn it stays so.
 */
function useDrawn(root: RefObject<HTMLDivElement | null>, waiting: boolean): boolean {
	const [drawn, setDrawn] = useState(false);
	useLayoutEffect(() => {
		const element = root.current;
		if (drawn || element === null) return;
		const check = () => {
			const parts = element.querySelectorAll("[data-things-awaits]");
			if (!waiting && [...parts].every((part) => part.firstElementChild !== null)) setDrawn(true);
		};
		check();
		const observer = new MutationObserver(check);
		observer.observe(element, { childList: true, subtree: true });
		const timer = setTimeout(() => setDrawn(true), DRAW_WAIT_MS);
		return () => {
			observer.disconnect();
			clearTimeout(timer);
		};
	}, [root, drawn, waiting]);
	return drawn;
}

/** The name of the workspace `at` on `path` (the thing's place or the one it comes from), once known. */
function placeName(path: readonly PathRow[], at: WorkspaceId): string {
	return path.find((step) => step.workspace === at)?.name ?? "";
}

/**
 * The head: the kind's icon, the name (renamed in place), what it is and where, the kind's status line (`awaits`: the
 * kind has one, the face waits for it).
 */
function Head({
	workspace,
	row,
	path,
	awaits,
}: {
	readonly workspace: WorkspaceId;
	readonly row: ManagedRow;
	readonly path: readonly PathRow[];
	readonly awaits: boolean;
}) {
	const { t } = useMessages(page);
	const names = useNames();
	const Icon = useKindIcon()(row.kind);
	const kind = names.kind(row.kind);
	const place = placeName(path, row.from ?? workspace);
	// A name that is its kind's title says the kind already: the line says only where.
	const named = names.thing(row.kind, row.name) !== kind;
	const line =
		row.from === null
			? named
				? t("kindIn", kind, place)
				: t("inPlace", place)
			: named
				? t("kindFrom", kind, place)
				: t("fromPlace", place);
	return (
		<div className={styles.head} data-things-head="">
			<span className={styles.kindIcon}>
				<Icon />
			</span>
			<div className={styles.headText}>
				<Name row={row} workspace={workspace} />
				<Text className={styles.line}>{line}</Text>
				{row.letIn ? <Status awaits={awaits} row={row} workspace={workspace} /> : null}
			</div>
		</div>
	);
}

/** The kind's status line (`awaits`: the kind has one, the face waits for it). */
function Status({
	workspace,
	row,
	awaits,
}: {
	readonly workspace: WorkspaceId;
	readonly row: ManagedRow;
	readonly awaits: boolean;
}) {
	return (
		<div className={styles.status} data-things-awaits={awaits ? "" : undefined}>
			<ThingPart part="Status" readOnly={row.from !== null} thing={row.thing} workspace={workspace} />
		</div>
	);
}

/**
 * The name as the title; with the workspace's Rename (a thing living here, let in), pressing it makes it a text field
 * in place: Enter or leaving it saves a changed name, Escape cancels; a refusal shows under it, the text kept.
 */
function Name({
	workspace,
	row,
	inline = false,
}: {
	readonly workspace: WorkspaceId;
	readonly row: ManagedRow;
	/** In a host's header: the header's own type, not a heading of the face's. */
	readonly inline?: boolean;
}) {
	const names = useNames();
	const held = useWorkspace(workspace);
	const rename =
		row.from === null && row.letIn ? withTicks(held.kind === "ready" ? held.ref : undefined, "rename") : undefined;
	const action = useAction();
	// The text being edited; `undefined` while the title shows.
	const [editing, setEditing] = useState<string | undefined>(undefined);
	const name = names.thing(row.kind, row.name);
	const title = inline ? (
		<span className={styles.inlineTitle} data-things-name="">
			{name}
		</span>
	) : (
		<Heading className={styles.title} data-things-name="" level={2}>
			{name}
		</Heading>
	);
	if (rename === undefined) return title;
	if (editing === undefined)
		return (
			<button
				className={inline ? styles.inlineButton : styles.titleButton}
				data-things-rename-open=""
				onClick={() => setEditing(row.name)}
				type="button"
			>
				{title}
			</button>
		);
	const save = () => {
		const next = editing.trim();
		if (next === "" || next === row.name) {
			setEditing(undefined);
			return;
		}
		action.run(async (ctx) => {
			await rename.renameThing({ thing: row.thing, name: next }, ctx);
			setEditing(undefined);
		});
	};
	return (
		<Stack gap="xxSmall">
			<Input
				aria-label={name}
				autoFocus
				className={inline ? styles.inlineInput : styles.titleInput}
				data-things-rename=""
				disabled={action.pending}
				onBlur={save}
				onChange={(event) => setEditing(event.currentTarget.value)}
				onKeyDown={(event: KeyboardEvent) => {
					if (event.key === "Enter") save();
					if (event.key === "Escape") setEditing(undefined);
				}}
				value={editing}
			/>
			<ActionError text={action.error} />
		</Stack>
	);
}

/**
 * The line over a thing from above's part: an override kind's "From Pi · read only here" with Override here (where
 * the workspace makes the kind: the add sheet on its make form, starting from this one); another kind's "From Pi ·
 * Hide here" with its switch, for a Hide holder (a hidden override thing gets the switch, to show it again).
 */
function FromLine({
	workspace,
	row,
	path,
}: {
	readonly workspace: WorkspaceId;
	readonly row: ManagedRow;
	readonly path: readonly PathRow[];
}) {
	const { t } = useMessages(page);
	const held = useWorkspace(workspace);
	const hide = withTicks(held.kind === "ready" ? held.ref : undefined, "hide");
	const kinds = useWatch(useHeld(ThingKindsView, {})?.kinds);
	const host = useViewHost();
	const action = useAction();
	const [overriding, setOverriding] = useState(false);
	const kind = kinds?.[row.kind];
	if (kind === undefined || row.from === null) return null;
	const place = placeName(path, row.from);
	if (kind.override && !row.hidden)
		return (
			<>
				<RowNote
					data={{ "data-things-from-line": "override" }}
					end={
						<Button
							data-things-override=""
							density="compact"
							hierarchy="tertiary"
							onClick={() => setOverriding(true)}
						>
							{t("overrideHere")}
						</Button>
					}
				>
					{t("readOnlyFrom", place)}
				</RowNote>
				{overriding ? (
					<AddThing
						onAdded={(added) => {
							setOverriding(false);
							if (added.kind === "thing")
								host.openTarget({ kind: "thing", workspace, thing: added.thing }, SETTINGS);
						}}
						onClose={() => setOverriding(false)}
						start={{ kind: row.kind, overrides: row.thing }}
						workspace={workspace}
					/>
				) : null}
			</>
		);
	if (hide === undefined) return <RowNote>{t("readOnlyFrom", place)}</RowNote>;
	return (
		<>
			<RowNote
				data={{ "data-things-from-line": "hide" }}
				end={
					<Switch.Root
						aria-label={t("hideFrom", place)}
						checked={row.hidden}
						data-things-hide={row.thing}
						disabled={action.pending}
						onCheckedChange={(hidden) =>
							action.run((ctx) => hide.hideThing({ thing: row.thing, shown: !hidden }, ctx))
						}
					>
						<Switch.Thumb />
					</Switch.Root>
				}
			>
				{t("hideFrom", place)}
			</RowNote>
			<ActionError text={action.error} />
		</>
	);
}

/**
 * Manage, for a thing living here: Opens with (a kind with views, given by Rename), Move… (let in, Move), Delete
 * (Move: removing is deleting, behind a confirm); a fixed thing the one line saying why it has none.
 */
function Manage({ workspace, row }: { readonly workspace: WorkspaceId; readonly row: ManagedRow }) {
	const { t } = useMessages(page);
	const names = useNames();
	const held = useWorkspace(workspace);
	const ref = held.kind === "ready" ? held.ref : undefined;
	const move = withTicks(ref, "move");
	const rename = withTicks(ref, "rename");
	const action = useAction();
	const [open, setOpen] = useState<"move" | "delete" | undefined>(undefined);
	const name = names.thing(row.kind, row.name);
	if (row.fixed)
		return (
			<>
				<RowHeading>{t("manage")}</RowHeading>
				<FixedLine workspace={workspace} />
			</>
		);
	const target = { kind: "thing", workspace, thing: row.thing } as const;
	const opensWith = row.letIn ? (
		<OpensWithRow
			onChoose={
				rename === undefined
					? undefined
					: (next) =>
							action.run((ctx) =>
								rename.setView({ thing: row.thing, view: next?.kind === "view" ? next.view : null }, ctx),
							)
			}
			opensWith={viewOpensWith(row.view)}
			target={target}
		/>
	) : null;
	if (move === undefined && opensWith === null) return null;
	return (
		<>
			<RowHeading>{t("manage")}</RowHeading>
			<RowList data={{ "data-things-manage": "" }}>
				{opensWith}
				{move === undefined || !row.letIn ? null : (
					<ActionRow
						data={{ "data-things-move-open": "" }}
						label={t("moveOpen")}
						onChoose={() => setOpen("move")}
						plain
					/>
				)}
				{move === undefined ? null : (
					<ActionRow
						danger
						data={{ "data-things-delete": "" }}
						label={t("delete")}
						onChoose={() => setOpen("delete")}
					/>
				)}
			</RowList>
			<ActionError text={action.error} />
			{open === "move" ? (
				<MoveDialog
					from={workspace}
					moving="thing"
					name={name}
					onClose={() => setOpen(undefined)}
					thing={row.thing}
				/>
			) : null}
			{open === "delete" && move !== undefined ? (
				<Confirm
					name={name}
					onClose={() => setOpen(undefined)}
					onConfirm={(ctx) => move.removeThing({ thing: row.thing }, ctx)}
					workspace={workspace}
				/>
			) : null}
		</>
	);
}

/**
 * Why a fixed thing has no Move or Delete (target §8, "Things a workspace is made with"): one line, worded by the
 * kind of `workspace`, the workspace it belongs to (`workspacePage`'s `fixedLine`), else the things layer's generic
 * one; nothing until that kind is known, so the line never changes its words.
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
		<RowNote data={{ "data-things-fixed-line": info.kind }} Icon={LockIcon}>
			{line === undefined ? t("fixedLine") : text(line)}
		</RowNote>
	);
}

/** The Delete confirm, in a sheet; done, the workspace's Settings opens (pushed: Back returns here). */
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
