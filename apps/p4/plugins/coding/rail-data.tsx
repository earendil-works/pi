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

import type { KindName, PathRow, ThingId, Workspace, WorkspaceId } from "@earendil-works/p4/v1";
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
import { createContext, useContext, useLayoutEffect, useMemo, useState, useSyncExternalStore } from "react";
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
	type Opening,
	type RailActs,
	type RailModel,
	type RailState,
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
	// The address's choice by value: each navigation names it afresh, the model stays.
	const chosen = choice.app;
	const app = useMemo((): AppChoice => ({ kind: "app", app: chosen }), [chosen]);
	const selected =
		focus === null
			? undefined
			: focus.kind === "workspace"
				? focus.workspace
				: focus.kind === "thing"
					? focus.thing
					: undefined;
	// The frame's one state for its life: made with the address it starts at, so the first frame already shows it.
	const [frame] = useState(() => new FrameState(selected, path));
	// What the main area shows, and a level on the address's path the first time the path reaches it (from then on only
	// the person's folds and expansions decide: leaving the path folds nothing); before the browser draws.
	useLayoutEffect(() => frame.select(selected), [frame, selected]);
	useLayoutEffect(() => frame.reach(path), [frame, path]);
	const state = useMemo(() => stateOf(frame), [frame]);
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
			toggle: frame.toggle,
			open: links.open,
			copyLink: (href) => navigator.clipboard.writeText(new URL(href, location.href).href),
		}),
		[setSwitches, frame, links],
	);
	const rootPath = useSameIds(
		useMemo(() => {
			const at = path.findIndex((row) => row.workspace === root);
			return at === -1 ? [root] : path.slice(0, at + 1).map((row) => row.workspace);
		}, [path, root]),
	);
	const menus = useMemo(
		() => railMenusOf({ root, choice: app, rows, actions, apps, appTitle, links, source: FRAME_LEVELS, act }),
		[root, app, rows, actions, apps, appTitle, links, act],
	);
	return useMemo(
		() =>
			railModelOf({
				root,
				rootPath,
				choice: app,
				sections,
				rows,
				actions,
				iconOf,
				apps,
				thingName: names.thing,
				appTitle,
				switches,
				state,
				links,
				source: FRAME_LEVELS,
				act,
				menus,
			}),
		[root, rootPath, app, sections, rows, actions, iconOf, apps, names, appTitle, switches, state, links, act, menus],
	);
}

/**
 * The rail's state for one frame (see `RailState`): what the main area shows and how each level stands, changed by the
 * frame's address and the person's folds; each row reads its own answer, so a change renders only the rows it changes.
 */
class FrameState {
	#selected: WorkspaceId | ThingId | undefined;
	readonly #openings = new Map<WorkspaceId, Opening>();
	readonly #listeners = new Set<() => void>();

	constructor(selected: WorkspaceId | ThingId | undefined, path: readonly PathRow[]) {
		this.#selected = selected;
		for (const row of path) this.#openings.set(row.workspace, "path");
	}

	/** Follows every change until the returned call (`useSyncExternalStore`). */
	readonly subscribe = (changed: () => void): (() => void) => {
		this.#listeners.add(changed);
		return () => this.#listeners.delete(changed);
	};

	readonly selected = (): WorkspaceId | ThingId | undefined => this.#selected;

	readonly opening = (workspace: WorkspaceId): Opening => this.#openings.get(workspace) ?? "folded";

	/** The main area shows `selected` now. */
	select(selected: WorkspaceId | ThingId | undefined): void {
		if (selected === this.#selected) return;
		this.#selected = selected;
		this.#changed();
	}

	/** The address's path reaches `path`: each level on it the frame never met opens. */
	reach(path: readonly PathRow[]): void {
		const unseen = path.filter((row) => !this.#openings.has(row.workspace));
		if (unseen.length === 0) return;
		for (const row of unseen) this.#openings.set(row.workspace, "path");
		this.#changed();
	}

	/** The person opens or folds level `workspace`. A property: the rail's acts keep it. */
	readonly toggle = (workspace: WorkspaceId, open: boolean): void => {
		this.#openings.set(workspace, open ? "person" : "folded");
		this.#changed();
	};

	#changed(): void {
		for (const changed of this.#listeners) changed();
	}
}

/** `frame` as the rows read it: each answer one row's (see `RailState`). */
function stateOf(frame: FrameState): RailState {
	return {
		useSelected: (key) => useSyncExternalStore(frame.subscribe, () => frame.selected() === key),
		useSelection: () => useSyncExternalStore(frame.subscribe, frame.selected),
		useOpening: (workspace) => useSyncExternalStore(frame.subscribe, () => frame.opening(workspace)),
	};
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

/** What a level its row holds reads when it is open as it mounts: its children too, with the first answer. */
const INFO_MAKES_CHILDREN = ["info", "makes", "children"] as const;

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
	usePathLevel: (workspace, path) => {
		const hold = useWorkspace(workspace, INFO_MAKES_CHILDREN);
		const held = hold.kind === "ready" ? hold.held : undefined;
		return useLevelOf(useFactsOf(held, held?.data.makes), path, held?.data.children.rows);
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
