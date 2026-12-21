// A thing's Settings face (target §18 `Settings`, a thing's branch): one list of rows, each control applying on change.
// A thing the reader isn't let in on shows the head, the 🔒 line of a fixed one, and Share and Manage where they apply:
// nothing of its kind, never a "no access" mark. Titled by its host, the face has no head; with its own head the face
// is the scope its head and its Rename row meet in (`title-scope.ts`).
//
// The face shows at once, whole: hidden while its parts load (each drawn by its own plugin once its hold answers), at
// most `DRAW_WAIT_MS`, so it never arrives in stages.

import { Button } from "@earendil-works/elanor-react";
import {
	type Context,
	type KeptFrom,
	type ManagedRow,
	mayMake,
	type PathRow,
	type ThingId,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import {
	ActionRow,
	AddThing,
	ConfirmSheet,
	LockIcon,
	locatedThing,
	MoveDialog,
	type Names,
	RowHeading,
	RowList,
	RowNote,
	type SettingsManage,
	SwitchRow,
	ThingPart,
	useAction,
	useKindIcon,
	useLinks,
	useLocate,
	useMessages,
	useMessageText,
	useNames,
	useRegistry,
	useWatch,
	useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import { type ThingFaceShown, ThingPages, useThingFaces } from "@earendil-works/pi-roam/v1/web/kit";
import { type ComponentProps, type RefObject, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { ThingSettingsPane } from "./contract.web.ts";
import { ErrorLine } from "./error-line.tsx";
import { FilePolicyLines, type LockedSeeds, useLockedSeeds } from "./file-policy-lines.tsx";
import { useKindsData } from "./kinds-data.ts";
import { OpensWithRow, useOpensWithChoices, viewOpensWith } from "./opens-with-choice.tsx";
import { page } from "./page-messages.ts";
import { useSheetActions } from "./row-actions.ts";
import { SETTINGS, SettingsUp } from "./settings-up.tsx";
import { ShareRows } from "./share-rows.tsx";
import { blockedLine, keptLine, type RowBlock, useFixedLine, useThingRowNote } from "./thing-row-sheet.tsx";
import styles from "./thing-settings.module.css";
import { Name } from "./thing-title.tsx";
import { ThingTitleScope, useRenameStart, useThingTitleScope } from "./title-scope.ts";
import { PageHeader } from "./titled-page.tsx";

/** Thing `thing` as seen from `workspace`, its Manage rows those `manage` names (see the file's head). */
export function ThingSettings({
	workspace,
	thing,
	titled,
	manage,
	navigation = "face",
}: {
	readonly workspace: WorkspaceId;
	readonly thing: ThingId;
	readonly titled?: "host";
	readonly manage: readonly SettingsManage[];
	readonly navigation?: "face" | "host";
}) {
	// Another thing is another face: it shows whole again.
	return (
		<Face key={thing} manage={manage} navigation={navigation} thing={thing} titled={titled} workspace={workspace} />
	);
}

/** A hosted thing Settings face takes its Back from the pane. */
export function ThingSettingsPaneView(props: ComponentProps<typeof ThingSettingsPane>) {
	return <ThingSettings {...props} navigation="host" />;
}

/** The face (see the file's head), once its row is located. */
function Face({
	workspace,
	thing,
	titled,
	manage,
	navigation,
}: {
	readonly workspace: WorkspaceId;
	readonly thing: ThingId;
	readonly titled: "host" | undefined;
	readonly manage: readonly SettingsManage[];
	readonly navigation: "face" | "host";
}) {
	const located = useLocate({ kind: "thing", workspace, thing });
	const row = located.kind === "ready" ? locatedThing(located) : undefined;
	const unavailable = located.kind === "unavailable" || (located.kind === "ready" && row === undefined);
	const links = useLinks();
	// A thing moved or removed from the session can no longer fill its detail.
	useEffect(() => {
		if (navigation === "host" && unavailable) links.open({ kind: "workspace", workspace }, SETTINGS);
	}, [links, navigation, unavailable, workspace]);
	if (located.kind !== "ready" || row === undefined) return null;
	return (
		<FaceRows
			manage={manage}
			navigation={navigation}
			path={located.path}
			row={row}
			titled={titled}
			workspace={workspace}
		/>
	);
}

/**
 * The face of located `row`: mounted with its root, so its wait for its parts starts as it shows (see the file's head).
 * Share shows for a reader let in on the thing, or one who may share it here (its row's `shares`).
 */
function FaceRows({
	workspace,
	row,
	path,
	titled,
	manage,
	navigation,
}: {
	readonly workspace: WorkspaceId;
	readonly row: ManagedRow;
	readonly path: readonly PathRow[];
	readonly titled: "host" | undefined;
	readonly manage: readonly SettingsManage[];
	readonly navigation: "face" | "host";
}) {
	const pages = useRegistry(ThingPages);
	const faces = useThingFaces();
	const root = useRef<HTMLDivElement>(null);
	const drawn = useDrawn(root, pages === undefined);
	const { thing } = row;
	const here = row.from === null;
	const page = pages?.get(row.kind)?.value;
	const face = faces(row.kind);
	const scope = useThingTitleScope();
	const names = useNames();
	const locked = useLockedSeeds();
	const asked = useMemo(() => [row], [row]);
	const actions = useSheetActions(workspace, asked, "settings", locked)(row);
	const from = placeName(path, row.from ?? workspace, names);
	const note = useThingRowNote({ workspace, row, from }, actions);
	// Global and Session Settings use the compact quick menu for rows with actions.
	const manageNote =
		(navigation === "host" || path.length === 1) && Object.values(actions).includes(true) ? note : undefined;
	const rows = (
		<div
			className={styles.face}
			data-drawing={drawn ? undefined : ""}
			data-things-thing-settings={here ? "here" : "above"}
			ref={root}
		>
			{/* The way up, named from the face's path: nothing to wait for. */}
			{navigation === "face" ? (
				<div className={styles.part}>
					<SettingsUp target={{ kind: "thing", workspace, thing }} to={path.at(-1)} />
				</div>
			) : null}
			{titled === "host" ? (
				row.letIn ? (
					<Status awaits={page?.status !== undefined} row={row} workspace={workspace} />
				) : null
			) : (
				<Head awaits={page?.status !== undefined} path={path} row={row} workspace={workspace} />
			)}
			{here && row.fixed && manageNote?.kind !== "fixed" ? <FixedLine workspace={workspace} /> : null}
			{here && row.kept !== null && manageNote?.kind !== "kept" ? <KeptLine kept={row.kept} /> : null}
			{row.blocked !== null && manageNote?.kind !== "blocked" ? <BlockedLine block={row.blocked} /> : null}
			<FilePolicyLines row={row} />
			{here ? null : <FromLine locked={locked} path={path} row={row} workspace={workspace} />}
			{row.letIn ? (
				<div className={styles.part} data-things-awaits={page?.settings === undefined ? undefined : ""}>
					<ThingPart part="Settings" readOnly={!here} thing={thing} workspace={workspace} />
				</div>
			) : null}
			{/* Share marks its parties' list as awaited: the face waits for it. */}
			{face.share && (row.letIn || row.shares) ? <ShareRows thing={thing} workspace={workspace} /> : null}
			{here && !row.fixed ? (
				<Manage face={face} manage={manage} note={manageNote} row={row} workspace={workspace} />
			) : (
				<ManageNote headed note={manageNote} />
			)}
		</div>
	);
	// Its own head and its Rename row meet in its own scope; titled by its host (a pane), no scope and no Rename row.
	return titled === "host" ? rows : <ThingTitleScope.Provider value={scope}>{rows}</ThingTitleScope.Provider>;
}

/** How long a face waits for its parts before it shows without them (a part that draws nothing for this reader). */
const DRAW_WAIT_MS = 400;

/**
 * Whether the face under `root` has drawn: nothing is `waiting` (the face's own reads) and every part it awaits
 * (`data-things-awaits`) has drawn something, or `DRAW_WAIT_MS` passed since the face mounted; once drawn it stays so.
 */
function useDrawn(root: RefObject<HTMLDivElement | null>, waiting: boolean): boolean {
	const [drawn, setDrawn] = useState(false);
	useEffect(() => {
		const timer = setTimeout(() => setDrawn(true), DRAW_WAIT_MS);
		return () => clearTimeout(timer);
	}, []);
	useLayoutEffect(() => {
		const element = root.current;
		if (drawn || waiting || element === null) return;
		const check = () => {
			const parts = element.querySelectorAll("[data-things-awaits]");
			if ([...parts].every((part) => part.firstElementChild !== null)) setDrawn(true);
		};
		check();
		const observer = new MutationObserver(check);
		observer.observe(element, { childList: true, subtree: true });
		return () => observer.disconnect();
	}, [root, drawn, waiting]);
	return drawn;
}

/**
 * The name of the workspace `at` on `path` (the thing's place or the one it comes from) as `names` names a place, once
 * known.
 */
function placeName(path: readonly PathRow[], at: WorkspaceId, names: Names): string {
	const step = path.find((each) => each.workspace === at);
	return step === undefined ? "" : names.place(step.kind, step.name);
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
	const place = placeName(path, row.from ?? workspace, names);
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
		<PageHeader Icon={Icon} title={<Name row={row} workspace={workspace} />} subtitle={line}>
			{row.letIn ? <Status awaits={awaits} row={row} workspace={workspace} /> : null}
		</PageHeader>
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
 * The lines over a thing from above's part: an override kind's shown one "From Pi · read only here" with Override here
 * where `makes` offers the kind (the add sheet on its make form, starting from this one); then, for a Hide holder, its
 * Hide switch: "From Pi · Hide here" ("Hide here" under the override line), any kind (an override kind's hides the kind
 * from above here, a hidden one turns it back); a reader without Hide and no override line "From Pi · read only here";
 * then "Edit where it lives ›"; then, for a shown one of a configuration kind that adds up (instructions) with a make
 * form, let in, where `makes` offers the kind and the reader holds Hide, Override here: the add sheet on its make form
 * starting from this one, and once made this one disabled here, so the copy replaces it. A locked kind's seed has no
 * Hide switch (a lock's seed comes down everywhere).
 */
function FromLine({
	locked,
	workspace,
	row,
	path,
}: {
	readonly locked: LockedSeeds;
	readonly workspace: WorkspaceId;
	readonly row: ManagedRow;
	readonly path: readonly PathRow[];
}) {
	const { t } = useMessages(page);
	const names = useNames();
	const held = useWorkspace(workspace, NO_READ);
	// A lock's seed comes down everywhere: no Hide on it, nor while what the files fix loads; none below the rung its
	// kind asks here.
	const hideable = locked !== "loading" && !locked.has(row.thing) && row.places;
	const hide = held.kind === "ready" && hideable ? held.held.can.hide : undefined;
	const makes = useWatch(held.kind === "ready" ? held.held.can.present?.makes : undefined);
	const kinds = useKindsData(["kinds"])?.kinds;
	const pageOfKind = useRegistry(ThingPages)?.get(row.kind)?.value;
	const links = useLinks();
	const action = useAction(hide);
	const [overriding, setOverriding] = useState(false);
	const kind = kinds?.[row.kind];
	if (kind === undefined || row.from === null) return null;
	const place = placeName(path, row.from, names);
	// Override here only where `makes` offers the kind (none in a session for session defaults, `appliesOnlyBelow`).
	const offered = !row.hidden && makes !== undefined && mayMake(makes, { name: row.kind });
	const overrideLine = kind.override && offered;
	// A kind that adds up has no one-per-place rule to replace this one: its Override here disables it here, so it
	// needs Hide, and a make form to start the copy from this one's values.
	const copies =
		!kind.override &&
		offered &&
		row.letIn &&
		hide !== undefined &&
		pageOfKind?.configuration === true &&
		pageOfKind.make !== undefined;
	const open = (thing: ThingId) => links.open({ kind: "thing", workspace, thing }, SETTINGS);
	// One tree whatever the lines: "Edit where it lives" keeps its place (and its element) as the hold of the place
	// answers and Hide or Override here appear.
	return (
		<>
			{overrideLine ? (
				<RowNote
					data={{ "data-things-from-line": "override" }}
					end={
						<Button
							className={styles.quiet}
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
			) : null}
			{hide === undefined ? (
				overrideLine ? null : (
					<RowNote>{t("readOnlyFrom", place)}</RowNote>
				)
			) : (
				<RowList data={{ "data-things-from-line": "hide" }}>
					<SwitchRow
						checked={row.hidden}
						data={{ "data-things-hide": row.thing }}
						disabled={action.pending}
						label={overrideLine ? t("hideHere") : t("hideFrom", place)}
						onChange={(hidden) => action.run((ctx) => hide.hideThing({ thing: row.thing, shown: !hidden }, ctx))}
					/>
				</RowList>
			)}
			<EditWhereItLives
				from={row.from}
				onOverride={copies ? () => setOverriding(true) : undefined}
				thing={row.thing}
			/>
			<ErrorLine text={action.error} />
			{overriding ? (
				<AddThing
					onAdded={(added) => {
						setOverriding(false);
						if (added.kind !== "thing") return;
						if (!copies || hide === undefined) {
							open(added.thing);
							return;
						}
						// The copy opens once this one is disabled here; refused, the face stays and says why.
						action
							.run((ctx) => hide.hideThing({ thing: row.thing, shown: false }, ctx))
							.then((result) => {
								if (result.kind === "done") open(added.thing);
							});
					}}
					onClose={() => setOverriding(false)}
					start={{ kind: row.kind, overrides: row.thing }}
					workspace={workspace}
				/>
			) : null}
		</>
	);
}

/**
 * The rows under a thing from above's lines: "Edit where it lives ›", a link to thing `thing`'s Settings face at `from`,
 * the place it lives (the page's one link listener: a history step to its arrival address), shown where the reader may
 * see it there; then Override here with `onOverride`. Rows of the face's own look, in the link colour, their last line
 * the part's first below them; no list where neither shows.
 */
function EditWhereItLives({
	from,
	thing,
	onOverride,
}: {
	readonly from: WorkspaceId;
	readonly thing: ThingId;
	readonly onOverride: (() => void) | undefined;
}) {
	const { t } = useMessages(page);
	const links = useLinks();
	const home = useLocate({ kind: "thing", workspace: from, thing });
	const edits = home.kind === "ready";
	if (!edits && onOverride === undefined) return null;
	return (
		<div className={styles.fromRows}>
			<RowList>
				{edits ? (
					<ActionRow
						data={{ "data-things-where-it-lives": "" }}
						href={links.href({ kind: "thing", workspace: from, thing }, SETTINGS)}
						label={t("editWhereItLives")}
					/>
				) : null}
				{onOverride === undefined ? null : (
					<ActionRow data={{ "data-things-override": "copy" }} label={t("overrideHere")} onChoose={onOverride} />
				)}
			</RowList>
		</div>
	);
}

/**
 * Manage, for a thing living here and not fixed: Rename (let in, Rename, while a renamable title of the thing shows in
 * the scope around the face: it starts that title's edit), then each row where the host offers it (`manage`) and the
 * kind's `face` allows it: Opens with (two views or more, let in; given by Rename), Move… (let in, Move), Delete (Move:
 * removing is deleting, behind a confirm), neither for a kept thing (its line says to edit its file). The section
 * also holds the explanation omitted from the quick menu.
 */
function Manage({
	workspace,
	row,
	face,
	manage,
	note,
}: {
	readonly workspace: WorkspaceId;
	readonly row: ManagedRow;
	readonly face: ThingFaceShown;
	readonly manage: readonly SettingsManage[];
	readonly note: ReturnType<typeof useThingRowNote>;
}) {
	const { t } = useMessages(page);
	const names = useNames();
	const held = useWorkspace(workspace, NO_READ);
	const ready = held.kind === "ready" ? held.held : undefined;
	const move = ready?.can.move;
	const rename = ready?.can.rename;
	const action = useAction(ready);
	const [open, setOpen] = useState<"move" | "delete" | undefined>(undefined);
	const target = { kind: "thing", workspace, thing: row.thing } as const;
	const opensWith = viewOpensWith(row.view);
	const choices = useOpensWithChoices(target, opensWith);
	const name = names.thing(row.kind, row.name);
	const startRename = useRenameStart();
	const offers = (item: "move" | "delete") =>
		move !== undefined && row.kept === null && row.places && face.manage.includes(item) && manage.includes(item);
	const renames = row.letIn && rename !== undefined && startRename !== undefined;
	const opens = row.letIn && manage.includes("opensWith") && choices.length > 0;
	// A move changes who gets the thing: only who may share it moves it (`moveThing`'s check).
	const moves = row.letIn && row.shares && offers("move");
	const deletes = offers("delete");
	if (!renames && !opens && !moves && !deletes) return <ManageNote headed note={note} />;
	return (
		<>
			<RowHeading>{t("manage")}</RowHeading>
			<RowList data={{ "data-things-manage": "" }}>
				{renames ? (
					<ActionRow data={{ "data-things-rename-start": "" }} label={t("rename")} onChoose={startRename} plain />
				) : null}
				{opens ? (
					<OpensWithRow
						choices={choices}
						onChoose={
							rename === undefined
								? undefined
								: (next) =>
										action.overlap((ctx) =>
											rename.setView(
												{ thing: row.thing, view: next?.kind === "view" ? next.view : null },
												ctx,
											),
										)
						}
						opensWith={opensWith}
						target={target}
					/>
				) : null}
				{moves ? (
					<ActionRow
						data={{ "data-things-move-open": "" }}
						label={t("moveOpen")}
						onChoose={() => setOpen("move")}
						plain
					/>
				) : null}
				{deletes ? (
					<ActionRow
						danger
						data={{ "data-things-delete": "" }}
						label={t("delete")}
						onChoose={() => setOpen("delete")}
					/>
				) : null}
			</RowList>
			<ManageNote note={note} />
			<ErrorLine text={action.error} />
			{/* Drawn while its offer stands: one gone (a demotion) unmounts it, and its sheet's end closes it for good. */}
			{open === "move" && moves ? (
				<MoveDialog
					from={workspace}
					kind={row.kind}
					moving="thing"
					name={name}
					onClose={() => setOpen(undefined)}
					thing={row.thing}
				/>
			) : null}
			{open === "delete" && deletes && move !== undefined ? (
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

/** The quick menu's former explanation, with a heading when there are no Manage rows. */
function ManageNote({
	note,
	headed = false,
}: {
	readonly note: ReturnType<typeof useThingRowNote>;
	readonly headed?: boolean;
}) {
	const { t } = useMessages(page);
	if (note === undefined) return null;
	const data =
		note.kind === "fixed"
			? { "data-things-fixed-line": note.workspaceKind }
			: note.kind === "kept"
				? { "data-things-kept-line": note.layer }
				: note.kind === "blocked"
					? { "data-things-blocked-line": note.reason }
					: {};
	return (
		<>
			{headed ? <RowHeading>{t("manage")}</RowHeading> : null}
			<RowNote
				data={{ ...data, "data-things-manage-note": note.kind }}
				Icon={note.kind === "delete" || note.kind === "hide" ? undefined : LockIcon}
			>
				{note.text}
			</RowNote>
		</>
	);
}

/** Why a fixed thing has no Move or Delete (`useFixedLine`), on faces without a quick menu for that row. */
function FixedLine({ workspace }: { readonly workspace: WorkspaceId }) {
	const fixed = useFixedLine(workspace);
	if (fixed === undefined) return null;
	return (
		<RowNote data={{ "data-things-fixed-line": fixed.kind }} Icon={LockIcon}>
			{fixed.line}
		</RowNote>
	);
}

/**
 * Why a kept thing has no Move or Delete (target §8, "Kept things"): one line under the head saying where it is set, by
 * its layer, and to edit the file.
 */
function KeptLine({ kept }: { readonly kept: KeptFrom }) {
	const text = useMessageText();
	return (
		<RowNote data={{ "data-things-kept-line": kept.layer }} Icon={LockIcon}>
			{text(keptLine(kept))}
		</RowNote>
	);
}

/** Why device policy holds the thing back (`blockedLine`): a manager reaching it can only delete it. */
function BlockedLine({ block }: { readonly block: RowBlock }) {
	const text = useMessageText();
	return (
		<RowNote data={{ "data-things-blocked-line": block.reason }} Icon={LockIcon}>
			{text(blockedLine(block))}
		</RowNote>
	);
}

/** Delete's question for `name`: done, the place's Settings show (the thing's face is gone). */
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
	const links = useLinks();
	return (
		<ConfirmSheet
			act={t("delete")}
			data={{ "data-things-confirm-delete": "" }}
			onClose={onClose}
			onConfirm={async (ctx) => {
				await onConfirm(ctx);
				// The question ended under it (Back): the person is elsewhere now.
				if (ctx.abortSignal?.aborted === true) return;
				links.open({ kind: "workspace", workspace }, SETTINGS);
			}}
			text={t("deleteNote")}
			title={t("deleteTitle", name)}
		/>
	);
}

/** A hold reading no member. */
const NO_READ = [] as const;
