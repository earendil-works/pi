// The coding plugin's own rail sections, Places and Archive (target §20, "The rail"): contributions to
// `CodingRailSections` like any plugin's, so another's section can stand between the two. Rows draw through
// `RailRowView`, so a replaced row look applies here too. The tree is plain recursion: each open level is a component
// holding what it draws, so a fold unmounts it and lets go of it; what opens below a row is nested one step (`Nested`:
// its rows indent by their own padding, so their fills span the rail's width). A level leaves out the reader's pinned
// sessions while the Pinned section shows them (`rail-pinned.tsx`). A level's things (things on) follow its places at
// its rows' indent (Pi's under its label, "Global"); an open place with nothing to show says so there (where its
// sessions all show in Pinned: how many). Every fold that is no place's (the root's Archive, a group of things, the
// inherited and the disabled things) is one `FoldLine`, which toggles; every fold is kept per person on this device
// (`rail-folds.ts`). `FoldLine` uses Elanor's Button on the rail's grid. The `SideNavigation` collapsible puts all it
// holds in one clamped label (no lead column for the icon, no count before the chevron) and its panel pads its top,
// insets its links by its own measure and animates its height, against the rows' grid and their 28 px nesting. The
// root's Archive is read only while open, as the app's list (its screen the app's, not the history entry's: switching
// sessions keeps what More loaded and opens no new list); its rows' Restore and Delete go through one hold per distinct
// place among the loaded rows, shared with the tree. An archived row can't be opened (nobody reaches an archived
// workspace), so a click on it restores it and opens it, as a pick in the menu's Restore session… does; where its place
// gives no Move, it is plain text.

import { Button, IconButton, SideNavigation, Text } from "@earendil-works/elanor-react";
import {
	type ArchivedRow,
	type ChildRow,
	type Context,
	thingsMessages,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	ArchiveIcon,
	DeleteIcon,
	ErrorLine,
	KeyboardArrowDownIcon,
	SubdirectoryArrowRightIcon,
	useAction,
	useArchived,
	useKindIcon,
	useLinks,
	useMessages,
	useNames,
	useNarrowViewport,
	useWorkspace,
	VisibilityOffIcon,
} from "@earendil-works/pi-roam/v1/web";
import { TimeAgo } from "@earendil-works/pi-roam/v1/web/sessions";
import {
	type ComponentType,
	type CSSProperties,
	createContext,
	memo,
	type ReactNode,
	useContext,
	useId,
	useMemo,
	useState,
} from "react";
import { type CodingRailRowExtension, type RailRow, RailRowView } from "./contract.web.ts";
import { messages } from "./messages.ts";
import styles from "./rail.module.css";
import { APP_SCREEN, useRailPins } from "./rail-data.tsx";
import { type RailFold, useRailFold } from "./rail-folds.ts";
import { LineEnd, MenuActions, useMenuState } from "./rail-menu.tsx";
import type {
	HeldLevel,
	LevelAnswer,
	LevelModel,
	LevelThings,
	Opening,
	RailDialog,
	RailModel,
	RowMenu,
	ThingGroup,
	ThingRow,
} from "./rail-model.ts";

/** The tree from the rail's root. */
export function PlacesSection({ root, model }: { readonly root: WorkspaceId; readonly model: RailModel }) {
	return (
		<nav data-coding-places={root}>
			<OwnLevel model={model} path={model.rootPath} workspace={root} />
		</nav>
	);
}

/** The root's Archive, below the tree. */
export function ArchiveSection({ root }: { readonly root: WorkspaceId }) {
	return <ArchiveFold root={root} />;
}

/** The root's Archive fold. */
const ARCHIVE: RailFold = { kind: "archive" };

/**
 * The root's Archive: a fold that opens the archived places and sessions below it in place, read only while open.
 * Memoized: toggling Things changes the rail model but shouldn't redraw every loaded Archive row.
 */
const ArchiveFold = memo(function ArchiveFold({ root }: { readonly root: WorkspaceId }) {
	const { t } = useMessages(messages);
	const [open, setOpen] = useRailFold(root, ARCHIVE);
	return (
		<div data-coding-archive={open ? "open" : "folded"}>
			<SideNavigation.Root>
				<SideNavigation.List>
					<SideNavigation.Item>
						<FoldLine
							data={{ "data-coding-archive-fold": "" }}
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
});

/** The archived workspaces below the root, the newest archived first, a page at a time (see the file's head). */
function ArchivedRows({ root }: { readonly root: WorkspaceId }) {
	const { t } = useMessages(messages);
	const nested = useNested();
	const archived = useArchived(root, APP_SCREEN);
	if (archived.kind === "loading") return null;
	// A note in the rows' place: one level in, where an archived row's name would start.
	if (archived.kind === "unavailable") return <ArchiveNote text={t("notAvailable")} />;
	if (archived.kind === "failed") return <ErrorLine text={archived.error} />;
	if (archived.rows.length === 0) return <ArchiveNote text={t("nothingArchived")} />;
	return (
		<SideNavigation.Root data-coding-archived={root} style={nested.style}>
			<SideNavigation.List>
				{archived.rows.map((row) => (
					<ArchivedItem key={row.workspace} root={root} row={row} />
				))}
				{archived.moreAfter ? <MoreItem more={archived.more} /> : null}
			</SideNavigation.List>
		</SideNavigation.Root>
	);
}

/** More for either paged list on the rail, with a refusal on the same line. */
export function MoreItem({ more }: { readonly more: (ctx: Context) => Promise<null> }) {
	const { t } = useMessages(messages);
	const action = useAction();
	return (
		<SideNavigation.Item>
			<Button className={styles.foldButton} hierarchy="tertiary" onClick={() => action.run(more)}>
				{t("more")}
			</Button>
			<ErrorLine text={action.error} />
		</SideNavigation.Item>
	);
}

/** A note below the Archive in its rows' place (nothing archived, not available); `EmptyNote` stands as it does. */
function ArchiveNote({ text }: { readonly text: string }) {
	return (
		<div style={useNested().style}>
			<Text className={styles.quiet} data-coding-archive-note="">
				{text}
			</Text>
		</div>
	);
}

/** An open place with no rows says why, where its rows would start. */
function EmptyNote({ inPinned }: { readonly inPinned: number }) {
	const { t } = useMessages(messages);
	const marker = inPinned > 0 ? { "data-coding-pinned-note": "" } : { "data-coding-empty-note": "" };
	return (
		<Text className={styles.quiet} {...marker}>
			{inPinned > 0 ? t("inPinned", inPinned) : t("nothingHere")}
		</Text>
	);
}

/** What an archived row reads of its place: its name. */
const INFO = ["info"] as const;

/**
 * An archived row, on a live row's grid: its kind's icon (a session's none: it starts with its name), its name, "in
 * <place>" below the root, and how long ago it was archived at its end. Where its place gives Move: a click on the
 * line restores it and opens it, its menu (Restore, Delete), and on a desktop Delete beside ⋯, in the time's place while
 * the line is hovered or focused; a refusal below the line.
 */
function ArchivedItem({ row, root }: { readonly row: ArchivedRow; readonly root: WorkspaceId }) {
	const { t } = useMessages(messages);
	const names = useNames();
	const kindIcon = useKindIcon();
	const narrow = useNarrowViewport();
	const state = useMenuState();
	const links = useLinks();
	const place = useWorkspace(row.parent, INFO);
	const held = place.kind === "ready" ? place.held : undefined;
	const action = useAction(held);
	const info = held?.data.info;
	const move = held?.can.move;
	const Icon = kindIcon(row.kind);
	const kind = names.kind(row.kind);
	// A session starts with its name, as a live session's row does.
	const lead =
		row.kind === SessionWorkspace.name ? null : (
			<span className={styles.lead}>
				<Icon />
			</span>
		);
	const text = (
		<>
			<span className={styles.archivedName} data-coding-archived-name="">
				{row.name}
			</span>
			{row.parent === root || info === undefined ? null : (
				<span className={styles.archivedPlace} data-coding-archived-in={row.parent}>
					{t("archivedIn", names.place(info.kind, info.name))}
				</span>
			)}
		</>
	);
	const time = <TimeAgo at={row.archivedAt} data-coding-archived-at="" />;
	if (move === undefined)
		return (
			<SideNavigation.Item data-coding-archived-row={row.workspace}>
				<div className={styles.line}>
					{lead}
					<span className={styles.archivedText}>{text}</span>
					<LineEnd words={time} />
				</div>
			</SideNavigation.Item>
		);
	const restore = (ctx: Context) => move.archiveWorkspace({ workspace: row.workspace, archived: false }, ctx);
	const restoreAndOpen = async (ctx: Context) => {
		await restore(ctx);
		links.open({ kind: "workspace", workspace: row.workspace });
	};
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
				run: restore,
			},
		],
		end: [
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
				controls={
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
				}
				end={time}
				head={{ Icon, line: kind === row.name ? null : kind, note: null }}
				menu={menu}
				name={row.name}
				narrow={narrow}
				state={state}
			>
				{lead}
				<Button
					aria-description={t("restoreAndOpen")}
					className={`${styles.archivedText} ${styles.restoreLine}`}
					data-coding-restore-line={row.workspace}
					hierarchy="tertiary"
					onClick={() => action.run(restoreAndOpen)}
				>
					{text}
				</Button>
			</MenuActions>
			<ErrorLine text={action.error} />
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

type PlaceLevelProps = {
	readonly row: RailRow & { readonly kind: "workspace" };
	readonly model: RailModel;
};

/**
 * Keep the reader that opened the level until it folds. If the address reaches a manually expanded place, switching
 * readers would remount its rows and lose the rename started by the same double click.
 */
function OpenLevel({ opening, row, model }: PlaceLevelProps & { readonly opening: Exclude<Opening, "folded"> }) {
	const [openedBy] = useState(opening);
	return openedBy === "path" ? <PathLevel model={model} row={row} /> : <RowLevel model={model} row={row} />;
}

/** An open present place the person opened: its row holds its `Workspace` already; this watches its children. */
function RowLevel({ row, model }: PlaceLevelProps) {
	return <LevelOf answer={model.source.useRowLevel(row.workspace, row.path)} model={model} />;
}

/** An open present place the address's path opened: its children read, so its first answer carries them. */
function PathLevel({ row, model }: PlaceLevelProps) {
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
			return <TreeLevel level={answer.value} model={model} />;
	}
}

/**
 * The tree holds the full list too, so it sees a pinned session's facts. Keep the visible children by identity:
 * a change to a row the level doesn't show must not draw it or sort its rows again.
 */
function TreeLevel({ level, model }: { readonly level: HeldLevel; readonly model: RailModel }) {
	const pins = useRailPins();
	const { children: all, path, present } = level;
	const visible = useMemo(
		() => (pins?.size ? all?.filter((row) => row.kind !== SessionWorkspace.name || !pins.has(row.workspace)) : all),
		[all, pins],
	);
	const [kept, setKept] = useState<readonly ChildRow[] | undefined>(visible);
	const same =
		visible === kept ||
		(visible !== undefined && kept?.length === visible.length && visible.every((child, i) => child === kept[i]));
	if (!same) setKept(visible);
	const children = same ? kept : visible;
	const held = useMemo(() => ({ path, present, children }), [path, present, children]);
	const inPinned = (all?.length ?? 0) - (children?.length ?? 0);
	return <LevelView held={held} inPinned={inPinned} model={model} />;
}

/**
 * The rows of a held level (see the file's head): a present level's content first (unless the rail shows no things),
 * its sessions, its places, then a present level's foot (`LevelFoot`, or its empty note alone with no things shown).
 * One tree whether the level is present or not, so a level turning inert keeps its rows mounted. Rendered again only
 * for its own level's change.
 */
const LevelView = memo(function LevelView({
	held,
	inPinned,
	model,
}: {
	readonly held: HeldLevel;
	readonly inPinned: number;
	readonly model: RailModel;
}) {
	const level = model.level(held);
	const item = (row: RailRow) => <WorkspaceRow key={rowKey(row)} model={model} row={row} />;
	const things = held.present && model.thingsShown !== "none";
	return (
		<SideNavigation.Root className={styles.level} data-coding-level={level.workspace}>
			<SideNavigation.List>
				{things ? <ContentItems held={held} model={model} /> : null}
				{level.sessions.map(item)}
				{level.places.map(item)}
			</SideNavigation.List>
			{things ? (
				<LevelFoot held={held} inPinned={inPinned} level={level} model={model} />
			) : held.present ? (
				emptyNote(held, level, model, inPinned, 0)
			) : null}
		</SideNavigation.Root>
	);
});

/**
 * A present level's things as the model groups them from what the level source holds (its listing, the kinds' data):
 * held while the rail shows things, its content too; its items share the one hold.
 */
function useLevelThings(held: HeldLevel, model: RailModel): LevelThings {
	const workspace = held.path.at(-1)!;
	return model.things(workspace, held.path, model.source.useThings(workspace), model.source.useGrouping());
}

/** A present level's content (things of a kind with a view of its own), at the top of its rows. */
function ContentItems({ held, model }: { readonly held: HeldLevel; readonly model: RailModel }) {
	const things = useLevelThings(held, model);
	if (things.kind !== "ready") return null;
	return things.content.map((row) => <ThingItem key={row.thing} model={model} row={row} />);
}

/**
 * A present level's foot while the rail shows things: with all of them its other things; a place below the root with
 * nothing to show its `EmptyNote` (only where it has no things shown either).
 */
function LevelFoot({
	held,
	level,
	inPinned,
	model,
}: {
	readonly held: HeldLevel;
	readonly level: LevelModel;
	readonly inPinned: number;
	readonly model: RailModel;
}) {
	const things = useLevelThings(held, model);
	const none = emptyNote(held, level, model, inPinned, things.kind === "ready" ? things.content.length : 0);
	if (model.thingsShown !== "all") return none;
	return <LevelThingsGroup level={level.workspace} model={model} none={none} path={held.path} things={things} />;
}

/**
 * The note of a present place below the root with nothing to show: no sessions, places or `content` (children not
 * read yet are no answer); else nothing.
 */
function emptyNote(held: HeldLevel, level: LevelModel, model: RailModel, inPinned: number, content: number): ReactNode {
	const empty =
		held.children !== undefined &&
		level.workspace !== model.root &&
		level.sessions.length + level.places.length + content === 0;
	return empty ? <EmptyNote inPinned={inPinned} /> : null;
}

/**
 * An open level's things but its content (things on), after its places, at its rows' indent: at the root a group
 * under its label ("Global"), below it a group with no label shown (its indent says whose they are; "Things" names it
 * to assistive technology); `none` where the level has none (an empty place's note, else nothing).
 */
function LevelThingsGroup({
	level,
	path,
	things,
	model,
	none,
}: {
	readonly level: WorkspaceId;
	readonly path: readonly WorkspaceId[];
	readonly things: LevelThings;
	readonly model: RailModel;
	readonly none: ReactNode;
}) {
	const { t } = useMessages(messages);
	const root = useMessages(thingsMessages).t("root");
	const label = useId();
	if (things.kind === "ready" && things.here.length + things.aboveCount + things.hidden.length === 0) return none;
	const atRoot = path.length === 1;
	return (
		<SideNavigation.Group
			aria-label={atRoot ? undefined : t("things")}
			aria-labelledby={atRoot ? label : undefined}
			className={styles.things}
			role="group"
		>
			{atRoot ? (
				<SideNavigation.GroupLabel className={styles.groupLabel} data-coding-things-label="" id={label}>
					{/* Pi, the top of every path: its one word (names.md, "The root on the page"). */}
					{root}
				</SideNavigation.GroupLabel>
			) : null}
			<SideNavigation.List>
				<ThingRows level={level} model={model} things={things} />
			</SideNavigation.List>
		</SideNavigation.Group>
	);
}

/** A row's key: its workspace's or its thing's id. */
function rowKey(row: RailRow): string {
	return row.kind === "workspace" ? row.workspace : row.thing;
}

/**
 * A workspace row in a level: the rows the model's matching row extensions draw above it (at its own depth), then
 * the row itself and the rows they draw below it (nested, in `WorkspaceItem`).
 */
function WorkspaceRow({ row, model }: { readonly row: RailRow; readonly model: RailModel }) {
	const before = model.extensionsOf(row).filter((extension) => extension.before !== undefined);
	return (
		<>
			{before.length === 0 ? null : <RowBeforeExtensions extensions={before} model={model} row={row} />}
			<WorkspaceItem model={model} row={row} />
		</>
	);
}

/** The `before` components of `extensions`, with whether the row is the active one. */
function RowBeforeExtensions({
	row,
	model,
	extensions,
}: {
	readonly row: RailRow;
	readonly model: RailModel;
	readonly extensions: readonly CodingRailRowExtension[];
}) {
	const active = model.state.useSelected(row);
	return (
		<>
			{extensions.map(({ id, before: Before }) =>
				Before === undefined ? null : <Before active={active} key={id} model={model} row={row} />,
			)}
		</>
	);
}

/**
 * The `after` components of `extensions`, nested one level below the row (the row's children depth) in a list of
 * their own, with whether the row is the active one.
 */
function RowAfterExtensions({
	row,
	model,
	extensions,
}: {
	readonly row: RailRow;
	readonly model: RailModel;
	readonly extensions: readonly CodingRailRowExtension[];
}) {
	const active = model.state.useSelected(row);
	return (
		<Nested>
			<SideNavigation.Root className={styles.level} data-coding-row-after={rowKey(row)}>
				<SideNavigation.List>
					{extensions.map(({ id, after: After }) =>
						After === undefined ? null : <After active={active} key={id} model={model} row={row} />,
					)}
				</SideNavigation.List>
			</SideNavigation.Root>
		</Nested>
	);
}

/**
 * A workspace's item: its row, below it the extensions' rows nested (or its level: a present place's while open, an
 * inert place's always; a session's own things while open with things on).
 */
const WorkspaceItem = memo(function WorkspaceItem({
	row,
	model,
}: {
	readonly row: RailRow;
	readonly model: RailModel;
}) {
	const session = row.kind === "workspace" && row.workspaceKind === SessionWorkspace.name;
	const after = model.extensionsOf(row).filter((extension) => extension.after !== undefined);
	return (
		<SideNavigation.Item data-coding-item={rowKey(row)} data-coding-item-of={session ? "session" : "place"}>
			<RailRowView model={model} row={row} />
			{after.length === 0 ? null : <RowAfterExtensions extensions={after} model={model} row={row} />}
			{row.kind === "workspace" ? <Below model={model} row={row} /> : null}
		</SideNavigation.Item>
	);
});

/** What shows below a workspace's row: its level while open (see `WorkspaceItem`), nothing while folded. */
function Below({ row, model }: PlaceLevelProps) {
	const opening = model.state.useOpening(row.workspace);
	if (row.presence.kind === "inert")
		return (
			<Nested>
				<OwnLevel model={model} path={row.path} workspace={row.workspace} />
			</Nested>
		);
	if (!model.folds(row) || opening === "folded") return null;
	return (
		<Nested>
			{row.workspaceKind === SessionWorkspace.name ? (
				<SessionThingsLevel model={model} row={row} />
			) : (
				<OpenLevel model={model} opening={opening} row={row} />
			)}
		</Nested>
	);
}

/**
 * An open session's own things (things on), by group as a place's, from its listing held while it is open; an empty
 * session says so where a thing's name would start, quieter than a row, so it never reads as a session.
 */
function SessionThingsLevel({ row, model }: PlaceLevelProps) {
	const { t } = useMessages(messages);
	const things = model.sessionThings(
		row.workspace,
		row.path,
		model.source.useThings(row.workspace),
		model.source.useGrouping(),
	);
	if (things.kind === "ready" && things.content.length + things.here.length === 0)
		return (
			<Text className={`${styles.quiet} ${styles.sessionNote}`} data-coding-empty-note="">
				{t("noThings")}
			</Text>
		);
	return (
		<SideNavigation.Root className={styles.level} data-coding-level={row.workspace}>
			<SideNavigation.List>
				{things.kind === "ready"
					? things.content.map((each) => <ThingItem key={each.thing} model={model} row={each} />)
					: null}
				<ThingRows level={row.workspace} model={model} things={things} />
			</SideNavigation.List>
		</SideNavigation.Root>
	);
}

/** How many levels in a block of the rail stands (0: the root's rows), each `Nested` block one more. */
const Depth = createContext(0);

/**
 * One level below the block it stands in: its depth for the rows inside it, also as `--rail-depth` for the CSS. A row
 * indents by its own padding (rail.module.css `.line`), not by its block's, so its fill spans the rail's whole width at
 * every depth.
 */
function useNested(): { readonly depth: number; readonly style: CSSProperties } {
	const depth = useContext(Depth) + 1;
	// A custom property: React sets it as given; CSSProperties has no field for it.
	return { depth, style: { "--rail-depth": depth } as CSSProperties };
}

/** What opens below a row, one level in (see `useNested`). */
function Nested({ children }: { readonly children: ReactNode }) {
	const { depth, style } = useNested();
	return (
		<div style={style}>
			<Depth value={depth}>{children}</Depth>
		</div>
	);
}

/**
 * A level's things: here by group, then those inherited and the disabled ones, each behind a fold; a line while they
 * load or failed.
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
				<Fold count={things.aboveCount} fold="above" level={level} model={model}>
					{things.above.map((group) => (
						<GroupItems folded="above" group={group} key={group.group.key} level={level} model={model} />
					))}
				</Fold>
			)}
			{things.hidden.length === 0 ? null : (
				<Fold count={things.hidden.length} fold="hidden" level={level} model={model}>
					{things.hidden.map((row) => (
						<ThingItem folded="hidden" key={row.thing} model={model} row={row} />
					))}
				</Fold>
			)}
		</>
	);
}

/**
 * A group of things: one thing its row; more a fold line (its kind's or heading's icon, its title, its count) opening
 * their rows below it, nested. `level`: the level listing it; `folded`: the fold the group sits behind (its rows
 * marked with it).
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
				count={rows.length}
				data={{ "data-coding-things-group": group.key }}
				Icon={group.icon}
				nameData={{ "data-coding-group-name": group.key }}
				onToggle={setOpen}
				open={open}
				title={group.title}
			/>
			{open ? (
				<Nested>
					<SideNavigation.List>
						{rows.map((row) => (
							<ThingItem folded={folded} key={row.thing} model={model} row={row} />
						))}
					</SideNavigation.List>
				</Nested>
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
 * One fold of level `level`'s things, a fold line ("Inherited", "Disabled", with their count), drawing `children` below
 * it, nested, while open, all of it muted (rail.module.css `.muted`); `fold` names it, its icon and its title, also
 * for tests (`data-coding-things-fold` on its line).
 */
function Fold({
	fold,
	level,
	count,
	model,
	children,
}: {
	readonly fold: keyof typeof FOLDS;
	readonly level: WorkspaceId;
	readonly count: number;
	readonly model: RailModel;
	readonly children: ReactNode;
}) {
	const { t } = useMessages(messages);
	const { Icon, title } = FOLDS[fold];
	const [open, setOpen] = useRailFold(model.root, { kind: fold, level });
	return (
		<SideNavigation.Item className={styles.muted}>
			<FoldLine
				count={count}
				data={{ "data-coding-things-fold": fold }}
				Icon={Icon}
				nameData={{ "data-coding-things-fold-name": fold }}
				onToggle={setOpen}
				open={open}
				title={t(title)}
			/>
			{open ? (
				<Nested>
					<SideNavigation.List>{children}</SideNavigation.List>
				</Nested>
			) : null}
		</SideNavigation.Item>
	);
}

/** The folds of a level's things: the inherited ones, the disabled ones. */
const FOLDS = {
	above: { Icon: SubdirectoryArrowRightIcon, title: "fromAbove" },
	hidden: { Icon: VisibilityOffIcon, title: "disabled" },
} as const;

/**
 * A line that folds rows below it, on the rows' grid: its icon and title, its count (if any) and a caret (› folded, ⌄
 * open) at its end. The whole line is one button: it opens nowhere. `data` marks the button, `nameData` its title.
 */
function FoldLine({
	title,
	Icon,
	count,
	open,
	onToggle,
	data,
	nameData,
}: {
	readonly title: string;
	readonly Icon: ComponentType;
	readonly count?: number;
	readonly open: boolean;
	readonly onToggle: (open: boolean) => void;
	readonly data: Readonly<Record<`data-${string}`, string>>;
	readonly nameData: Readonly<Record<`data-${string}`, string>>;
}) {
	return (
		<Button
			aria-expanded={open}
			className={`${styles.line} ${styles.foldLine}`}
			hierarchy="tertiary"
			onClick={() => onToggle(!open)}
			{...data}
		>
			<span className={styles.lead}>
				<Icon />
			</span>
			<span className={styles.name} {...nameData}>
				{title}
			</span>
			<span className={styles.foldEnd}>
				{count === undefined ? null : <span className={styles.meta}>{count}</span>}
				<span aria-hidden className={styles.chevron}>
					<KeyboardArrowDownIcon />
				</span>
			</span>
		</Button>
	);
}
