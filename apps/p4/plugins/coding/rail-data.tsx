// The rail's data (target §20, "The rail"): the app's frame keeps what outlives the rail's components (the things
// switch, which levels are open, the composed registries) and makes the rail's model of it (`useRailModel`,
// `railModelOf`); the rail's components hold what they draw, through the model's level source, the frame's here
// (`FRAME_LEVELS`): a level while it is open (the root's and an inert level's `Workspace` reading its `children`; a
// present place's, which its row holds already, watching them, so a fold stops them), a present place row's own
// `Workspace` while the row shows (its `info` and `makes`: its "+" and the app it opens in), with things on an open
// level's management listing and the kinds' data their groups are made from, and an open menu's levels. The rail stays
// mounted (the phone's drawer keeps it while closed), so closing and reopening the drawer sends nothing. Expansion is
// page state of the frame: a level on the address's path opens when the path first reaches it, then only the person's
// folds and expansions decide.

import type { KindName, PathRow, Workspace, WorkspaceId } from "@earendil-works/p4/v1";
import {
	type AppChoice,
	Apps,
	type Held,
	type Target,
	useKindGrouping,
	useKindIcon,
	useLinks,
	useManagedThings,
	useMessageText,
	useNames,
	useRegistry,
	useWatch,
	useWorkspace,
} from "@earendil-works/p4/v1/web";
import { createContext, useCallback, useContext, useMemo, useState } from "react";
import {
	CodingRailActions,
	type CodingRailRow,
	CodingRailRows,
	type CodingRailSection,
	CodingRailSections,
} from "./contract.web.ts";
import {
	type HeldLevel,
	type LevelFacts,
	type LevelMay,
	type LevelSource,
	type RailActs,
	type RailModel,
	railMenusOf,
	railModelOf,
} from "./rail-model.ts";
import { useRailSwitches } from "./rail-switches.ts";

/** The rail's root, where the app's frame draws one. */
const RailRoot = createContext<WorkspaceId | undefined>(undefined);

/** Provides the rail's root to the app's main area (the start composer's Where starts there). */
export const RailRootProvider = RailRoot.Provider;

/** The rail's root where the app's frame draws a rail; `undefined` outside the app (a view drawn alone). */
export function useRailRoot(): WorkspaceId | undefined {
	return useContext(RailRoot);
}

/**
 * The rail's model for the app rooted at `root` (`choice`: how the address names the app; the address's `path` and
 * `focus`): one object while what it is made of stays (see the file's head).
 */
export function useRailModel(
	root: WorkspaceId,
	choice: AppChoice,
	path: readonly PathRow[],
	focus: Target | null,
): RailModel {
	const [switches, setSwitches] = useRailSwitches();
	const [opened, setOpened] = useState<ReadonlyMap<WorkspaceId, boolean>>(
		() => new Map(path.map((row) => [row.workspace, true])),
	);
	// A level on the address's path opens the first time the path reaches it; from then on only the person's folds and
	// expansions decide (leaving the path folds nothing). Set while rendering, so the first frame already shows it.
	const unseen = path.filter((row) => !opened.has(row.workspace));
	if (unseen.length > 0) setOpened(new Map([...opened, ...unseen.map((row) => [row.workspace, true] as const)]));
	const expanded = useCallback((workspace: WorkspaceId) => opened.get(workspace) === true, [opened]);
	const toggle = useCallback(
		(workspace: WorkspaceId, open: boolean) => setOpened((before) => new Map(before).set(workspace, open)),
		[],
	);
	const sections = useRegistry(CodingRailSections) ?? NO_SECTIONS;
	const rows = useRegistry(CodingRailRows) ?? NO_ROWS;
	const actions = useRegistry(CodingRailActions) ?? NO_ACTIONS;
	const apps = useRegistry(Apps);
	const iconOf = useKindIcon();
	const names = useNames();
	const appTitle = useMessageText();
	const links = useLinks();
	const act = useMemo<RailActs>(
		() => ({
			setSwitches,
			toggle,
			open: links.open,
			copyLink: (href) => navigator.clipboard.writeText(new URL(href, location.href).href),
		}),
		[setSwitches, toggle, links],
	);
	const rootPath = useSameIds(
		useMemo(() => {
			const at = path.findIndex((row) => row.workspace === root);
			return at === -1 ? [root] : path.slice(0, at + 1).map((row) => row.workspace);
		}, [path, root]),
	);
	const selected =
		focus === null
			? undefined
			: focus.kind === "workspace"
				? focus.workspace
				: focus.kind === "thing"
					? focus.thing
					: undefined;
	const menus = useMemo(
		() => railMenusOf({ root, choice, rows, actions, apps, appTitle, href: links.href, source: FRAME_LEVELS, act }),
		[root, choice, rows, actions, apps, appTitle, links, act],
	);
	return useMemo(
		() =>
			railModelOf({
				root,
				rootPath,
				choice,
				sections,
				rows,
				actions,
				iconOf,
				apps,
				thingName: names.thing,
				appTitle,
				switches,
				expanded,
				selected,
				href: links.href,
				source: FRAME_LEVELS,
				act,
				menus,
			}),
		[
			root,
			rootPath,
			choice,
			sections,
			rows,
			actions,
			iconOf,
			apps,
			names,
			appTitle,
			switches,
			expanded,
			selected,
			links,
			act,
			menus,
		],
	);
}

/**
 * `ids`, or the array given before while it holds the same ids in the same order: a navigation's new path rows give
 * the root level the same path, so its rows stay the same objects.
 */
function useSameIds(ids: readonly WorkspaceId[]): readonly WorkspaceId[] {
	const [kept, setKept] = useState(ids);
	const same = kept.length === ids.length && kept.every((id, at) => id === ids[at]);
	if (!same) setKept(ids);
	return same ? kept : ids;
}

const NO_SECTIONS: readonly CodingRailSection[] = [];
const NO_ROWS: ReadonlyMap<KindName, CodingRailRow> = new Map();
const NO_ACTIONS: readonly never[] = [];

/** What a level no row holds reads: its info and its children, so its first answer carries them. */
const INFO_CHILDREN = ["info", "children"] as const;

/** What a place row (and its open level, the same hold) reads: its info and what the reader may make there. */
const INFO_MAKES = ["info", "makes"] as const;

/** What an open menu reads of a level (a session's own, a level no row holds): its info. */
const INFO = ["info"] as const;

/** The frame's level source (see the file's head): every rail component holds what it draws through it. */
export const FRAME_LEVELS: LevelSource = {
	useLevel: (workspace, path) => {
		const hold = useWorkspace(workspace, INFO_CHILDREN);
		const held = hold.kind === "ready" ? hold.held : undefined;
		// An inert reader has no `makes` (Present gives it): read only where granted, the hold stays ready without it.
		const makes = useWatch(held?.can.present?.makes);
		const facts = useFactsOf(held, makes);
		return useLevelOf(facts, path, held?.data.children.rows);
	},
	useRowLevel: (workspace, path) => {
		const hold = useWorkspace(workspace, INFO_MAKES);
		const held = hold.kind === "ready" ? hold.held : undefined;
		// Watched, not read: its row holds the reference for as long as it shows, and a read would follow `children`
		// that long; a watch ends with the fold.
		const children = useWatch(held?.plain.children)?.rows;
		return useLevelOf(useFactsOf(held, held?.data.makes), path, children);
	},
	useFacts: (workspace) => {
		const hold = useWorkspace(workspace, INFO);
		const held = hold.kind === "ready" ? hold.held : undefined;
		// An inert reader has no `makes` (Present gives it): read only where granted, the hold stays ready without it.
		return useFactsOf(held, useWatch(held?.can.present?.makes));
	},
	useThings: useManagedThings,
	useGrouping: useKindGrouping,
};

/** A held `Workspace` reading its `info` (and maybe more), as the facts use it. */
type InfoHeld = Held<typeof Workspace, readonly ["info"]>;

/**
 * The facts of `held` (none while it isn't ready), with what the reader may make there (`makes`; none where they may
 * make nothing): one object while what the rail reads of them stays, so a report of the level's own activity changes
 * nothing.
 */
function useFactsOf(held: InfoHeld | undefined, makes: readonly KindName[] | undefined): LevelFacts | undefined {
	const info = held?.data.info;
	const { rename, move, hide, share } = held?.can ?? NO_TICKS;
	const may = useMemo<LevelMay>(
		() => ({ rename, move, hide, share: share !== undefined }),
		[rename, move, hide, share],
	);
	// Only what the rail reads of `info`. The root is named by its word, never its stored name.
	const names = useNames();
	const [kind, opensWith, present] = [info?.kind, info?.opensWith, info?.present === true];
	const name = info === undefined ? undefined : names.place(info.kind, info.name);
	return useMemo(
		() =>
			kind === undefined || name === undefined || opensWith === undefined
				? undefined
				: { kind, name, opensWith, present, makes: makes ?? NO_MAKES, may },
		[kind, name, opensWith, present, makes, may],
	);
}

/** No tick granted: a hold not ready. */
const NO_TICKS: Partial<Held<typeof Workspace>["can"]> = {};

const NO_MAKES: readonly KindName[] = [];

/** A level of `facts` at `path` with `children`: one object while all three stay. */
function useLevelOf(
	facts: LevelFacts | undefined,
	path: readonly WorkspaceId[],
	children: HeldLevel["children"],
): HeldLevel | undefined {
	return useMemo(() => (facts === undefined ? undefined : { ...facts, path, children }), [facts, path, children]);
}
