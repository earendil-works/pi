// The coding plugin's own rail section, Places (target §20, "The rail"): a contribution to `CodingRailSections` like
// any plugin's. Rows draw through `RailRowView`, so a replaced row look applies here too.
// The tree is plain recursion: each open level is a component holding what it draws, so a fold unmounts it and lets go
// of it. Every fold that is no place's (the root's Archive, a level's things) is one
// `FoldLine`, which toggles; every fold is kept per person on this device (`rail-folds.ts`). The root's Archive is read only while open, as the app's list (its screen the app's, not
// the history entry's: switching sessions keeps what More loaded and opens no new list); its rows' Restore and Delete
// go through one hold per distinct place among the loaded rows, shared with the tree.

import { Button, IconButton, SideNavigation, Text } from "@earendil-works/elanor-react";
import type { ArchivedRow, WorkspaceId } from "@earendil-works/p4/v1";
import { SessionWorkspace } from "@earendil-works/p4/v1/sessions";
import {
	ArchiveIcon,
	DeleteIcon,
	ErrorLine,
	useAction,
	useArchived,
	useKindIcon,
	useMessages,
	useNames,
	useNarrowViewport,
	useWorkspace,
} from "@earendil-works/p4/v1/web";
import { TimeAgo } from "@earendil-works/p4/v1/web/sessions";
import { type ComponentType, memo, type ReactNode } from "react";
import { type RailRow, RailRowView } from "./contract.web.ts";
import { messages } from "./messages.ts";
import { CodingApp } from "./plugin.ts";
import styles from "./rail.module.css";
import { type RailFold, useRailFold } from "./rail-folds.ts";
import { MenuActions, useMenuState } from "./rail-menu.tsx";
import type {
	HeldLevel,
	LevelAnswer,
	LevelThings,
	RailDialog,
	RailModel,
	RowMenu,
	ThingGroup,
	ThingRow,
} from "./rail-model.ts";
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

/** The root's Archive fold. */
const ARCHIVE: RailFold = { kind: "archive" };

/** The root's Archive: a fold that opens the archived places and sessions below it in place, read only while open. */
function ArchiveFold({ root }: { readonly root: WorkspaceId }) {
	const { t } = useMessages(messages);
	const [open, setOpen] = useRailFold(root, ARCHIVE);
	return (
		<div data-coding-archive={open ? "open" : "folded"}>
			<SideNavigation.Root>
				<SideNavigation.List>
					<SideNavigation.Item>
						<FoldLine
							foldData={{ "data-coding-archive-fold": "" }}
							greyed={false}
							Icon={ArchiveIcon}
							nameData={{ "data-coding-archive-name": "" }}
							onToggle={setOpen}
							open={open}
							title={t("archive")}
						/>
					</SideNavigation.Item>
				</SideNavigation.List>
			</SideNavigation.Root>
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
	if (archived.kind === "unavailable") return <Text className={styles.quiet}>{t("notAvailable")}</Text>;
	if (archived.kind === "failed") return <ErrorLine text={archived.error} />;
	if (archived.rows.length === 0) return <Text className={styles.quiet}>{t("nothingArchived")}</Text>;
	return (
		<SideNavigation.Root className={styles.nested} data-coding-archived={root}>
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
 * An archived row, drawn as a live row is: its kind's icon (none for a session), its name, "in <place>" below the
 * root, and how long ago it was archived. Where its place gives Move: its menu (Restore, Delete), and on a desktop
 * Delete on the line too, in the time's place while the line is hovered or focused.
 */
function ArchivedItem({ row, root }: { readonly row: ArchivedRow; readonly root: WorkspaceId }) {
	const { t } = useMessages(messages);
	const names = useNames();
	const kindIcon = useKindIcon();
	const narrow = useNarrowViewport();
	const state = useMenuState();
	const place = useWorkspace(row.parent, INFO);
	const held = place.kind === "ready" ? place.held : undefined;
	const info = held?.data.info;
	const move = held?.can.move;
	const Icon = kindIcon(row.kind);
	const kind = names.kind(row.kind);
	const line = (
		<span className={styles.archived}>
			{/* A session's icon place is empty, as a live session's at rest. */}
			<span className={styles.archivedIcon}>{row.kind === SessionWorkspace.name ? null : <Icon />}</span>
			<span className={styles.archivedText}>
				<span className={styles.archivedName} data-coding-archived-name="">
					{row.name}
				</span>
				{row.parent === root || info === undefined ? null : (
					<span className={styles.archivedPlace} data-coding-archived-in={row.parent}>
						{t("archivedIn", names.place(info.kind, info.name))}
					</span>
				)}
			</span>
		</span>
	);
	const time = <TimeAgo at={row.archivedAt} className={styles.from} data-coding-archived-at="" />;
	if (move === undefined)
		return (
			<SideNavigation.Item data-coding-archived-row={row.workspace}>
				<div className={styles.line}>
					{line}
					{time}
				</div>
			</SideNavigation.Item>
		);
	const remove: RailDialog = {
		kind: "remove",
		name: row.name,
		removing: "workspace",
		remove: (ctx) => move.removeWorkspace({ workspace: row.workspace }, ctx),
	};
	const menu: RowMenu = {
		kind: "ready",
		items: [
			{
				id: "pi.coding.restore",
				title: messages.message("restore"),
				icon: "restore",
				danger: false,
				kind: "run",
				run: (ctx) => move.archiveWorkspace({ workspace: row.workspace, archived: false }, ctx),
			},
			{
				id: "pi.coding.remove",
				title: messages.message("remove"),
				icon: "remove",
				danger: true,
				kind: "dialog",
				dialog: remove,
			},
		],
	};
	return (
		<SideNavigation.Item data-coding-archived-row={row.workspace}>
			<MenuActions
				head={{ Icon, line: kind === row.name ? null : kind }}
				menu={menu}
				name={row.name}
				narrow={narrow}
				state={state}
			>
				{line}
				{narrow ? (
					time
				) : (
					<span className={styles.archivedEnd}>
						{time}
						<IconButton
							aria-label={t("deleteArchived", row.name)}
							className={styles.danger}
							data-coding-delete-archived={row.workspace}
							density="compact"
							hierarchy="tertiary"
							onClick={() => state.setDialog(remove)}
						>
							<DeleteIcon />
						</IconButton>
					</span>
				)}
			</MenuActions>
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
	const level = model.level(held);
	const item = (row: RailRow) => <WorkspaceItem key={rowKey(row)} model={model} row={row} />;
	return (
		<SideNavigation.Root data-coding-level={level.workspace}>
			<SideNavigation.List>
				{level.sessions.map(item)}
				{level.places.map(item)}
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
	return <ThingRows level={workspace} model={model} things={model.things(workspace, path, listed, grouping)} />;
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
function ThingRows({
	level,
	things,
	model,
}: {
	readonly level: WorkspaceId;
	readonly things: LevelThings;
	readonly model: RailModel;
}) {
	const { t } = useMessages(messages);
	if (things.kind === "loading")
		return (
			<SideNavigation.Item>
				<Text className={styles.quiet}>{t("loadingThings")}</Text>
			</SideNavigation.Item>
		);
	if (things.kind === "failed")
		return (
			<SideNavigation.Item>
				<ErrorLine text={`${t("thingsFailed")} ${things.error}`} />
			</SideNavigation.Item>
		);
	return (
		<>
			{things.here.map((group) => (
				<GroupItems group={group} key={group.group.key} level={level} model={model} />
			))}
			{things.aboveCount === 0 ? null : (
				<Fold fold="above" label={t("fromAboveCount", things.aboveCount)} level={level} model={model}>
					{things.above.map((group) => (
						<GroupItems folded="above" group={group} key={group.group.key} level={level} model={model} />
					))}
				</Fold>
			)}
			{things.hidden.length === 0 ? null : (
				<Fold fold="hidden" label={t("hiddenCount", things.hidden.length)} level={level} model={model}>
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
 * place's fold after it: `RowFold`) opening their rows below it, nested. `level`: the level listing it; `folded`: the
 * fold the group sits behind (its rows marked with it).
 */
function GroupItems({
	group: { group, rows },
	level,
	model,
	folded,
}: {
	readonly group: ThingGroup;
	readonly level: WorkspaceId;
	readonly model: RailModel;
	readonly folded?: "above";
}) {
	const [open, setOpen] = useRailFold(model.root, {
		kind: "group",
		level,
		among: folded ?? "here",
		group: group.key,
	});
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
 * One fold of level `level`'s things, "<label> ▾" (a line like a place's, `FoldLine`), drawing `children` below it
 * while open; `fold` names it, also for tests (`data-coding-things-fold` on its fold button).
 */
function Fold({
	fold,
	level,
	label,
	model,
	children,
}: {
	readonly fold: "above" | "hidden";
	readonly level: WorkspaceId;
	readonly label: string;
	readonly model: RailModel;
	readonly children: ReactNode;
}) {
	const [open, setOpen] = useRailFold(model.root, { kind: fold, level });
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
