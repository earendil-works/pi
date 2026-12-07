// The rail's data, held by the app's frame for the app's whole life (target §20, "An app holds what its persistent
// chrome shows"), and the rail's model over it (`useRailModel`, `railModelOf`). The frame holds: the root's
// `Workspace` and, while the tree shows, every level row's below it, with that level's `children` followed while it is
// expanded (an inert level always: its children are the way to the reader's places); with things on, each expanded
// present level's management listing, and an expanded session's `Workspace` and listing; the Active Selection on the
// app's own screen; the open menu's row's own `Workspace` (a session, which nothing else holds) while the menu is open;
// and each plugin section's `Hold`. The rail, on the desktop's sidebar or in the phone's drawer, only renders from the
// model (`useRail`), so closing and reopening the drawer sends nothing. Holders are components that render nothing but
// nested holders, each publishing what it holds into the frame's maps. Expansion is page state: a level on the
// address's path opens when the path first reaches it, then only the person's folds and expansions decide.

import {
	forbidden,
	type ManagedRow,
	type PathRow,
	type Reference,
	SessionWorkspace,
	type ThingId,
	ThingKindsView,
	type ViewId,
	type Workspace,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/p4/v1";
import {
	Apps,
	navigate,
	type Target,
	useHeld,
	useKindIcon,
	useLinkHref,
	useManagedThings,
	useNames,
	useRegistry,
	useSelection,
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
	CodingRailRows,
	type CodingRailSection,
	CodingRailSections,
	type RailRow,
} from "./contract.web.ts";
import { messages } from "./messages.ts";
import { codingPlugin } from "./plugin.ts";
import {
	type HeldLevel,
	type LevelMay,
	type RailActs,
	type RailApp,
	type RailModel,
	type RailSwitches,
	railModelOf,
} from "./rail-model.ts";
import { useRailSwitches } from "./rail-switches.ts";
import { ActiveSessions } from "./views.ts";

/** The frame's rail model (see the file's head). */
const RailContext = createContext<RailModel | undefined>(undefined);

/** The rail model of the app's frame around the caller. */
export function useRail(): RailModel {
	// The rail renders only inside the app's frame, which provides it.
	return useContext(RailContext)!;
}

/** Holds the rail's data for the app rooted at `root` and provides its model to `children` (see the file's head). */
export function RailProvider({
	root,
	path,
	focus,
	children,
}: {
	readonly root: WorkspaceId;
	readonly path: readonly PathRow[];
	readonly focus: Target | null;
	readonly children: ReactNode;
}) {
	const { model, holds } = useRailModel(root, path, focus);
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

/** The screen the app's frame keeps its paged lists under. */
const APP_SCREEN = codingPlugin.id("app");

/**
 * Gathers the rail's inputs at the frame (`root`, the address's `path` and `focus`) and computes its model; `holds` is
 * what the frame renders to hold them.
 */
export function useRailModel(
	root: WorkspaceId,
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
	const [menuHeld, setMenuHeld] = useState<Held | undefined>(undefined);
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
	const publishMenu = useCallback<Publish>((_workspace, held) => setMenuHeld(held), []);
	// The app's own screen, not the history entry's: one list for the app's whole life, across its navigations.
	const active = useSelection(ActiveSessions, { workspace: root, screen: APP_SCREEN });
	const sections = useRegistry(CodingRailSections) ?? NO_SECTIONS;
	const rows = useRegistry(CodingRailRows) ?? NO_ROWS;
	const actions = useRegistry(CodingRailActions) ?? NO_ACTIONS;
	const apps = useRegistry(Apps);
	const iconOf = useKindIcon();
	const names = useNames();
	const linkHref = useLinkHref();
	const showThings = switches.showTree && switches.showThings;
	// The kinds' `override` decide a thing row's Hide: held only while things show.
	const kinds = useWatch(useHeld(ThingKindsView, showThings ? {} : undefined)?.kinds);
	// The references the rail's calls go through, read when a call is made (the latest, not a render's).
	const refs = useRef({ levels, menuHeld });
	refs.current = { levels, menuHeld };
	const act = useMemo<RailActs>(
		() => actsOf(setSwitches, toggle, setMenuRow, linkHref, () => refs.current),
		[setSwitches, toggle, linkHref],
	);
	const heldLevels = useMemo(() => {
		const out = new Map<WorkspaceId, HeldLevel>();
		for (const [workspace, held] of levels) {
			const listed = things.get(workspace);
			out.set(workspace, listed === undefined ? held.level : { ...held.level, things: listed });
		}
		return out;
	}, [levels, things]);
	const selected = focus === null ? undefined : focus.kind === "workspace" ? focus.workspace : thingOf(focus);
	const appOf = useCallback(
		(app: ViewId): RailApp | undefined => {
			const registered = apps?.byId.get(app)?.value;
			return registered === undefined ? undefined : { title: registered.title, Icon: registered.Icon };
		},
		[apps],
	);
	const isOverride = useCallback((kind: string) => kinds?.[kind]?.override === true, [kinds]);
	const menuLevel = menuHeld?.level;
	const model = useMemo(
		() =>
			railModelOf({
				root,
				sections,
				rows,
				actions,
				iconOf,
				appOf,
				isOverride,
				thingName: names.thing,
				switches,
				levels: heldLevels,
				expanded,
				selected,
				active,
				menuRow,
				menuLevel,
				act,
			}),
		[
			root,
			sections,
			rows,
			actions,
			iconOf,
			appOf,
			isOverride,
			names,
			switches,
			heldLevels,
			expanded,
			selected,
			active,
			menuRow,
			menuLevel,
			act,
		],
	);
	const rootPath = useSameIds(
		useMemo(() => {
			const at = path.findIndex((row) => row.workspace === root);
			return at === -1 ? [root] : path.slice(0, at + 1).map((row) => row.workspace);
		}, [path, root]),
	);
	// A session's menu holds its own `Workspace` while open (a level row's own is held by its level already).
	const menuWorkspace = menuRow?.kind === "workspace" && !levels.has(menuRow.workspace) ? menuRow : undefined;
	const holds = (
		<>
			<LevelHolder
				expanded={expanded}
				listChildren={switches.showTree}
				listThings={showThings}
				path={rootPath}
				publish={publish}
				publishThings={publishThings}
				showThings={showThings}
				workspace={root}
			/>
			{menuWorkspace === undefined ? null : (
				<LevelHolder
					expanded={expanded}
					key={menuWorkspace.workspace}
					listChildren={false}
					listThings={false}
					path={menuWorkspace.path}
					publish={publishMenu}
					publishThings={publishThings}
					showThings={false}
					workspace={menuWorkspace.workspace}
				/>
			)}
			{sections.map((section) =>
				section.Hold === undefined ? null : <section.Hold key={section.id} root={root} />,
			)}
		</>
	);
	return { model, holds };
}

const NO_SECTIONS: readonly CodingRailSection[] = [];
const NO_ROWS = new Map();
const NO_ACTIONS: readonly never[] = [];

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

/** A focused thing's id. */
function thingOf(focus: Target): ThingId | undefined {
	return focus.kind === "thing" ? focus.thing : undefined;
}

/** The rail's calls, each through the reference it needs as held when it is made (see `RailActs`). */
function actsOf(
	setSwitches: (switches: RailSwitches) => void,
	toggle: (workspace: WorkspaceId, open: boolean) => void,
	openMenu: (row: RailRow | undefined) => void,
	linkHref: (path: string) => string,
	current: () => { readonly levels: ReadonlyMap<WorkspaceId, Held>; readonly menuHeld: Held | undefined },
): RailActs {
	const refOf = (workspace: WorkspaceId | undefined) => {
		if (workspace === undefined) return undefined;
		const { levels, menuHeld } = current();
		return levels.get(workspace)?.ref ?? (menuHeld?.level.path.at(-1) === workspace ? menuHeld.ref : undefined);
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

/** What an open level's hold follows: its children, whole and live. */
const CHILDREN = { follow: ["children"] } as const;

/** What a folded level's hold follows: nothing (its plain members always come). */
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
	// An open level's hold names `children` (its first answer carries them); a folded one follows none until opened. A
	// level once opened keeps following them while the frame holds it, so it reopens at once.
	const hold = useWorkspace(workspace, listChildren ? CHILDREN : NO_FOLLOW);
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
	// Only what the rail reads of `info`: a report of the level's own activity publishes nothing.
	const [kind, name, opensWith, present] = [info?.kind, info?.name, info?.opensWith, info?.present === true];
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
