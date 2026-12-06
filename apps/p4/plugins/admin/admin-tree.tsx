// Super Admin's tree (target §21, "Super Admin"): Pi at the top as the reader sees it (present for the owner, inert for
// everyone else, its `children` then only the branches toward the reader's presence), one component per node whose
// hooks are the tree's whole data. An open node watches its `children` (expansion is page state; a closed node holds
// nothing) and lists, each whole and live and sorted by name on the page, no counts anywhere: the workspaces right
// below, the Archived fold (`useArchived`, paged, read only while open; Restore and Delete only), the things here (for
// a Hide, Link or Manage ticks holder the management listing, bare rows marked) with those from above folded under From
// above, and the People fold (target §14's order: named parties, then unnamed agents, hidden ones last; hidden and
// owners marked).
// Inert nodes are named, open toward presence, and offer no actions and no tab. Fixed things carry a lock. The nodes
// the address opens (its path, the focused tab's path) are opened, the focused tab's row highlighted, and the fold
// holding it opened. A node reads the focus through `useAdminMark`, so a tab switch renders again only the rows whose
// mark changed, and each list is sorted once per change of its rows. A session's row carries its status mark
// (`SessionMark` over `markOf`), the component taken once per list. On a desktop it is a nested tree; on a phone one
// level per address (`TreeLevel`, a screen of its own), a workspace's first row opening its tab, its groups folded
// within the level. On a desktop a workspace node is dragged onto another to move it (`useWorkspaceDrag` and
// `useMoveDrop` once at the tree's root, their notice or dialog and refusal at the top of the tree; a node is a source
// where its parent grants Link, a target where it is present, marked refused without Link there, opened when hovered);
// a phone drags nothing, its sheet has Move to. The rows are a stand-in built from Elanor's buttons: Elanor's file tree
// takes the whole tree as data, which per-node holds can't give.

import { Button, Chip, IconButton, Stack, Text, Tooltip } from "@earendil-works/elanor-react";
import {
	type ArchivedRow,
	type ChildRow,
	type KindName,
	type Party,
	type PartyRow,
	type Reference,
	SessionWorkspace,
	ThingKindsView,
	type ThingListRow,
	type Workspace,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/p4/v1";
import {
	ArrowBackIcon,
	ChevronRightIcon,
	compareNames,
	ExpandMoreIcon,
	FromLabel,
	LockIcon,
	SessionMark,
	type SessionMarkProps,
	type Target,
	type ThingHold,
	useAction,
	useArchived,
	useComponent,
	useHeld,
	useManagedThings,
	useMessages,
	useMoveDrop,
	usePageState,
	usePeople,
	useThings,
	useWatch,
	useWorkspace,
	useWorkspaceDrag,
	type ViewRoute,
} from "@earendil-works/p4/v1/web";
import { type ComponentType, memo, type ReactNode, useEffect, useMemo, useState } from "react";
import styles from "./admin.module.css";
import {
	type KindTicks,
	useArchivedActions,
	useThingActions,
	useWorkspaceActions,
	WithActions,
} from "./admin-actions.tsx";
import { AdminDrag, useAdmin, useAdminDrag, useAdminMark } from "./admin-context.ts";
import { type AdminPiece, paneOf } from "./admin-route.ts";
import { messages } from "./messages.ts";
import { NotAvailable } from "./not-available.tsx";
import { adminPlugin } from "./plugin.ts";

/** A hold that lists its workspace's level: `children` comes with its first answer. */
const LEVEL = { follow: ["children"] } as const;

/**
 * The desktop's tree: the notice line (with a drop's notice or dialog and its refusal), the owner's Plugins node, then
 * Pi and what the reader opens below it, its workspace nodes dragged onto each other to move them.
 */
export const AdminTree = memo(function AdminTree() {
	const { t } = useMessages(messages);
	const admin = useAdmin();
	// Pi starts open: its hold names its level, so the first answer carries it.
	const held = useWorkspace(undefined, LEVEL);
	const info = useWatch(held.kind === "ready" ? held.ref.info : undefined);
	const moves = useMoveDrop();
	const drag = useWorkspaceDrag((item, target) => moves.drop({ ...item, to: target.workspace, toName: target.name }));
	// Pi's path, kept while its id is: every node's below is made from it.
	const pi = info?.workspace;
	const path = useMemo(() => (pi === undefined ? undefined : [pi]), [pi]);
	return (
		<nav aria-label={t("tree")} className={styles.tree} data-admin-tree="">
			<Notice />
			{moves.view}
			{moves.error === undefined ? null : (
				<Text className={styles.notice} data-admin-move-error="" role="alert">
					{moves.error}
				</Text>
			)}
			{admin.owner ? <PluginsNode /> : null}
			{info === undefined || path === undefined ? null : (
				<AdminDrag value={drag}>
					<Node
						workspace={info.workspace}
						name={info.name}
						kind={info.kind}
						path={path}
						present={info.present}
						held={held}
						parent={undefined}
						root
					/>
				</AdminDrag>
			)}
		</nav>
	);
});

/**
 * The phone's tree level of `workspace` (Pi when `undefined`), a screen of its own: its first row opens its tab, its
 * workspaces right below go a level down (a history step), its groups fold within the level. A level the reader may
 * no longer open (archived, revoked) says "Not available" and keeps its entry.
 */
export function TreeLevel({
	workspace,
	route,
}: {
	readonly workspace: WorkspaceId | undefined;
	readonly route: ViewRoute<AdminPiece>;
}) {
	const admin = useAdmin();
	// A level always lists its workspaces right below: its hold names them.
	const held = useWorkspace(workspace, LEVEL);
	const ref = held.kind === "ready" ? held.ref : undefined;
	const info = useWatch(ref?.info);
	if (held.kind === "denied") return <NotAvailable />;
	if (ref === undefined || info === undefined) return null;
	const present = info.present;
	const onLevel = (level: WorkspaceId) => route.go({ kind: "level", workspace: level });
	const head = (parent: Reference<typeof Workspace> | undefined) => (
		<LevelHead
			workspace={info.workspace}
			name={info.name}
			ws={ref}
			parent={parent}
			present={present}
			upTo={info.parent}
			onLevel={onLevel}
		/>
	);
	return (
		<nav className={styles.level} data-admin-level={info.workspace}>
			<Notice />
			{admin.owner && info.parent === null ? <PluginsNode /> : null}
			{info.parent === null ? head(undefined) : <HeldParent parent={info.parent}>{head}</HeldParent>}
			<WorkspaceContent
				workspace={info.workspace}
				ws={ref}
				present={present}
				child={(row, mark) => (
					<LevelChild key={row.workspace} row={row} parent={ref} mark={mark} onLevel={onLevel} />
				)}
			/>
		</nav>
	);
}

/** Holds workspace `parent` and renders `children` with its reference (`undefined` while it loads or is denied). */
function HeldParent({
	parent,
	children,
}: {
	readonly parent: WorkspaceId;
	readonly children: (ref: Reference<typeof Workspace> | undefined) => ReactNode;
}) {
	const held = useWorkspace(parent);
	return children(held.kind === "ready" ? held.ref : undefined);
}

/** The line at the top of the tree: an action's answer or refusal, as the server words it. */
function Notice() {
	const notice = useAdminMark((marks) => marks.notice);
	return notice === undefined ? null : (
		<Text className={styles.notice} data-admin-notice="" role="status">
			{notice}
		</Text>
	);
}

/** The owner's Plugins node: opens the Plugins tab. */
function PluginsNode() {
	const { t } = useMessages(messages);
	const admin = useAdmin();
	const focused = useAdminMark((marks) => marks.focused === "plugins");
	return (
		<div className={styles.row}>
			<Button
				{...rowButton(admin.narrow)}
				data-admin-focused={focused ? "" : undefined}
				data-admin-plugins-node=""
				hierarchy="tertiary"
				onClick={() => admin.open({ kind: "plugins" })}
			>
				{t("plugins")}
			</Button>
		</div>
	);
}

/**
 * A workspace node of the desktop's tree: its row (a toggle; its name opening its tab where present, else toggling;
 * its actions; its drag props), and while open what it lists. `name` and `present` are its row's until its own hold
 * answers; `kind` its workspace kind, `path` the ids from Pi down to it; `held` is its own reference, `parent` its
 * parent's (Pi has none, and starts open: `root`).
 */
function Node({
	workspace,
	name,
	kind,
	path,
	present: rowPresent,
	held,
	parent,
	root,
	mark,
}: {
	readonly workspace: WorkspaceId;
	readonly name: string;
	readonly kind: KindName;
	readonly path: readonly WorkspaceId[];
	readonly present: boolean;
	readonly held: ThingHold<typeof Workspace>;
	readonly parent: Reference<typeof Workspace> | undefined;
	readonly root: boolean;
	/** A session's status mark, drawn after its name (none for other workspaces). */
	readonly mark?: ReactNode;
}) {
	const { t } = useMessages(messages);
	const admin = useAdmin();
	const ref = held.kind === "ready" ? held.ref : undefined;
	const info = useWatch(ref?.info);
	const present = info?.present ?? rowPresent;
	const shownName = info?.name ?? name;
	// Expansion is page state: Pi starts open; a node the address opens opens.
	const [open, setOpen] = usePageState(openKey(workspace), root);
	const opened = useAdminMark((marks) => marks.opened.has(workspace));
	const focused = useAdminMark((marks) => marks.focused === `w.${workspace}`);
	useEffect(() => {
		if (opened) setOpen(true);
	}, [opened, setOpen]);
	const actions = useWorkspaceActions({ workspace, name: shownName, ws: ref, parent, present });
	const drag = useAdminDrag();
	if (held.kind === "denied") return null;
	const toggle = () => setOpen(!open);
	const parentId = path.at(-2);
	// A source where the parent grants Link (Move to's rule); a target wherever present, refused without Link there.
	const rowProps =
		drag === undefined || ref === undefined || !present
			? undefined
			: {
					...(parentId !== undefined && parent !== undefined && withTicks(parent, "link") !== undefined
						? drag.source({ parent: parentId, workspace, kind, name: shownName })
						: {}),
					...drag.target({
						workspace,
						kind,
						name: shownName,
						path,
						link: withTicks(ref, "link") !== undefined,
						onHover: () => setOpen(true),
					}),
				};
	return (
		<div>
			<WithActions name={shownName} items={actions.items} narrow={false} rowProps={rowProps}>
				<IconButton
					aria-expanded={open}
					aria-label={open ? t("collapse", shownName) : t("expand", shownName)}
					data-admin-toggle={workspace}
					density="compact"
					hierarchy="tertiary"
					onClick={toggle}
				>
					{open ? <ExpandMoreIcon /> : <ChevronRightIcon />}
				</IconButton>
				<Button
					className={styles.name}
					data-admin-focused={focused ? "" : undefined}
					data-admin-inert={present ? undefined : ""}
					data-admin-node={workspace}
					density="compact"
					hierarchy="tertiary"
					onClick={present ? () => admin.open({ kind: "workspace", workspace }) : toggle}
				>
					{shownName}
				</Button>
				{mark}
			</WithActions>
			{actions.dialog}
			{open && ref !== undefined ? (
				<div className={styles.children}>
					<WorkspaceContent
						workspace={workspace}
						ws={ref}
						present={present}
						child={(row, mark) => (
							<ChildNode key={row.workspace} row={row} path={path} parent={ref} mark={mark} />
						)}
					/>
				</div>
			) : null}
		</div>
	);
}

const OPEN = adminPlugin.id("open");

/**
 * The page-state key of whether `workspace`'s node is open: page state is every plugin's, so the plugin's name, then
 * `:` (no name holds one) and the workspace's id.
 */
function openKey(workspace: WorkspaceId): string {
	return `${OPEN}:${workspace}`;
}

/** A workspace right below, as a node of the desktop's tree (`path`: its parent's): holds its own reference. */
function ChildNode({
	row,
	path,
	parent,
	mark,
}: {
	readonly row: ChildRow;
	readonly path: readonly WorkspaceId[];
	readonly parent: Reference<typeof Workspace>;
	readonly mark: ReactNode;
}) {
	const held = useWorkspace(row.workspace);
	const own = useMemo(() => [...path, row.workspace], [path, row.workspace]);
	return (
		<Node
			workspace={row.workspace}
			name={row.name}
			kind={row.kind}
			path={own}
			present={row.presence.kind === "present"}
			held={held}
			parent={parent}
			root={false}
			mark={mark}
		/>
	);
}

/** A session row's status mark through the list's one `Mark` (none for another workspace kind, or an inert row). */
function sessionMark(row: ChildRow, Mark: ComponentType<SessionMarkProps> | undefined): ReactNode {
	if (Mark === undefined || row.kind !== SessionWorkspace.name || row.presence.kind !== "present") return null;
	return <Mark row={row.presence} />;
}

/** The phone level's first row: the level's workspace, opening its tab (present), with its actions; and the way up. */
function LevelHead({
	workspace,
	name,
	ws,
	parent,
	present,
	upTo,
	onLevel,
}: {
	readonly workspace: WorkspaceId;
	readonly name: string;
	readonly ws: Reference<typeof Workspace>;
	readonly parent: Reference<typeof Workspace> | undefined;
	readonly present: boolean;
	readonly upTo: WorkspaceId | null;
	readonly onLevel: (workspace: WorkspaceId) => void;
}) {
	const { t } = useMessages(messages);
	const admin = useAdmin();
	const actions = useWorkspaceActions({ workspace, name, ws, parent, present });
	return (
		<>
			<WithActions name={name} items={actions.items} narrow>
				{upTo === null ? null : (
					<IconButton
						aria-label={t("tree")}
						className={styles.touch}
						data-admin-up={upTo}
						hierarchy="tertiary"
						onClick={() => onLevel(upTo)}
					>
						<ArrowBackIcon />
					</IconButton>
				)}
				{present ? (
					<Button
						className={`${styles.name} ${styles.touch}`}
						data-admin-node={workspace}
						data-admin-open-level={workspace}
						hierarchy="secondary"
						onClick={() => admin.open({ kind: "workspace", workspace })}
					>
						{t("openTab", name)}
					</Button>
				) : (
					<Text className={styles.name} data-admin-inert="" data-admin-node={workspace}>
						{name}
					</Text>
				)}
			</WithActions>
			{actions.dialog}
		</>
	);
}

/** A workspace right below, as a row of the phone's level: a tap goes a level down; a long press shows its actions. */
function LevelChild({
	row,
	parent,
	mark,
	onLevel,
}: {
	readonly row: ChildRow;
	readonly parent: Reference<typeof Workspace>;
	readonly mark: ReactNode;
	readonly onLevel: (workspace: WorkspaceId) => void;
}) {
	const held = useWorkspace(row.workspace);
	const ref = held.kind === "ready" ? held.ref : undefined;
	const present = row.presence.kind === "present";
	const actions = useWorkspaceActions({ workspace: row.workspace, name: row.name, ws: ref, parent, present });
	return (
		<>
			<WithActions name={row.name} items={actions.items} narrow>
				<Button
					className={`${styles.name} ${styles.touch}`}
					data-admin-inert={present ? undefined : ""}
					data-admin-node={row.workspace}
					hierarchy="tertiary"
					iconEnd={<ChevronRightIcon aria-hidden />}
					onClick={() => onLevel(row.workspace)}
				>
					{row.name}
				</Button>
				{mark}
			</WithActions>
			{actions.dialog}
		</>
	);
}

/**
 * What an open workspace lists (see the file's head): its workspaces right below (each drawn by `child`), and where
 * the reader is present there, the Archived fold, the things (those from above folded) and the People fold.
 */
function WorkspaceContent({
	workspace,
	ws,
	present,
	child,
}: {
	readonly workspace: WorkspaceId;
	readonly ws: Reference<typeof Workspace>;
	readonly present: boolean;
	readonly child: (row: ChildRow, mark: ReactNode) => ReactNode;
}) {
	const children = useWatch(ws.children);
	// The sessions plugin's status mark, taken once for the list (absent while that plugin isn't installed).
	const Mark = useComponent(SessionMark);
	const rows = useMemo(() => (children === undefined ? undefined : [...children.rows].sort(compareNames)), [children]);
	// The People fold opens when the focused tab is a party seen from here.
	const party = useAdminMark(
		(marks) =>
			marks.focused?.startsWith(`p.${workspace}.`) === true || marks.focused?.startsWith(`g.${workspace}.`) === true,
	);
	return (
		<Stack align="stretch" data-admin-content={workspace}>
			{rows?.map((row) => child(row, sessionMark(row, Mark)))}
			{present ? (
				<>
					<Fold label="archived" marker={`archived.${workspace}`} reveal={false}>
						<ArchivedRows workspace={workspace} ws={ws} />
					</Fold>
					<ThingsGroup workspace={workspace} ws={ws} />
					<Fold label="people" marker={`people.${workspace}`} reveal={party}>
						<PeopleRows workspace={workspace} />
					</Fold>
				</>
			) : null}
		</Stack>
	);
}

/** A folded group: closed at first, opened when `reveal` turns true; while closed it renders (so holds) nothing. */
function Fold({
	label,
	marker,
	reveal,
	children,
}: {
	readonly label: "archived" | "fromAbove" | "people";
	readonly marker: string;
	readonly reveal: boolean;
	readonly children: ReactNode;
}) {
	const { t } = useMessages(messages);
	const admin = useAdmin();
	const [open, setOpen] = useState(reveal);
	useEffect(() => {
		if (reveal) setOpen(true);
	}, [reveal]);
	return (
		<div className={styles.fold}>
			<Button
				aria-expanded={open}
				{...rowButton(admin.narrow)}
				data-admin-fold={marker}
				hierarchy="tertiary"
				iconStart={open ? <ExpandMoreIcon aria-hidden /> : <ChevronRightIcon aria-hidden />}
				onClick={() => setOpen(!open)}
			>
				{t(label)}
			</Button>
			{open ? <div className={styles.children}>{children}</div> : null}
		</div>
	);
}

/** The archived workspaces right below `workspace`, by name, a page at a time; each with Restore and Delete only. */
function ArchivedRows({
	workspace,
	ws,
}: {
	readonly workspace: WorkspaceId;
	readonly ws: Reference<typeof Workspace>;
}) {
	const { t } = useMessages(messages);
	const admin = useAdmin();
	const archived = useArchived(workspace);
	const action = useAction();
	if (archived.kind !== "ready") return null;
	return (
		<Stack align="stretch" data-admin-archived={workspace}>
			{archived.rows.map((row) => (
				<ArchivedNode key={row.workspace} row={row} ws={ws} narrow={admin.narrow} />
			))}
			{archived.moreAfter ? (
				<Button
					data-admin-more-archived=""
					density="compact"
					hierarchy="tertiary"
					onClick={() => action.run((ctx) => archived.more(ctx))}
				>
					{t("more")}
				</Button>
			) : null}
		</Stack>
	);
}

/** An archived workspace: its name only (archived is unreadable until restored), with Restore and Delete. */
function ArchivedNode({
	row,
	ws,
	narrow,
}: {
	readonly row: ArchivedRow;
	readonly ws: Reference<typeof Workspace>;
	readonly narrow: boolean;
}) {
	const actions = useArchivedActions({ ws, row });
	return (
		<>
			<WithActions name={row.name} items={actions.items} narrow={narrow}>
				<Text className={styles.name} data-admin-archived-row={row.workspace}>
					{row.name}
				</Text>
			</WithActions>
			{actions.dialog}
		</>
	);
}

/** A thing row as the tree shows it, with whether it is the thing's only link (Delete, not Remove from here). */
type ShownThing = { readonly row: ThingListRow; readonly onlyHere: boolean };

/**
 * The things of `workspace`: the management listing for a Hide, Link or Manage ticks holder there (bare rows too), else the
 * things the reader is let in on.
 */
function ThingsGroup({ workspace, ws }: { readonly workspace: WorkspaceId; readonly ws: Reference<typeof Workspace> }) {
	const manages =
		withTicks(ws, "hide") !== undefined ||
		withTicks(ws, "link") !== undefined ||
		withTicks(ws, "manageTicks") !== undefined;
	return manages ? <ManagedThings workspace={workspace} ws={ws} /> : <LetInThings workspace={workspace} ws={ws} />;
}

/** The management listing of `workspace`. */
function ManagedThings({
	workspace,
	ws,
}: {
	readonly workspace: WorkspaceId;
	readonly ws: Reference<typeof Workspace>;
}) {
	const hold = useManagedThings(workspace);
	// The list's rows keep their identity until they change (a whole list's array is new per change), the hook's answer
	// around them doesn't: derived from the rows, so a render that changed nothing sorts nothing.
	const rows = hold.kind === "ready" ? hold.rows : undefined;
	const shown = useMemo(() => rows?.map((row) => ({ row, onlyHere: row.onlyHere })), [rows]);
	return <ThingRows workspace={workspace} ws={ws} rows={shown} />;
}

/** The things of `workspace` the reader is let in on. */
function LetInThings({ workspace, ws }: { readonly workspace: WorkspaceId; readonly ws: Reference<typeof Workspace> }) {
	const hold = useThings(workspace);
	const rows = hold.kind === "ready" ? hold.rows : undefined;
	const shown = useMemo(() => rows?.map((row) => ({ row, onlyHere: false })), [rows]);
	return <ThingRows workspace={workspace} ws={ws} rows={shown} />;
}

/** The things linked here by name, then those from above folded under From above (opened when it holds the focus). */
function ThingRows({
	workspace,
	ws,
	rows,
}: {
	readonly workspace: WorkspaceId;
	readonly ws: Reference<typeof Workspace>;
	readonly rows: readonly ShownThing[] | undefined;
}) {
	const split = useMemo(() => {
		if (rows === undefined) return undefined;
		const sorted = [...rows].sort((a, b) => compareNames(a.row, b.row));
		return {
			here: sorted.filter(({ row }) => row.from === null),
			above: sorted.filter(({ row }) => row.from !== null),
		};
	}, [rows]);
	const focusedAbove = useAdminMark(
		(marks) => split?.above.some(({ row }) => marks.focused === `t.${workspace}.${row.thing}`) === true,
	);
	// The installed kinds (one object for the page): a kind with no ticks is held by Pi itself, nobody opens it.
	const kinds = useWatch(useHeld(ThingKindsView, {})?.kinds);
	if (split === undefined) return null;
	const ticksOf = ({ row }: ShownThing): KindTicks => {
		const kind = kinds?.[row.kind];
		return kind === undefined ? "unknown" : kind.ticks.length === 0 ? "none" : "some";
	};
	return (
		<Stack align="stretch" data-admin-things={workspace}>
			{split.here.map((shown) => (
				<ThingNode key={shown.row.thing} workspace={workspace} ws={ws} shown={shown} ticks={ticksOf(shown)} />
			))}
			{split.above.length === 0 ? null : (
				<Fold label="fromAbove" marker={`above.${workspace}`} reveal={focusedAbove}>
					{split.above.map((shown) => (
						<ThingNode key={shown.row.thing} workspace={workspace} ws={ws} shown={shown} ticks={ticksOf(shown)} />
					))}
				</Fold>
			)}
		</Stack>
	);
}

/**
 * A thing row: its lock when fixed, its name (opening its tab when the reader is let in, or a bare row's Who may for a
 * Manage ticks holder; only a known kind with ticks opens), its marks (no access; held by Pi for a kind with no ticks;
 * hidden), where it comes from, and its actions.
 */
function ThingNode({
	workspace,
	ws,
	shown,
	ticks,
}: {
	readonly workspace: WorkspaceId;
	readonly ws: Reference<typeof Workspace>;
	readonly shown: ShownThing;
	readonly ticks: KindTicks;
}) {
	const { t } = useMessages(messages);
	const admin = useAdmin();
	const { row } = shown;
	const actions = useThingActions({ workspace, ws, row, onlyHere: shown.onlyHere, ticks });
	const focused = useAdminMark((marks) => marks.focused === `t.${workspace}.${row.thing}`);
	return (
		<>
			<WithActions name={row.name} items={actions.items} narrow={admin.narrow}>
				{row.fixed ? <LockIcon aria-label={t("fixed")} data-admin-lock="" role="img" /> : null}
				{actions.opens ? (
					<Button
						{...rowButton(admin.narrow)}
						data-admin-focused={focused ? "" : undefined}
						data-admin-thing={row.thing}
						hierarchy="tertiary"
						onClick={() =>
							admin.open({ kind: "thing", workspace, thing: row.thing }, row.letIn ? undefined : "settings")
						}
					>
						{row.name}
					</Button>
				) : (
					<Text
						className={styles.name}
						data-admin-sealed={ticks === "none" ? "" : undefined}
						data-admin-thing={row.thing}
					>
						{row.name}
					</Text>
				)}
				{ticks === "none" ? <SealedMark /> : row.letIn ? null : <Mark data="bare" text={t("bareRow")} />}
				{row.hidden ? <Mark data="hidden" text={t("hiddenMark")} /> : null}
				{row.from === null ? null : <FromLabel from={row.from} />}
			</WithActions>
			{actions.dialog}
		</>
	);
}

/**
 * A kind with no ticks' mark: "held by Pi", visible on every screen, its reason ("nobody opens it") its description
 * and its tooltip.
 */
function SealedMark() {
	const { t } = useMessages(messages);
	return (
		<Tooltip.Root>
			<Tooltip.Trigger
				render={
					<Chip.Root aria-description={t("sealed")} data-admin-sealed-mark="" density="compact" variant="soft" />
				}
			>
				<Chip.Label>{t("sealedMark")}</Chip.Label>
			</Tooltip.Trigger>
			<Tooltip.Portal>
				<Tooltip.Positioner>
					<Tooltip.Popup>{t("sealed")}</Tooltip.Popup>
				</Tooltip.Positioner>
			</Tooltip.Portal>
		</Tooltip.Root>
	);
}

/** A row's mark (no access, hidden, owner): a soft compact chip, its `data-admin-<data>` hook. */
function Mark({ data, text }: { readonly data: "bare" | "hidden" | "owner"; readonly text: string }) {
	return (
		<Chip.Root {...{ [`data-admin-${data}`]: "" }} density="compact" variant="soft">
			<Chip.Label>{text}</Chip.Label>
		</Chip.Root>
	);
}

/**
 * The parties present in `workspace` in target §14's order: shown ones before hidden ones, named parties before unnamed
 * agents, each part by name (a guest sees only herself and the owners).
 */
function PeopleRows({ workspace }: { readonly workspace: WorkspaceId }) {
	const people = usePeople(workspace);
	const rows = people.kind === "ready" ? people.rows : undefined;
	const sorted = useMemo(() => (rows === undefined ? undefined : [...rows].sort(partyOrder)), [rows]);
	if (sorted === undefined) return null;
	return (
		<Stack align="stretch" data-admin-people={workspace}>
			{sorted.map((row) => (
				<PartyNode key={row.partyKey} workspace={workspace} row={row} />
			))}
		</Stack>
	);
}

/** Who is here's order (target §14): hidden rows last, unnamed agents after named parties, each part by name. */
function partyOrder(a: PartyRow, b: PartyRow): number {
	if (a.hidden !== b.hidden) return a.hidden ? 1 : -1;
	if (a.unnamed !== b.unnamed) return a.unnamed ? 1 : -1;
	return compareNames(a, b);
}

/**
 * A party row: a person or a group opens their tab, a session's named agent its session's (an unnamed agent, one the
 * reader may not name, opens nothing); its owner and hidden marks and where it comes from.
 */
function PartyNode({ workspace, row }: { readonly workspace: WorkspaceId; readonly row: PartyRow }) {
	const { t } = useMessages(messages);
	const admin = useAdmin();
	const target = row.unnamed ? undefined : targetOf(row.party, workspace);
	const pane = target === undefined ? undefined : paneOf(target);
	const focused = useAdminMark((marks) => pane !== undefined && marks.focused === pane);
	const name = row.unnamed ? t("anAgent") : row.name;
	return (
		<div className={styles.row}>
			{target === undefined ? (
				<Text className={styles.name}>{name}</Text>
			) : (
				<Button
					{...rowButton(admin.narrow)}
					data-admin-focused={focused ? "" : undefined}
					data-admin-party={row.partyKey}
					hierarchy="tertiary"
					onClick={() => admin.open(target)}
				>
					{name}
				</Button>
			)}
			{row.owner ? <Mark data="owner" text={t("owner")} /> : null}
			{row.hidden ? <Mark data="hidden" text={t("hiddenMark")} /> : null}
			{row.from === null ? null : <FromLabel from={row.from} />}
		</div>
	);
}

/** What a party's row opens: a person's or a group's tab as seen from `workspace`, a named agent's session's tab. */
function targetOf(party: Party, workspace: WorkspaceId): Target | undefined {
	switch (party.kind) {
		case "person":
			return { kind: "person", workspace, person: party.person };
		case "group":
			return { kind: "group", workspace, group: party.group };
		case "agent":
			return { kind: "workspace", workspace: party.session };
		case "everyone":
		case "agents":
			return undefined;
	}
}

/** A row's button props: compact on a desktop; on a phone a 48 px touch target. */
function rowButton(narrow: boolean): { readonly className: string; readonly density: "compact" | undefined } {
	return narrow
		? { className: `${styles.name} ${styles.touch}`, density: undefined }
		: { className: styles.name, density: "compact" };
}
