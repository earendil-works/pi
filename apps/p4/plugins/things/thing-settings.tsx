// A thing's Settings face (target §18 `Settings`, a thing's branch): one list of rows (`rows.tsx`), desktop and phone
// alike, every control applying on change (no Save anywhere). What it shows around the kind's part is the kind's face
// (`useThingFaces`: Share, and the Manage rows that make sense for the kind) and what its host offers (`manage`).
// - The way up: "‹ <place> Settings", the place it is seen from (`SettingsUp`).
// - The head: its kind's icon, its name as the title (tapped, a text field in place where the workspace gives Rename:
//   Enter or leaving it saves, Escape cancels), "<kind> · in <place>" or "<kind> · from <place>", and the kind's status
//   line where it gives one (`thingPage`'s `Status`).
// - From above: the lines over the part: "From Pi · read only here" with Override here for a shown one of an `override`
//   kind the reader's `makes` offers here, and its Hide switch for a Hide holder, any kind ("From Pi · Hide here"; a
//   hidden one turns it back); then "Edit where it lives ›", opening its Settings face at its place (in the same app),
//   where the reader may see it there.
// - A fixed thing living here: the one 🔒 line saying why it can't be removed or moved, right under the head.
// - The kind's Settings part (`ThingPart`), read only for a thing from above.
// - Share (`ShareRows`), where the kind's face shows it: its parties, then Add people and Invite link for a Share
//   holder, then its open invite links.
// - Manage, for a thing living here and not fixed, each row where the reader's ticks give it: Rename (Rename's tick,
//   let in, while a renamable title of the thing shows in the scope around the face: it starts that title's edit in
//   place, the face's head or the host's `ThingTitle`; `title-scope.ts`), then where the host offers it and the kind's
//   face allows it (Move, Delete): Opens with (a kind with two views or more), Move…, Delete in the danger colour; no
//   heading when none shows.
// A thing the reader isn't let in on (its row on a place's face opens this face too) shows the head, the 🔒 line of a
// fixed one, and Share and Manage where they apply: nothing of its kind, never a "no access" mark.
// Titled by its host (`titled: "host"`: the coding app's header names it with `ThingTitle`, the same title renamed in
// place, in a `ThingTitleScope` around both), the face has no head: the kind's status line alone comes first, after
// the way up. With its own head the face is the scope its head and its Rename row meet in.
// The face shows at once, whole: hidden while its parts load (the kind's part and status line, each drawn by its own
// plugin once its hold answers, and Share's list), at most `DRAW_WAIT_MS`, so it never arrives in stages.

import { Button, ButtonLink, Switch, Text } from "@earendil-works/elanor-react";
import {
	type Context,
	type ManagedRow,
	mayMake,
	type PathRow,
	type ThingId,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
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
	type ThingFaceShown,
	ThingPages,
	ThingPart,
	useAction,
	useKindIcon,
	useLinks,
	useLocate,
	useMessages,
	useMessageText,
	useNames,
	useRegistry,
	useThingFaces,
	useWatch,
	useWorkspace,
	WorkspacePages,
} from "@earendil-works/p4/v1/web";
import { PANE_OPENS } from "@earendil-works/p4/v1/web/layout";
import { type RefObject, useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import { SettingsNavigation, ThingTitleScope, useThingTitleScope } from "./contract.web.ts";
import { ErrorLine } from "./error-line.tsx";
import { useKindsData } from "./kinds-data.ts";
import { OpensWithRow, useOpensWithChoices, viewOpensWith } from "./opens-with-choice.tsx";
import { page } from "./page-messages.ts";
import { SETTINGS, SettingsUp } from "./settings-up.tsx";
import { ShareRows } from "./share-rows.tsx";
import styles from "./thing-settings.module.css";
import { Name } from "./thing-title.tsx";
import { useRenameStart } from "./title-scope.ts";
import { INFO } from "./workspace-info.ts";

/** Thing `thing` as seen from `workspace`, its Manage rows those `manage` names (see the file's head). */
export function ThingSettings({
	workspace,
	thing,
	titled,
	manage,
}: {
	readonly workspace: WorkspaceId;
	readonly thing: ThingId;
	readonly titled?: "host";
	readonly manage: readonly SettingsManage[];
}) {
	// Another thing is another face: it shows whole again.
	return <Face key={thing} manage={manage} thing={thing} titled={titled} workspace={workspace} />;
}

/** The face (see the file's head), once its row is located. */
function Face({
	workspace,
	thing,
	titled,
	manage,
}: {
	readonly workspace: WorkspaceId;
	readonly thing: ThingId;
	readonly titled: "host" | undefined;
	readonly manage: readonly SettingsManage[];
}) {
	const located = useLocate({ workspace, thing });
	if (located.kind !== "ready") return null;
	const row = locatedThing(located);
	if (row === undefined) return null;
	return <FaceRows manage={manage} path={located.path} row={row} titled={titled} workspace={workspace} />;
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
}: {
	readonly workspace: WorkspaceId;
	readonly row: ManagedRow;
	readonly path: readonly PathRow[];
	readonly titled: "host" | undefined;
	readonly manage: readonly SettingsManage[];
}) {
	const navigation = useContext(SettingsNavigation);
	const pages = useRegistry(ThingPages);
	const faces = useThingFaces();
	const root = useRef<HTMLDivElement>(null);
	const drawn = useDrawn(root, pages === undefined);
	const { thing } = row;
	const here = row.from === null;
	const page = pages?.get(row.kind)?.value;
	const face = faces(row.kind);
	const scope = useThingTitleScope();
	const rows = (
		<div
			className={styles.face}
			data-drawing={drawn ? undefined : ""}
			data-things-thing-settings={here ? "here" : "above"}
			ref={root}
		>
			{/* Awaited as a part is: the face shows whole, the way up included (it reads the place's info). */}
			{navigation === "parent" ? (
				<div className={styles.part} data-things-awaits="">
					<SettingsUp to={workspace} />
				</div>
			) : null}
			{titled === "host" ? (
				row.letIn ? (
					<Status awaits={page?.status !== undefined} row={row} workspace={workspace} />
				) : null
			) : (
				<Head awaits={page?.status !== undefined} path={path} row={row} workspace={workspace} />
			)}
			{here && row.fixed ? <FixedLine workspace={workspace} /> : null}
			{here ? null : <FromLine path={path} row={row} workspace={workspace} />}
			{row.letIn ? (
				<div className={styles.part} data-things-awaits={page?.settings === undefined ? undefined : ""}>
					<ThingPart part="Settings" readOnly={!here} thing={thing} workspace={workspace} />
				</div>
			) : null}
			{/* Share marks its parties' list as awaited: the face waits for it. */}
			{face.share && (row.letIn || row.shares) ? <ShareRows thing={thing} workspace={workspace} /> : null}
			{here && !row.fixed ? <Manage face={face} manage={manage} row={row} workspace={workspace} /> : null}
		</div>
	);
	// Its own head and its Rename row meet in its own scope; a host's title in the host's.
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
 * The lines over a thing from above's part: an override kind's shown one "From Pi · read only here" with Override here
 * where `makes` offers the kind (the add sheet on its make form, starting from this one); then, for a Hide holder, its
 * Hide switch: "From Pi · Hide here" ("Hide here" under the override line), any kind (an override kind's hides the kind
 * from above here, a hidden one turns it back); a reader without Hide and no override line "From Pi · read only here";
 * then "Edit where it lives ›".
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
	const names = useNames();
	const held = useWorkspace(workspace, NO_READ);
	const hide = held.kind === "ready" ? held.held.can.hide : undefined;
	const makes = useWatch(held.kind === "ready" ? held.held.can.present?.makes : undefined);
	const kinds = useKindsData(["kinds"])?.kinds;
	const links = useLinks();
	const action = useAction();
	const [overriding, setOverriding] = useState(false);
	const kind = kinds?.[row.kind];
	if (kind === undefined || row.from === null) return null;
	const place = placeName(path, row.from, names);
	// Override here only where `makes` offers the kind (none in a session for session defaults, `appliesBelow`).
	const overrideLine = kind.override && !row.hidden && makes !== undefined && mayMake(makes, { name: row.kind });
	const home = <EditWhereItLives from={row.from} thing={row.thing} />;
	if (!overrideLine && hide === undefined)
		return (
			<>
				<RowNote>{t("readOnlyFrom", place)}</RowNote>
				{home}
			</>
		);
	return (
		<>
			{overrideLine ? (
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
			) : null}
			{hide === undefined ? null : (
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
					{overrideLine ? t("hideHere") : t("hideFrom", place)}
				</RowNote>
			)}
			{home}
			<ErrorLine text={action.error} />
			{overriding ? (
				<AddThing
					onAdded={(added) => {
						setOverriding(false);
						if (added.kind === "thing") links.open({ kind: "thing", workspace, thing: added.thing }, SETTINGS);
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
 * "Edit where it lives ›": a link to thing `thing`'s Settings face at `from`, the place it lives (the page's one link
 * listener: a history step to its arrival address), shown where the reader may see it there.
 */
function EditWhereItLives({ from, thing }: { readonly from: WorkspaceId; readonly thing: ThingId }) {
	const { t } = useMessages(page);
	const links = useLinks();
	const home = useLocate({ workspace: from, thing });
	if (home.kind !== "ready") return null;
	return (
		<ButtonLink
			className={styles.whereItLives}
			data-things-where-it-lives=""
			density="compact"
			hierarchy="tertiary"
			href={links.href({ kind: "thing", workspace: from, thing }, SETTINGS)}
		>
			{t("editWhereItLives")}
		</ButtonLink>
	);
}

/**
 * Manage, for a thing living here and not fixed: Rename (let in, Rename, while a renamable title of the thing shows in
 * the scope around the face: it starts that title's edit), then each row where the host offers it (`manage`) and the
 * kind's `face` allows it: Opens with (two views or more, let in; given by Rename), Move… (let in, Move), Delete (Move:
 * removing is deleting, behind a confirm); nothing, no heading either, where no row shows.
 */
function Manage({
	workspace,
	row,
	face,
	manage,
}: {
	readonly workspace: WorkspaceId;
	readonly row: ManagedRow;
	readonly face: ThingFaceShown;
	readonly manage: readonly SettingsManage[];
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
		move !== undefined && face.manage.includes(item) && manage.includes(item);
	const renames = row.letIn && rename !== undefined && startRename !== undefined;
	const opens = row.letIn && manage.includes("opensWith") && choices.length > 0;
	const moves = row.letIn && offers("move");
	const deletes = offers("delete");
	if (!renames && !opens && !moves && !deletes) return null;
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
										action.run((ctx) =>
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
						data={{ ...PANE_OPENS, "data-things-move-open": "" }}
						label={t("moveOpen")}
						onChoose={() => setOpen("move")}
						plain
					/>
				) : null}
				{deletes ? (
					<ActionRow
						danger
						data={{ ...PANE_OPENS, "data-things-delete": "" }}
						label={t("delete")}
						onChoose={() => setOpen("delete")}
					/>
				) : null}
			</RowList>
			<ErrorLine text={action.error} />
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
 * Why a fixed thing has no Move or Delete (target §8, "Things a workspace is made with"): one line under the head, no
 * Manage heading over it, worded by the kind of `workspace`, the workspace it belongs to (`workspacePage`'s
 * `fixedLine`), else the things layer's generic one; nothing until that kind is known, so the line never changes its
 * words.
 */
function FixedLine({ workspace }: { readonly workspace: WorkspaceId }) {
	const { t } = useMessages(page);
	const text = useMessageText();
	const pages = useRegistry(WorkspacePages);
	const held = useWorkspace(workspace, INFO);
	const info = held.kind === "ready" ? held.held.data.info : undefined;
	if (info === undefined || pages === undefined) return null;
	const line = pages.get(info.kind)?.value.fixedLine;
	return (
		<RowNote data={{ "data-things-fixed-line": info.kind }} Icon={LockIcon}>
			{line === undefined ? t("fixedLine") : text(line)}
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
