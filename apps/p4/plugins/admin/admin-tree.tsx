// Super Admin's tree (target §21, "Super Admin"): Pi at the top as the reader sees it (present for the owner, inert for
// everyone else, its `children` then only the branches toward the reader's presence), one component per node whose
// hooks are the tree's whole data. An open node watches its `children` (expansion is page state; a closed node holds
// nothing) and lists, each whole and live and sorted by name on the page, no counts anywhere: the workspaces right
// below, the Archived fold (`useArchived`, paged, read only while open; Restore and Delete only), the things here (for a
// Hide, Link or Manage ticks holder the management listing, bare rows marked) with those from above folded under From
// above, and the People fold. Inert nodes are named, open toward presence, and offer no actions and no tab. Fixed things
// carry a lock. The nodes the address opens (its path, the focused tab's path) are opened, the focused tab's node
// highlighted. On a desktop it is a nested tree; on a phone one level per address (`TreeLevel`), a workspace's first row
// opening its tab, its groups folded within the level. The rows are a stand-in built from Elanor's buttons: Elanor's
// file tree takes the whole tree as data, which per-node holds can't give.

import { Button, Chip, IconButton, Stack, Text } from "@earendil-works/elanor-react";
import {
	type ArchivedRow,
	type ChildRow,
	type PartyRow,
	type Reference,
	type ThingListRow,
	type Workspace,
	withTicks,
} from "@earendil-works/p4/v1";
import {
	ArrowBackIcon,
	ChevronRightIcon,
	compareNames,
	ExpandMoreIcon,
	FromLabel,
	LockIcon,
	type ThingHold,
	useAction,
	useArchived,
	useManagedThings,
	useMessages,
	usePageState,
	usePeople,
	useThings,
	useWatch,
	useWorkspace,
	type WholeHold,
} from "@earendil-works/p4/v1/web";
import { type ReactNode, useEffect, useMemo, useState } from "react";
import styles from "./admin.module.css";
import { useArchivedActions, useThingActions, useWorkspaceActions, WithActions } from "./admin-actions.tsx";
import { useAdmin } from "./admin-context.ts";
import { messages } from "./messages.ts";

/** The desktop's tree: the notice line, the owner's Plugins node, then Pi and what the reader opens below it. */
export function AdminTree() {
	const { t } = useMessages(messages);
	const admin = useAdmin();
	const held = useWorkspace();
	const info = useWatch(held.kind === "ready" ? held.ref.info : undefined);
	return (
		<nav aria-label={t("tree")} className={styles.tree} data-admin-tree="">
			<Notice />
			{admin.owner ? <PluginsNode /> : null}
			{info === undefined ? null : <Node id={info.id} name={info.name} held={held} parent={undefined} depth={0} />}
		</nav>
	);
}

/**
 * The phone's tree level of `workspace` (Pi when `undefined`): its first row opens its tab, its workspaces right below
 * go a level down (`onLevel`, a history step), its groups fold within the level.
 */
export function TreeLevel({
	workspace,
	onLevel,
}: {
	readonly workspace: string | undefined;
	readonly onLevel: (workspace: string) => void;
}) {
	const admin = useAdmin();
	const held = useWorkspace(workspace);
	const ref = held.kind === "ready" ? held.ref : undefined;
	const info = useWatch(ref?.info);
	if (held.kind === "denied") return <Notice />;
	if (ref === undefined || info === undefined) return null;
	const present = info.present;
	return (
		<nav className={styles.level} data-admin-level={info.id}>
			<Notice />
			{admin.owner && info.parent === null ? <PluginsNode /> : null}
			{info.parent === null ? (
				<LevelHead
					id={info.id}
					name={info.name}
					ws={ref}
					parent={undefined}
					present={present}
					upTo={null}
					onLevel={onLevel}
				/>
			) : (
				<HeldParent parent={info.parent}>
					{(parent) => (
						<LevelHead
							id={info.id}
							name={info.name}
							ws={ref}
							parent={parent}
							present={present}
							upTo={info.parent}
							onLevel={onLevel}
						/>
					)}
				</HeldParent>
			)}
			<WorkspaceContent
				id={info.id}
				ws={ref}
				present={present}
				child={(row) => <LevelChild key={row.id} row={row} parent={ref} onLevel={onLevel} />}
			/>
		</nav>
	);
}

/** Holds workspace `parent` and renders `children` with its reference (`undefined` while it loads or is denied). */
function HeldParent({
	parent,
	children,
}: {
	readonly parent: string;
	readonly children: (ref: Reference<typeof Workspace> | undefined) => ReactNode;
}) {
	const held = useWorkspace(parent);
	return children(held.kind === "ready" ? held.ref : undefined);
}

/** The line at the top of the tree: an action's answer or refusal, as the server words it. */
function Notice() {
	const { notice } = useAdmin();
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
	return (
		<div className={styles.row}>
			<Button
				className={styles.name}
				data-admin-focused={admin.focused === "plugins" ? "" : undefined}
				data-admin-plugins-node=""
				density="compact"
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
 * its actions), and while open what it lists. `held` is its own reference, `parent` its parent's (Pi has none).
 */
function Node({
	id,
	name,
	held,
	parent,
	depth,
}: {
	readonly id: string;
	readonly name: string;
	readonly held: ThingHold<typeof Workspace>;
	readonly parent: Reference<typeof Workspace> | undefined;
	readonly depth: number;
}) {
	const { t } = useMessages(messages);
	const admin = useAdmin();
	const ref = held.kind === "ready" ? held.ref : undefined;
	const info = useWatch(ref?.info);
	const present = info?.present === true;
	const shownName = info?.name ?? name;
	// Expansion is page state: Pi starts open; a node the address opens (or a node made in) opens.
	const [open, setOpen] = usePageState(`admin.open.${id}`, depth === 0);
	const opened = admin.opened.has(id) || admin.revealed?.workspace === id;
	useEffect(() => {
		if (opened) setOpen(true);
	}, [opened, setOpen]);
	const actions = useWorkspaceActions({ id, name: shownName, ws: ref, parent, present });
	if (held.kind === "denied") return null;
	const toggle = () => setOpen(!open);
	return (
		<div className={styles.node} style={{ "--admin-depth": depth } as Record<string, number>}>
			<WithActions name={shownName} items={actions.items} narrow={false}>
				<IconButton
					aria-expanded={open}
					aria-label={open ? t("collapse", shownName) : t("expand", shownName)}
					data-admin-toggle={id}
					density="compact"
					hierarchy="tertiary"
					onClick={toggle}
				>
					{open ? <ExpandMoreIcon /> : <ChevronRightIcon />}
				</IconButton>
				<Button
					className={styles.name}
					data-admin-focused={admin.focused === `w.${id}` ? "" : undefined}
					data-admin-inert={present ? undefined : ""}
					data-admin-node={id}
					density="compact"
					hierarchy="tertiary"
					onClick={present ? () => admin.open({ kind: "workspace", workspace: id }) : toggle}
				>
					{shownName}
				</Button>
			</WithActions>
			{actions.dialog}
			{open && ref !== undefined ? (
				<div className={styles.children}>
					<WorkspaceContent
						id={id}
						ws={ref}
						present={present}
						child={(row) => <ChildNode key={row.id} row={row} parent={ref} depth={depth + 1} />}
					/>
				</div>
			) : null}
		</div>
	);
}

/** A workspace right below, as a node of the desktop's tree: holds its own reference. */
function ChildNode({
	row,
	parent,
	depth,
}: {
	readonly row: ChildRow;
	readonly parent: Reference<typeof Workspace>;
	readonly depth: number;
}) {
	const held = useWorkspace(row.id);
	return <Node id={row.id} name={row.name} held={held} parent={parent} depth={depth} />;
}

/** The phone level's first row: the level's workspace, opening its tab (present), with its actions; and the way up. */
function LevelHead({
	id,
	name,
	ws,
	parent,
	present,
	upTo,
	onLevel,
}: {
	readonly id: string;
	readonly name: string;
	readonly ws: Reference<typeof Workspace>;
	readonly parent: Reference<typeof Workspace> | undefined;
	readonly present: boolean;
	readonly upTo: string | null;
	readonly onLevel: (workspace: string) => void;
}) {
	const { t } = useMessages(messages);
	const admin = useAdmin();
	const actions = useWorkspaceActions({ id, name, ws, parent, present });
	return (
		<>
			<WithActions name={name} items={actions.items} narrow>
				{upTo === null ? null : (
					<IconButton
						aria-label={t("tree")}
						data-admin-up={upTo}
						hierarchy="tertiary"
						onClick={() => onLevel(upTo)}
					>
						<ArrowBackIcon />
					</IconButton>
				)}
				{present ? (
					<Button
						className={styles.name}
						data-admin-node={id}
						data-admin-open-level={id}
						hierarchy="secondary"
						onClick={() => admin.open({ kind: "workspace", workspace: id })}
					>
						{t("openTab", name)}
					</Button>
				) : (
					<Text className={styles.name} data-admin-inert="" data-admin-node={id}>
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
	onLevel,
}: {
	readonly row: ChildRow;
	readonly parent: Reference<typeof Workspace>;
	readonly onLevel: (workspace: string) => void;
}) {
	const held = useWorkspace(row.id);
	const ref = held.kind === "ready" ? held.ref : undefined;
	const present = row.presence.kind === "present";
	const actions = useWorkspaceActions({ id: row.id, name: row.name, ws: ref, parent, present });
	return (
		<>
			<WithActions name={row.name} items={actions.items} narrow>
				<Button
					className={styles.name}
					data-admin-inert={present ? undefined : ""}
					data-admin-node={row.id}
					hierarchy="tertiary"
					iconEnd={<ChevronRightIcon aria-hidden />}
					onClick={() => onLevel(row.id)}
				>
					{row.name}
				</Button>
			</WithActions>
			{actions.dialog}
		</>
	);
}

/**
 * What an open workspace lists (see the file's head): its workspaces right below (each drawn by `child`), and where
 * the reader is present there, the Archived fold, the things (those from above folded) and the People fold. A node
 * made from here is selected once its row shows: its tab opens.
 */
function WorkspaceContent({
	id,
	ws,
	present,
	child,
}: {
	readonly id: string;
	readonly ws: Reference<typeof Workspace>;
	readonly present: boolean;
	readonly child: (row: ChildRow) => ReactNode;
}) {
	const admin = useAdmin();
	const children = useWatch(ws.children);
	const rows = useMemo(() => (children === undefined ? undefined : [...children.rows].sort(compareNames)), [children]);
	const revealed = admin.revealed;
	useEffect(() => {
		if (revealed === undefined || revealed.workspace !== id || rows === undefined) return;
		if (!rows.some((row) => row.id === revealed.id)) return;
		admin.reveal(undefined);
		admin.open({ kind: "workspace", workspace: revealed.id });
	}, [revealed, id, rows, admin]);
	return (
		<Stack align="stretch" data-admin-content={id}>
			{rows?.map(child)}
			{present ? (
				<>
					<Fold label="archived" marker={`archived.${id}`}>
						<ArchivedRows id={id} ws={ws} />
					</Fold>
					<ThingsGroup id={id} ws={ws} />
					<Fold label="people" marker={`people.${id}`}>
						<PeopleRows id={id} />
					</Fold>
				</>
			) : null}
		</Stack>
	);
}

/** A folded group: closed at first, and while closed it renders (so holds) nothing. */
function Fold({
	label,
	marker,
	children,
}: {
	readonly label: "archived" | "fromAbove" | "people";
	readonly marker: string;
	readonly children: ReactNode;
}) {
	const { t } = useMessages(messages);
	const [open, setOpen] = useState(false);
	return (
		<div className={styles.fold}>
			<Button
				aria-expanded={open}
				className={styles.name}
				data-admin-fold={marker}
				density="compact"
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

/** The archived workspaces right below `id`, by name, a page at a time; each with Restore and Delete only. */
function ArchivedRows({ id, ws }: { readonly id: string; readonly ws: Reference<typeof Workspace> }) {
	const { t } = useMessages(messages);
	const admin = useAdmin();
	const archived = useArchived(id);
	const action = useAction();
	if (archived.kind !== "ready") return null;
	return (
		<Stack align="stretch" data-admin-archived={id}>
			{archived.rows.map((row) => (
				<ArchivedNode key={row.id} row={row} ws={ws} narrow={admin.narrow} />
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
				<Text className={styles.name} data-admin-archived-row={row.id}>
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
 * The things of `id`: the management listing for a Hide, Link or Manage ticks holder there (bare rows too), else the
 * things the reader is let in on.
 */
function ThingsGroup({ id, ws }: { readonly id: string; readonly ws: Reference<typeof Workspace> }) {
	const manages =
		withTicks(ws, "hide") !== undefined ||
		withTicks(ws, "link") !== undefined ||
		withTicks(ws, "manageTicks") !== undefined;
	return manages ? <ManagedThings id={id} ws={ws} /> : <LetInThings id={id} ws={ws} />;
}

/** The management listing of `id`. */
function ManagedThings({ id, ws }: { readonly id: string; readonly ws: Reference<typeof Workspace> }) {
	const hold = useManagedThings(id);
	const shown = useMemo(
		() => (hold.kind === "ready" ? hold.rows.map((row) => ({ row, onlyHere: row.onlyHere })) : undefined),
		[hold],
	);
	return <ThingRows id={id} ws={ws} rows={shown} />;
}

/** The things of `id` the reader is let in on. */
function LetInThings({ id, ws }: { readonly id: string; readonly ws: Reference<typeof Workspace> }) {
	const hold: WholeHold<ThingListRow> = useThings(id);
	const shown = useMemo(
		() => (hold.kind === "ready" ? hold.rows.map((row) => ({ row, onlyHere: false })) : undefined),
		[hold],
	);
	return <ThingRows id={id} ws={ws} rows={shown} />;
}

/** The things linked here by name, then those from above folded under From above. */
function ThingRows({
	id,
	ws,
	rows,
}: {
	readonly id: string;
	readonly ws: Reference<typeof Workspace>;
	readonly rows: readonly ShownThing[] | undefined;
}) {
	const admin = useAdmin();
	const sorted = useMemo(
		() => (rows === undefined ? undefined : [...rows].sort((a, b) => compareNames(a.row, b.row))),
		[rows],
	);
	const revealed = admin.revealed;
	useEffect(() => {
		if (revealed === undefined || revealed.workspace !== id || sorted === undefined) return;
		if (!sorted.some(({ row }) => row.id === revealed.id)) return;
		admin.reveal(undefined);
		admin.open({ kind: "thing", workspace: id, thing: revealed.id });
	}, [revealed, id, sorted, admin]);
	if (sorted === undefined) return null;
	const here = sorted.filter(({ row }) => row.from === null);
	const above = sorted.filter(({ row }) => row.from !== null);
	return (
		<Stack align="stretch" data-admin-things={id}>
			{here.map((shown) => (
				<ThingNode key={shown.row.id} workspace={id} ws={ws} shown={shown} />
			))}
			{above.length === 0 ? null : (
				<Fold label="fromAbove" marker={`above.${id}`}>
					{above.map((shown) => (
						<ThingNode key={shown.row.id} workspace={id} ws={ws} shown={shown} />
					))}
				</Fold>
			)}
		</Stack>
	);
}

/**
 * A thing row: its lock when fixed, its name (opening its tab when the reader is let in, or a bare row's Who may for a
 * Manage ticks holder), its marks (bare row, hidden), where it comes from, and its actions.
 */
function ThingNode({
	workspace,
	ws,
	shown,
}: {
	readonly workspace: string;
	readonly ws: Reference<typeof Workspace>;
	readonly shown: ShownThing;
}) {
	const { t } = useMessages(messages);
	const admin = useAdmin();
	const { row } = shown;
	const actions = useThingActions({ workspace, ws, row, onlyHere: shown.onlyHere });
	const opens = row.letIn || withTicks(ws, "manageTicks") !== undefined;
	const key = `t.${workspace}.${row.id}`;
	return (
		<>
			<WithActions name={row.name} items={actions.items} narrow={admin.narrow}>
				{row.fixed ? <LockIcon aria-label={t("fixed")} data-admin-lock="" role="img" /> : null}
				{opens ? (
					<Button
						className={styles.name}
						data-admin-focused={admin.focused === key ? "" : undefined}
						data-admin-thing={row.id}
						density="compact"
						hierarchy="tertiary"
						onClick={() =>
							admin.open({ kind: "thing", workspace, thing: row.id }, row.letIn ? undefined : "settings")
						}
					>
						{row.name}
					</Button>
				) : (
					<Text className={styles.name} data-admin-thing={row.id}>
						{row.name}
					</Text>
				)}
				{row.letIn ? null : (
					<Chip.Root data-admin-bare="" density="compact" variant="soft">
						<Chip.Label>{t("bareRow")}</Chip.Label>
					</Chip.Root>
				)}
				{row.hidden ? (
					<Chip.Root data-admin-hidden="" density="compact" variant="soft">
						<Chip.Label>{t("hiddenMark")}</Chip.Label>
					</Chip.Root>
				) : null}
				{row.from === null ? null : <FromLabel from={row.from} />}
			</WithActions>
			{actions.dialog}
		</>
	);
}

/** The parties present in `id`, by name, under the people rules (a guest sees only herself). */
function PeopleRows({ id }: { readonly id: string }) {
	const people = usePeople(id);
	const rows = useMemo(() => (people.kind === "ready" ? [...people.rows].sort(compareNames) : undefined), [people]);
	if (rows === undefined) return null;
	return (
		<Stack align="stretch" data-admin-people={id}>
			{rows.map((row) => (
				<PartyNode key={row.id} workspace={id} row={row} />
			))}
		</Stack>
	);
}

/** A party row: a person or a group opens their tab, a session's named agent its session's; where it comes from. */
function PartyNode({ workspace, row }: { readonly workspace: string; readonly row: PartyRow }) {
	const { t } = useMessages(messages);
	const admin = useAdmin();
	const name = row.unnamed ? t("anAgent") : row.name;
	const { party } = row;
	const target =
		party.kind === "person"
			? ({ kind: "person", workspace, person: party.person } as const)
			: party.kind === "group"
				? ({ kind: "group", workspace, group: party.group } as const)
				: party.kind === "agent"
					? ({ kind: "workspace", workspace: party.session } as const)
					: undefined;
	return (
		<div className={styles.row}>
			{target === undefined ? (
				<Text className={styles.name}>{name}</Text>
			) : (
				<Button
					className={styles.name}
					data-admin-party={row.id}
					density="compact"
					hierarchy="tertiary"
					onClick={() => admin.open(target)}
				>
					{name}
				</Button>
			)}
			{row.from === null ? null : <FromLabel from={row.from} />}
		</div>
	);
}
