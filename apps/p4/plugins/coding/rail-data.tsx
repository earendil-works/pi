// The rail's data, held by the app's frame for the app's whole life (target §20, "An app holds what its persistent
// chrome shows"), and the rail's model over it (`useRailModel`, `railModelOf`). The frame holds: the root's `Workspace`
// and every level row's below it, with that level's `children` watched (so followed) only while it is expanded (an
// inert level always: its children are the way to the reader's places), a folded one's not at all; with things on, each
// expanded present level's management listing, and an expanded session's `Workspace` and listing; while a row's menu,
// or a dialog it opened, is open: the `Workspace`s its items need that no level holds (the row's own, its level's or
// its parent's: a session, a row a plugin's section draws below a folded level); with things on, the kinds' data their
// groups are made from (`useKindGrouping`); and each plugin section's `Hold`. The rail, on the desktop's sidebar or in
// the phone's drawer, only renders from the model (`useRail`), so closing and reopening the drawer sends nothing. Holders
// are components that render nothing but nested holders, each publishing what it holds into the frame's maps. Expansion
// is page state: a level on the address's path opens when the path first reaches it, then only the person's folds and
// expansions decide.

import {
	forbidden,
	type KindName,
	type ManagedRow,
	type PathRow,
	type Reference,
	type Workspace,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/p4/v1";
import { SessionWorkspace } from "@earendil-works/p4/v1/sessions";
import {
	type AppChoice,
	Apps,
	type KindGrouping,
	navigate,
	type Target,
	useKindGrouping,
	useKindIcon,
	useLinkHref,
	useManagedThings,
	useMessageText,
	useNames,
	useRegistry,
	useWatch,
	useWorkspace,
	type WholeHold,
} from "@earendil-works/p4/v1/web";
import {
	createContext,
	memo,
	type ReactNode,
	useCallback,
	useContext,
	useEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import {
	CodingRailActions,
	type CodingRailRow,
	CodingRailRows,
	type CodingRailSection,
	CodingRailSections,
	type RailRow,
} from "./contract.web.ts";
import { messages } from "./messages.ts";
import {
	type HeldLevel,
	type LevelMay,
	type RailActs,
	type RailModel,
	type RailSwitches,
	railModelOf,
} from "./rail-model.ts";
import { useRailSwitches } from "./rail-switches.ts";

/** The frame's rail model (see the file's head). */
const RailContext = createContext<RailModel | undefined>(undefined);

/** The rail model of the app's frame around the caller. */
export function useRail(): RailModel {
	// The rail renders only inside the app's frame, which provides it.
	return useContext(RailContext)!;
}

/** The rail's root where the app's frame provides the rail; `undefined` outside the app (a view drawn alone). */
export function useRailRoot(): WorkspaceId | undefined {
	return useContext(RailContext)?.root;
}

/** Holds the rail's data for the app rooted at `root` and provides its model to `children` (see the file's head). */
export function RailProvider({
	root,
	choice,
	path,
	focus,
	children,
}: {
	readonly root: WorkspaceId;
	/** How the address names the app (`AppProps.choice`): what its rows' links move from. */
	readonly choice: AppChoice;
	readonly path: readonly PathRow[];
	readonly focus: Target | null;
	readonly children: ReactNode;
}) {
	const { model, holds } = useRailModel(root, choice, path, focus);
	return (
		<RailContext.Provider value={model}>
			{holds}
			{children}
		</RailContext.Provider>
	);
}

/** A held level as the frame keeps it: what the model reads, and its reference for the rail's calls. */
type Held = { readonly level: HeldLevel; readonly ref: Reference<typeof Workspace> | undefined };

/** Publishes a holder's level (`undefined`: it went). */
type Publish = (workspace: WorkspaceId, held: Held | undefined) => void;

/** Publishes a level's things listing (`undefined`: no longer held). */
type PublishThings = (workspace: WorkspaceId, things: WholeHold<ManagedRow> | undefined) => void;

/**
 * Gathers the rail's inputs at the frame (`root`, how the address names the app, the address's `path` and `focus`) and
 * computes its model; `holds` is what the frame renders to hold them.
 */
export function useRailModel(
	root: WorkspaceId,
	choice: AppChoice,
	path: readonly PathRow[],
	focus: Target | null,
): { readonly model: RailModel; readonly holds: ReactNode } {
	const [switches, setSwitches] = useRailSwitches();
	const [levels, setLevels] = useState<ReadonlyMap<WorkspaceId, Held>>(new Map());
	const [things, setThings] = useState<ReadonlyMap<WorkspaceId, WholeHold<ManagedRow>>>(new Map());
	const [opened, setOpened] = useState<ReadonlyMap<WorkspaceId, boolean>>(
		() => new Map(path.map((row) => [row.workspace, true])),
	);
	const [menuRow, setMenuRow] = useState<RailRow | undefined>(undefined);
	const [menuHeld, setMenuHeld] = useState<ReadonlyMap<WorkspaceId, Held>>(new Map());
	// A level on the address's path opens the first time the path reaches it; from then on only the person's folds and
	// expansions decide (leaving the path folds nothing). Set while rendering, so the first frame already shows it.
	const unseen = path.filter((row) => !opened.has(row.workspace));
	if (unseen.length > 0) setOpened(new Map([...opened, ...unseen.map((row) => [row.workspace, true] as const)]));
	const expanded = useCallback((workspace: WorkspaceId) => opened.get(workspace) === true, [opened]);
	const toggle = useCallback(
		(workspace: WorkspaceId, open: boolean) => setOpened((before) => new Map(before).set(workspace, open)),
		[],
	);
	const publish = useCallback<Publish>(
		(workspace, held) => setLevels((before) => updated(before, workspace, held)),
		[],
	);
	const publishThings = useCallback<PublishThings>(
		(workspace, listed) => setThings((before) => updated(before, workspace, listed)),
		[],
	);
	const publishMenu = useCallback<Publish>(
		(workspace, held) => setMenuHeld((before) => updated(before, workspace, held)),
		[],
	);
	const sections = useRegistry(CodingRailSections) ?? NO_SECTIONS;
	const rows = useRegistry(CodingRailRows) ?? NO_ROWS;
	const actions = useRegistry(CodingRailActions) ?? NO_ACTIONS;
	const apps = useRegistry(Apps);
	const iconOf = useKindIcon();
	// How things group, held only with things on (`GroupingHolder`).
	const [grouping, setGrouping] = useState<KindGrouping | undefined>(undefined);
	const names = useNames();
	const appTitle = useMessageText();
	const linkHref = useLinkHref();
	const { showThings } = switches;
	// The references the rail's calls go through, read when a call is made (the latest, not a render's).
	const refs = useRef({ levels, menuHeld });
	refs.current = { levels, menuHeld };
	const act = useMemo<RailActs>(
		() => actsOf(setSwitches, toggle, setMenuRow, linkHref, () => refs.current),
		[setSwitches, toggle, linkHref],
	);
	// A level with its listing, the same object while both are (the model keeps a level's rows by it).
	const withThings = useRef(
		new WeakMap<HeldLevel, { readonly listed: WholeHold<ManagedRow>; readonly level: HeldLevel }>(),
	);
	const heldLevels = useMemo(() => {
		const out = new Map<WorkspaceId, HeldLevel>();
		for (const [workspace, held] of levels) {
			const listed = things.get(workspace);
			if (listed === undefined) {
				out.set(workspace, held.level);
				continue;
			}
			const kept = withThings.current.get(held.level);
			const level = kept?.listed === listed ? kept.level : { ...held.level, things: listed };
			withThings.current.set(held.level, { listed, level });
			out.set(workspace, level);
		}
		return out;
	}, [levels, things]);
	const menuLevels = useMemo(
		() => new Map([...menuHeld].map(([workspace, held]) => [workspace, held.level] as const)),
		[menuHeld],
	);
	const selected =
		focus === null
			? undefined
			: focus.kind === "workspace"
				? focus.workspace
				: focus.kind === "thing"
					? focus.thing
					: undefined;
	const model = useMemo(
		() =>
			railModelOf({
				root,
				choice,
				sections,
				rows,
				actions,
				iconOf,
				apps,
				thingName: names.thing,
				grouping,
				appTitle,
				switches,
				levels: heldLevels,
				expanded,
				selected,
				menuLevels,
				linkHref,
				act,
			}),
		[
			root,
			choice,
			sections,
			rows,
			actions,
			iconOf,
			apps,
			names,
			grouping,
			appTitle,
			switches,
			heldLevels,
			expanded,
			selected,
			menuLevels,
			linkHref,
			act,
		],
	);
	const rootPath = useSameIds(
		useMemo(() => {
			const at = path.findIndex((row) => row.workspace === root);
			return at === -1 ? [root] : path.slice(0, at + 1).map((row) => row.workspace);
		}, [path, root]),
	);
	// Each needed path the same array while the menu's row is (a holder's path), those no level holds held for it.
	const needs = useMemo(() => (menuRow === undefined ? NO_NEEDS : needsOf(menuRow, root)), [menuRow, root]);
	const menuNeeds = needs.filter((needed) => !levels.has(needed.at(-1)!));
	const holds = (
		<>
			<LevelHolder
				expanded={expanded}
				listChildren
				listThings={showThings}
				path={rootPath}
				publish={publish}
				publishThings={publishThings}
				showThings={showThings}
				workspace={root}
			/>
			{menuNeeds.map((needed) => (
				<LevelHolder
					expanded={expanded}
					key={needed.at(-1)}
					listChildren={false}
					listThings={false}
					path={needed}
					publish={publishMenu}
					publishThings={publishThings}
					showThings={false}
					workspace={needed.at(-1)!}
				/>
			))}
			{showThings ? <GroupingHolder publish={setGrouping} /> : null}
			{sections.map((section) =>
				section.Hold === undefined ? null : <section.Hold key={section.id} root={root} />,
			)}
		</>
	);
	return { model, holds };
}

/** Holds the kinds' data things group by (`useKindGrouping`) and publishes the grouping as it changes. */
function GroupingHolder({ publish }: { readonly publish: (grouping: KindGrouping | undefined) => void }) {
	const grouping = useKindGrouping();
	useEffect(() => publish(grouping), [grouping, publish]);
	return null;
}

const NO_SECTIONS: readonly CodingRailSection[] = [];
const NO_ROWS: ReadonlyMap<KindName, CodingRailRow> = new Map();
const NO_ACTIONS: readonly never[] = [];
const NO_NEEDS: readonly (readonly WorkspaceId[])[] = [];

/**
 * The paths of the `Workspace`s `row`'s menu reads its ticks from (see `menuOf`): a workspace row's own and its
 * parent's (none above the rail's `root`), a thing row's level.
 */
function needsOf(row: RailRow, root: WorkspaceId): readonly (readonly WorkspaceId[])[] {
	if (row.kind === "thing") return [row.path];
	return row.workspace === root ? [row.path] : [row.path.slice(0, -1), row.path];
}

/**
 * `ids`, or the array given before while it holds the same ids in the same order: a navigation's new path rows give
 * the root's holder the same path, so its levels publish nothing new.
 */
function useSameIds(ids: readonly WorkspaceId[]): readonly WorkspaceId[] {
	const [kept, setKept] = useState(ids);
	const same = kept.length === ids.length && kept.every((id, at) => id === ids[at]);
	if (!same) setKept(ids);
	return same ? kept : ids;
}

/** `map` with `key` set to `value`, or deleted for `undefined`; the same map when nothing changes. */
function updated<K, V>(map: ReadonlyMap<K, V>, key: K, value: V | undefined): ReadonlyMap<K, V> {
	if (map.get(key) === value) return map;
	const next = new Map(map);
	if (value === undefined) next.delete(key);
	else next.set(key, value);
	return next;
}

/** The rail's calls, each through the reference it needs as held when it is made (see `RailActs`). */
function actsOf(
	setSwitches: (switches: RailSwitches) => void,
	toggle: (workspace: WorkspaceId, open: boolean) => void,
	openMenu: (row: RailRow | undefined) => void,
	linkHref: (path: string) => string,
	current: () => {
		readonly levels: ReadonlyMap<WorkspaceId, Held>;
		readonly menuHeld: ReadonlyMap<WorkspaceId, Held>;
	},
): RailActs {
	const refOf = (workspace: WorkspaceId | undefined) => {
		if (workspace === undefined) return undefined;
		const { levels, menuHeld } = current();
		return levels.get(workspace)?.ref ?? menuHeld.get(workspace)?.ref;
	};
	// Offered by its tick, gone since (a role changed while the menu was open): said, never silently dropped.
	const gone = (): never => {
		throw forbidden("coding: a rail action whose tick went", { message: messages.message("notAllowed") });
	};
	const parentOf = (row: RailRow) => refOf(row.path.at(-2));
	return {
		setSwitches,
		toggle,
		openMenu,
		navigate,
		copyLink: (path) => navigator.clipboard.writeText(new URL(linkHref(path), location.href).href),
		rename: (row, name, ctx) => {
			if (row.kind === "workspace")
				return (withTicks(refOf(row.workspace), "rename") ?? gone()).setName({ name }, ctx);
			return (withTicks(refOf(row.workspace), "rename") ?? gone()).renameThing({ thing: row.thing, name }, ctx);
		},
		hide: (row, shown, ctx) =>
			(withTicks(refOf(row.workspace), "hide") ?? gone()).hideThing({ thing: row.thing, shown }, ctx),
		archive: (row, ctx) =>
			(withTicks(parentOf(row), "move") ?? gone()).archiveWorkspace(
				{ workspace: row.workspace, archived: true },
				ctx,
			),
		remove: (row, ctx) => {
			if (row.kind === "workspace")
				return (withTicks(parentOf(row), "move") ?? gone()).removeWorkspace({ workspace: row.workspace }, ctx);
			return (withTicks(refOf(row.workspace), "move") ?? gone()).removeThing({ thing: row.thing }, ctx);
		},
	};
}

/** What a level's hold follows: nothing by the hold (its plain members always come; `children` while watched). */
const NO_FOLLOW = {} as const;

/**
 * Holds `workspace` (its `children` followed while `listChildren`; its listing while `listThings`), publishes it, and
 * holds its level rows below (an inert one always open, a present one while expanded) and, with things on, its
 * expanded sessions.
 */
const LevelHolder = memo(function LevelHolder({
	workspace,
	path,
	listChildren,
	listThings,
	showThings,
	expanded,
	publish,
	publishThings,
}: {
	readonly workspace: WorkspaceId;
	readonly path: readonly WorkspaceId[];
	readonly listChildren: boolean;
	readonly listThings: boolean;
	readonly showThings: boolean;
	readonly expanded: (workspace: WorkspaceId) => boolean;
	readonly publish: Publish;
	readonly publishThings: PublishThings;
}) {
	// `children` are followed only while watched, so only while the level is open: a hold naming them would follow
	// them until it is released, a folded level's changes still sent (its folding the person's statement that the rail
	// needs none of them).
	const hold = useWorkspace(workspace, NO_FOLLOW);
	const ref = hold.kind === "ready" ? hold.ref : undefined;
	const info = useWatch(ref?.info);
	const makes = useWatch(ref?.makes);
	const children = useWatch(listChildren ? ref?.children : undefined)?.rows;
	const [rename, move, hide, share] = [
		withTicks(ref, "rename") !== undefined,
		withTicks(ref, "move") !== undefined,
		withTicks(ref, "hide") !== undefined,
		withTicks(ref, "share") !== undefined,
	];
	const may = useMemo<LevelMay | undefined>(
		() => (ref === undefined ? undefined : { rename, move, hide, share }),
		[ref, rename, move, hide, share],
	);
	const names = useNames();
	// Only what the rail reads of `info`: a report of the level's own activity publishes nothing. The root is named by
	// its word, never its stored name.
	const [kind, opensWith, present] = [info?.kind, info?.opensWith, info?.present === true];
	const name = info === undefined ? undefined : names.place(info.kind, info.name);
	const held = useMemo<Held>(
		() => ({
			level: { path, kind, name, opensWith, present, makes, may, children, things: undefined },
			ref,
		}),
		[path, kind, name, opensWith, present, makes, may, children, ref],
	);
	useEffect(() => publish(workspace, held), [workspace, held, publish]);
	useEffect(() => () => publish(workspace, undefined), [workspace, publish]);
	return (
		<>
			{listThings && present ? <ThingsHolder publishThings={publishThings} workspace={workspace} /> : null}
			{children?.map((row) => {
				const open = expanded(row.workspace);
				const session = row.kind === SessionWorkspace.name;
				const inert = row.presence.kind === "inert";
				if (session && !(showThings && open && !inert)) return null;
				return (
					<ChildHolder
						expanded={expanded}
						key={row.workspace}
						listChildren={!session && (inert || open)}
						listThings={showThings && open && !inert}
						parent={path}
						publish={publish}
						publishThings={publishThings}
						showThings={showThings}
						workspace={row.workspace}
					/>
				);
			})}
		</>
	);
});

/** A level row's holder: its path built once per parent path, so a parent's render publishes nothing new. */
const ChildHolder = memo(function ChildHolder({
	parent,
	workspace,
	...rest
}: Omit<Parameters<typeof LevelHolder>[0], "path"> & { readonly parent: readonly WorkspaceId[] }) {
	const path = useMemo(() => [...parent, workspace], [parent, workspace]);
	return <LevelHolder path={path} workspace={workspace} {...rest} />;
});

/** Holds `workspace`'s management listing, whole and live, and publishes it. */
function ThingsHolder({
	workspace,
	publishThings,
}: {
	readonly workspace: WorkspaceId;
	readonly publishThings: PublishThings;
}) {
	const listed = useManagedThings(workspace);
	useEffect(() => publishThings(workspace, listed), [workspace, listed, publishThings]);
	useEffect(() => () => publishThings(workspace, undefined), [workspace, publishThings]);
	return null;
}
