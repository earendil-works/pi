// The coding plugin's own rail section (target §20, "The rail"), a contribution to `CodingRailSections` like any
// plugin's: Places (order 50, no title), the tree from the rail's root: per level its sessions newest first (past the
// model's first few, "N older" opens the rest in place, open by itself while the selected session is among them), then
// its places by name, each with its level below while expanded; then with things on its things (living here, in groups
// by kind as the model makes them: a group of one its row, a group of more a line like a place's, its kind's or
// heading's icon and title with the place's fold after it (no count), opening its rows in place below it, each with its
// ⋯; those from above behind one fold line drawn the same way, "3 inherited ▾", opening their groups in place, greyed;
// the hidden ones behind another for a Hide holder, "2 disabled ▾", by name; every such line is `FoldLine`, its fold
// `RowFold`, a place's; with things on a session folds, its things below it); at the end the root's Archive, a fold
// opening in place every archived place and session below the root that a restore brings back, the newest archived
// first, each "in <place>" where it isn't right below the root and with Restore and Delete for a Move holder at its
// place (through that place's own hold: one per distinct place among the loaded rows, shared by the rows and with the
// tree), read only while open, as the app's list (its screen the app's, not the history entry's: switching sessions
// keeps what More loaded and opens no new list); a refused or failed list, and a refused More, say so. Rows draw
// through `RailRowView`, so a replaced row look applies here too. The tree is plain recursion: each open level is a
// component holding what it draws through the model's level source (the root and an inert level their `Workspace` with
// its children, a present place the one its row holds), so a fold unmounts it and lets go of it; a level refused says
// "Not available", one failed its words; with things on, an open level's things are a component holding its listing.

import { Button, IconButton, SideNavigation, Text } from "@earendil-works/elanor-react";
import type { ArchivedRow, WorkspaceId } from "@earendil-works/p4/v1";
import { SessionWorkspace } from "@earendil-works/p4/v1/sessions";
import {
	ArchiveIcon,
	ConfirmSheet,
	DeleteIcon,
	ErrorLine,
	ExpandLessIcon,
	ExpandMoreIcon,
	UnarchiveIcon,
	useAction,
	useArchived,
	useErrorText,
	useMessages,
	useNames,
	useNarrowViewport,
	useWorkspace,
} from "@earendil-works/p4/v1/web";
import { type ComponentType, memo, type ReactNode, useState } from "react";
import { type RailRow, RailRowView } from "./contract.web.ts";
import { messages } from "./messages.ts";
import { CodingApp } from "./plugin.ts";
import styles from "./rail.module.css";
import type { HeldLevel, LevelAnswer, LevelThings, RailModel, ThingGroup, ThingRow } from "./rail-model.ts";
import { RowFold } from "./rail-row-view.tsx";

/** The Places section: the tree from the rail's root. */
export function PlacesSection({ root, model }: { readonly root: WorkspaceId; readonly model: RailModel }) {
	return (
		<nav data-coding-places={root}>
			<OwnLevel model={model} path={model.rootPath} workspace={root} />
			<ArchiveFold root={root} />
		</nav>
	);
}

/** The root's Archive: a fold that opens the archived places and sessions below it in place, read only while open. */
function ArchiveFold({ root }: { readonly root: WorkspaceId }) {
	const { t } = useMessages(messages);
	const narrow = useNarrowViewport();
	const [open, setOpen] = useState(false);
	return (
		<div data-coding-archive={open ? "open" : "folded"}>
			<button
				aria-expanded={open}
				className={styles.plainRow}
				data-coding-archive-fold=""
				data-narrow={narrow ? "" : undefined}
				onClick={() => setOpen(!open)}
				type="button"
			>
				<ArchiveIcon />
				<span className={styles.name}>{t("archive")}</span>
				{open ? <ExpandLessIcon /> : <ExpandMoreIcon />}
			</button>
			{open ? <ArchivedRows root={root} /> : null}
		</div>
	);
}

/** The archive is the app's list: the rail outlives navigation, so its list does too (one per app, not per entry). */
const APP_SCREEN = { screen: CodingApp } as const;

/** The archived workspaces below the root, the newest archived first, a page at a time (see the file's head). */
function ArchivedRows({ root }: { readonly root: WorkspaceId }) {
	const { t } = useMessages(messages);
	const action = useAction();
	const archived = useArchived(root, APP_SCREEN);
	if (archived.kind === "loading") return null;
	if (archived.kind === "denied") return <Text className={styles.quiet}>{t("notAvailable")}</Text>;
	if (archived.kind === "failed") return <ErrorLine failure={archived.error} />;
	if (archived.rows.length === 0) return <Text className={styles.quiet}>{t("nothingArchived")}</Text>;
	return (
		<SideNavigation.Root data-coding-archived={root}>
			<SideNavigation.List>
				{archived.rows.map((row) => (
					<ArchivedItem key={row.workspace} root={root} row={row} />
				))}
				{archived.moreAfter ? (
					<SideNavigation.Item>
						<Button
							className={styles.foldButton}
							hierarchy="tertiary"
							onClick={() => action.run((ctx) => archived.more(ctx))}
						>
							{t("moreArchived")}
						</Button>
						<ErrorLine text={action.error} />
					</SideNavigation.Item>
				) : null}
			</SideNavigation.List>
		</SideNavigation.Root>
	);
}

/** What an archived row reads of its place: its name. */
const INFO = ["info"] as const;

/**
 * An archived row: its name, "in <place>" below the root, and Restore and Delete (the one question, `ConfirmSheet`)
 * where its place gives Move.
 */
function ArchivedItem({ row, root }: { readonly row: ArchivedRow; readonly root: WorkspaceId }) {
	const { t } = useMessages(messages);
	const names = useNames();
	const narrow = useNarrowViewport();
	const place = useWorkspace(row.parent, INFO);
	const held = place.kind === "ready" ? place.held : undefined;
	const info = held?.data.info;
	const move = held?.can.move;
	const action = useAction(held);
	const [deleting, setDeleting] = useState(false);
	return (
		<SideNavigation.Item data-coding-archived-row={row.workspace}>
			<div className={styles.line}>
				<span className={styles.archived}>
					<span className={styles.archivedName} data-coding-archived-name="">
						{row.name}
					</span>
					{row.parent === root || info === undefined ? null : (
						<span className={styles.archivedPlace} data-coding-archived-in={row.parent}>
							{t("archivedIn", names.place(info.kind, info.name))}
						</span>
					)}
				</span>
				{move === undefined ? null : (
					<>
						<IconButton
							aria-label={t("restore", row.name)}
							className={narrow ? styles.touch : undefined}
							data-coding-restore={row.workspace}
							density="compact"
							hierarchy="tertiary"
							onClick={() =>
								action.run((ctx) => move.archiveWorkspace({ workspace: row.workspace, archived: false }, ctx))
							}
						>
							<UnarchiveIcon />
						</IconButton>
						<IconButton
							aria-label={t("deleteArchived", row.name)}
							className={`${styles.danger}${narrow ? ` ${styles.touch}` : ""}`}
							data-coding-delete-archived={row.workspace}
							density="compact"
							hierarchy="tertiary"
							onClick={() => setDeleting(true)}
						>
							<DeleteIcon />
						</IconButton>
					</>
				)}
			</div>
			<ErrorLine text={action.error} />
			{deleting && move !== undefined ? (
				<ConfirmSheet
					act={t("removeHere")}
					data={{ "data-coding-confirm": "" }}
					onClose={() => setDeleting(false)}
					onConfirm={(ctx) => move.removeWorkspace({ workspace: row.workspace }, ctx)}
					text={t("removeWorkspace")}
					title={t("removeTitle", row.name)}
				/>
			) : null}
		</SideNavigation.Item>
	);
}

/** An open level no row holds (the root, an inert level): it holds its `Workspace` with its children. */
function OwnLevel({
	workspace,
	path,
	model,
}: {
	readonly workspace: WorkspaceId;
	readonly path: readonly WorkspaceId[];
	readonly model: RailModel;
}) {
	return <LevelOf answer={model.source.useLevel(workspace, path)} model={model} />;
}

/** An open present place the person opened: its row holds its `Workspace` already; this watches its children. */
function RowLevel({
	row,
	model,
}: {
	readonly row: RailRow & { readonly kind: "workspace" };
	readonly model: RailModel;
}) {
	return <LevelOf answer={model.source.useRowLevel(row.workspace, row.path)} model={model} />;
}

/** An open present place the address's path opened: its children read, so its first answer carries them. */
function PathLevel({
	row,
	model,
}: {
	readonly row: RailRow & { readonly kind: "workspace" };
	readonly model: RailModel;
}) {
	return <LevelOf answer={model.source.usePathLevel(row.workspace, row.path)} model={model} />;
}

/** An open level as its source answers it: nothing while on its way, "Not available" refused, its words failed. */
function LevelOf({ answer, model }: { readonly answer: LevelAnswer<HeldLevel>; readonly model: RailModel }) {
	const { t } = useMessages(messages);
	switch (answer.kind) {
		case "loading":
			return null;
		case "unavailable":
			return <Text className={styles.quiet}>{answer.why ?? t("notAvailable")}</Text>;
		case "failed":
			return <ErrorLine text={answer.error} />;
		case "ready":
			return <LevelView held={answer.value} model={model} />;
	}
}

/** The rows of a held level (see the file's head): rendered again only for its own level's change. */
const LevelView = memo(function LevelView({ held, model }: { readonly held: HeldLevel; readonly model: RailModel }) {
	const { t } = useMessages(messages);
	const [olderShown, setOlderShown] = useState(false);
	const level = model.level(held);
	// One answer for the level: a click elsewhere renders it only when the selection enters or leaves its older ones.
	const olderSelected = model.state.useSelectedAmong(level.older);
	const older = olderShown || olderSelected;
	return (
		<SideNavigation.Root data-coding-level={level.workspace}>
			<SideNavigation.List>
				{/* One list, so a session crossing into or out of the newest few keeps its row (no remount). */}
				{(older ? [...level.sessions, ...level.older] : level.sessions).map((row) => (
					<WorkspaceItem key={rowKey(row)} model={model} row={row} />
				))}
				{level.older.length === 0 || older ? null : (
					<SideNavigation.Item>
						<Button
							className={styles.foldButton}
							data-coding-older={level.older.length}
							hierarchy="tertiary"
							onClick={() => setOlderShown(true)}
						>
							{t("older", level.older.length)}
						</Button>
					</SideNavigation.Item>
				)}
				{level.places.map((row) => (
					<WorkspaceItem key={rowKey(row)} model={model} row={row} />
				))}
				{model.showThings && held.present ? (
					<LevelThingRows model={model} path={held.path} workspace={level.workspace} />
				) : null}
			</SideNavigation.List>
		</SideNavigation.Root>
	);
});

/** An open level's things (things on): it holds the level's listing and the kinds' data they group by. */
function LevelThingRows({
	workspace,
	path,
	model,
}: {
	readonly workspace: WorkspaceId;
	readonly path: readonly WorkspaceId[];
	readonly model: RailModel;
}) {
	const listed = model.source.useThings(workspace);
	const grouping = model.source.useGrouping();
	return <ThingRows model={model} things={model.things(workspace, path, listed, grouping)} />;
}

/** A row's key: its workspace's or its thing's id. */
function rowKey(row: RailRow): string {
	return row.kind === "workspace" ? row.workspace : row.thing;
}

/**
 * A workspace's item: its row, and below it while expanded its level (an inert place always; a session, with things
 * on, its things).
 */
const WorkspaceItem = memo(function WorkspaceItem({
	row,
	model,
}: {
	readonly row: RailRow;
	readonly model: RailModel;
}) {
	const session = row.kind === "workspace" && row.workspaceKind === SessionWorkspace.name;
	return (
		<SideNavigation.Item data-coding-item={rowKey(row)} data-coding-item-of={session ? "session" : "place"}>
			<RailRowView model={model} row={row} />
			{row.kind === "workspace" ? <Below model={model} row={row} session={session} /> : null}
		</SideNavigation.Item>
	);
});

/** What shows below a workspace's row: its level while open (see `WorkspaceItem`), nothing while folded. */
function Below({
	row,
	session,
	model,
}: {
	readonly row: RailRow & { readonly kind: "workspace" };
	readonly session: boolean;
	readonly model: RailModel;
}) {
	const opening = model.state.useOpening(row.workspace);
	if (row.presence.kind === "inert")
		return (
			<div className={styles.nested}>
				<OwnLevel model={model} path={row.path} workspace={row.workspace} />
			</div>
		);
	if (!model.folds(row) || opening === "folded") return null;
	return (
		<div className={styles.nested}>
			{session ? (
				<SideNavigation.Root data-coding-level={row.workspace}>
					<SideNavigation.List>
						<LevelThingRows model={model} path={row.path} workspace={row.workspace} />
					</SideNavigation.List>
				</SideNavigation.Root>
			) : opening === "path" ? (
				<PathLevel model={model} row={row} />
			) : (
				<RowLevel model={model} row={row} />
			)}
		</div>
	);
}

/**
 * A level's things: here by group, then those from above (their groups) and the hidden ones, each behind a fold; a line
 * while they load or failed.
 */
function ThingRows({ things, model }: { readonly things: LevelThings; readonly model: RailModel }) {
	const { t } = useMessages(messages);
	const errorText = useErrorText();
	if (things.kind === "loading")
		return (
			<SideNavigation.Item>
				<Text className={styles.quiet}>{t("loadingThings")}</Text>
			</SideNavigation.Item>
		);
	if (things.kind === "failed")
		return (
			<SideNavigation.Item>
				<ErrorLine text={`${t("thingsFailed")} ${errorText(things.error)}`} />
			</SideNavigation.Item>
		);
	return (
		<>
			{things.here.map((group) => (
				<GroupItems group={group} key={group.group.key} model={model} />
			))}
			{things.aboveCount === 0 ? null : (
				<Fold fold="above" label={t("fromAboveCount", things.aboveCount)}>
					{things.above.map((group) => (
						<GroupItems folded="above" group={group} key={group.group.key} model={model} />
					))}
				</Fold>
			)}
			{things.hidden.length === 0 ? null : (
				<Fold fold="hidden" label={t("hiddenCount", things.hidden.length)}>
					{things.hidden.map((row) => (
						<ThingItem folded="hidden" key={row.thing} model={model} row={row} />
					))}
				</Fold>
			)}
		</>
	);
}

/**
 * A group of things: one thing its row; more a line like a place's (its kind's or heading's icon, its title, the
 * place's fold after it: `RowFold`) opening their rows below it, nested. `folded`: the fold the group sits behind (its rows marked with it).
 */
function GroupItems({
	group: { group, rows },
	model,
	folded,
}: {
	readonly group: ThingGroup;
	readonly model: RailModel;
	readonly folded?: "above";
}) {
	const [open, setOpen] = useState(false);
	const [only] = rows;
	// Keyed by its thing: another thing alone in the group is another item (no menu or dialog state of the first).
	if (rows.length === 1 && only !== undefined)
		return <ThingItem folded={folded} key={only.thing} model={model} row={only} />;
	return (
		<SideNavigation.Item data-coding-folded={folded} data-coding-group-item={group.key}>
			<FoldLine
				foldData={{ "data-coding-things-group": group.key }}
				greyed={folded !== undefined}
				Icon={group.icon}
				nameData={{ "data-coding-group-name": group.key }}
				onToggle={setOpen}
				open={open}
				title={group.title}
			/>
			{open ? (
				<div className={styles.nested}>
					<SideNavigation.Root>
						<SideNavigation.List>
							{rows.map((row) => (
								<ThingItem folded={folded} key={row.thing} model={model} row={row} />
							))}
						</SideNavigation.List>
					</SideNavigation.Root>
				</div>
			) : null}
		</SideNavigation.Item>
	);
}

/** A thing's item: its row (`folded`: the fold it sits behind). */
function ThingItem({
	row,
	model,
	folded,
}: {
	readonly row: ThingRow;
	readonly model: RailModel;
	readonly folded?: "above" | "hidden";
}) {
	return (
		<SideNavigation.Item data-coding-folded={folded} data-coding-item={row.thing}>
			<RailRowView model={model} row={row} />
		</SideNavigation.Item>
	);
}

/**
 * One fold, "<label> ▾" (a line like a place's, `FoldLine`), drawing `children` below it while open; `fold` names it
 * for tests (`data-coding-things-fold` on its fold button).
 */
function Fold({
	fold,
	label,
	children,
}: {
	readonly fold: "above" | "hidden";
	readonly label: string;
	readonly children: ReactNode;
}) {
	const [open, setOpen] = useState(false);
	return (
		<>
			<SideNavigation.Item>
				<FoldLine
					foldData={{ "data-coding-things-fold": fold }}
					greyed={false}
					nameData={{ "data-coding-things-fold-name": fold }}
					onToggle={setOpen}
					open={open}
					title={label}
				/>
			</SideNavigation.Item>
			{open ? children : null}
		</>
	);
}

/**
 * A line that folds rows below it, drawn as a place's line: its icon (if any) and title as the place's link would be
 * (greyed from above), pressed it folds (it opens nowhere), and the place's fold after it (`RowFold`).
 */
function FoldLine({
	title,
	Icon,
	open,
	onToggle,
	greyed,
	nameData,
	foldData,
}: {
	readonly title: string;
	readonly Icon?: ComponentType;
	readonly open: boolean;
	readonly onToggle: (open: boolean) => void;
	readonly greyed: boolean;
	readonly nameData: Readonly<Record<`data-${string}`, string>>;
	readonly foldData: Readonly<Record<`data-${string}`, string>>;
}) {
	const narrow = useNarrowViewport();
	return (
		<div className={styles.line}>
			<SideNavigation.Link
				aria-expanded={open}
				className={`${greyed ? styles.fromAbove : styles.link} ${styles.groupName}`}
				// No icon of its own: its icon's place kept empty, so its title lines up with the rows' names.
				iconStart={Icon === undefined ? <span /> : <Icon />}
				onClick={() => onToggle(!open)}
				onKeyDown={(event) => {
					if (event.key !== "Enter" && event.key !== " ") return;
					event.preventDefault();
					onToggle(!open);
				}}
				role="button"
				tabIndex={0}
				{...nameData}
			>
				<span className={styles.name}>{title}</span>
			</SideNavigation.Link>
			<RowFold data={foldData} name={title} narrow={narrow} onToggle={onToggle} open={open} />
			<span className={styles.fill} />
		</div>
	);
}
