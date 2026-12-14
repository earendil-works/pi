// The rail's data (target §20, "The rail"): the app's frame keeps what outlives the rail's components (the things
// switch, which levels are open, the composed registries) and makes the rail's model of it (`useRailModel`,
// `railModelOf`); the rail's components hold what they draw, through the model's level source, the frame's here
// (`FRAME_LEVELS`): a level while it is open (the root's and an inert level's `Workspace` reading its `children`; a
// present place's, which its row holds already, watching them, so a fold stops them; an open level reads only what it
// draws: whether the reader is present there, and its children), a present place row's own `Workspace` while the row
// shows (its `info` and `makes`: its "+" and the app it opens in), with things on an open level's management listing
// and the kinds' data their groups are made from, and an open menu's levels; each answers its hold's states, so a
// refused or failed level says so. The rail stays mounted (the phone's drawer keeps it while closed), so closing and
// reopening the drawer sends nothing. Expansion is page state (a page slot per rail root and level, so it outlives a
// reload of the coding plugin): a level on the address's path opens when the path first reaches it, then only the
// person's folds and expansions decide. What the main area shows is matched
// to the rows as a workspace, or as a thing at the place it is shown in (`RailSelection`).

import type { KindName, PathRow, Workspace, WorkspaceId } from "@earendil-works/p4/v1";
import {
	type AppChoice,
	Apps,
	type Held,
	type Hold,
	plugin,
	slotOf,
	type Target,
	useHost,
	useKindGrouping,
	useKindIcon,
	useLinks,
	useManagedThings,
	useMessageText,
	useNames,
	usePageSlot,
	useRegistry,
	useWatch,
	useWorkspace,
} from "@earendil-works/p4/v1/web";
import {
	createContext,
	useCallback,
	useContext,
	useLayoutEffect,
	useMemo,
	useState,
	useSyncExternalStore,
} from "react";
import {
	CodingRailActions,
	type CodingRailRow,
	CodingRailRows,
	type CodingRailSection,
	CodingRailSections,
} from "./contract.web.ts";
import {
	type HeldLevel,
	isSelected,
	type LevelAnswer,
	type LevelFacts,
	type LevelMay,
	type LevelSource,
	type Opening,
	type RailActs,
	type RailModel,
	type RailSelection,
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
	const selected = useSelection(focus);
	const host = useHost();
	// What the main area shows, mirrored from the address for the rows (each reads whether it is the one): made with
	// the address it starts at, so the first frame already shows it.
	const [frame] = useState(() => new Selected(selected));
	useLayoutEffect(() => frame.select(selected), [frame, selected]);
	// A level on the address's path opens the first time the path reaches it (from then on only the person's folds and
	// expansions decide: leaving the path folds nothing); before the browser draws.
	useLayoutEffect(() => {
		for (const row of path) {
			const opening = slotOf(host, RailOpenings, openingKey(root, row.workspace));
			if (opening.read() === undefined) opening.set("path");
		}
	}, [host, root, path]);
	const toggle = useCallback(
		(workspace: WorkspaceId, open: boolean) =>
			slotOf(host, RailOpenings, openingKey(root, workspace)).set(open ? "person" : "folded"),
		[host, root],
	);
	const state = useMemo(() => stateOf(frame, root), [frame, root]);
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
			copyLink: (href) => navigator.clipboard.writeText(new URL(href, location.href).href),
		}),
		[setSwitches, toggle],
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

/** What `focus` shows as the rail's rows match it (`RailSelection`): one object while its ids stay. */
function useSelection(focus: Target | null): RailSelection | undefined {
	const kind = focus?.kind;
	const workspace = focus?.workspace;
	const thing = focus?.kind === "thing" ? focus.thing : undefined;
	return useMemo(
		(): RailSelection | undefined =>
			workspace === undefined
				? undefined
				: kind === "workspace"
					? { kind, workspace }
					: thing !== undefined
						? { kind: "thing", workspace, thing }
						: undefined,
		[kind, workspace, thing],
	);
}

/**
 * How each level stands in the rail (`Opening`), per rail root and level: page state, so a reload of the coding plugin
 * keeps the folds (none yet: folded, or opened when the address's path reaches it).
 */
const RailOpenings = plugin("pi.coding").pageSlot<Opening | undefined>("rail-opening", { initial: undefined });

/** The part of `RailOpenings` level `workspace` of the rail rooted at `root` keeps. */
function openingKey(root: WorkspaceId, workspace: WorkspaceId): string {
	return `${root}:${workspace}`;
}

/**
 * What the main area shows, for one frame: the address's focus mirrored where each row reads its own answer (a copy of
 * the prop kept on purpose: a click renders only the two rows whose answer changed, never the whole rail).
 */
class Selected {
	#selected: RailSelection | undefined;
	readonly #listeners = new Set<() => void>();

	constructor(selected: RailSelection | undefined) {
		this.#selected = selected;
	}

	/** Follows every change until the returned call (`useSyncExternalStore`). */
	readonly subscribe = (changed: () => void): (() => void) => {
		this.#listeners.add(changed);
		return () => this.#listeners.delete(changed);
	};

	readonly selected = (): RailSelection | undefined => this.#selected;

	/** The main area shows `selected` now. */
	select(selected: RailSelection | undefined): void {
		if (selected === this.#selected) return;
		this.#selected = selected;
		for (const changed of this.#listeners) changed();
	}
}

/** The frame's state as the rows read it (see `RailState`): each answer one row's. */
function stateOf(frame: Selected, root: WorkspaceId): RailState {
	return {
		useSelected: (row) => useSyncExternalStore(frame.subscribe, () => isSelected(row, frame.selected())),
		useSelectedAmong: (rows) =>
			useSyncExternalStore(frame.subscribe, () => rows.some((row) => isSelected(row, frame.selected()))),
		useOpening: (workspace) => usePageSlot(RailOpenings, openingKey(root, workspace))[0] ?? "folded",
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

/** What an open level no row holds reads: its info (whether the reader is present there) and its children. */
const INFO_CHILDREN = ["info", "children"] as const;

/** What a workspace's facts read (a place row's own, an open menu's levels): its info; its `makes` watched. */
const INFO = ["info"] as const;

/** The frame's level source (see the file's head): every rail component holds what it draws through it. */
export const FRAME_LEVELS: LevelSource = {
	useLevel: (workspace, path) => {
		const hold = useWorkspace(workspace, INFO_CHILDREN);
		const held = hold.kind === "ready" ? hold.held : undefined;
		return useAnswer(hold, useHeldLevel(path, held?.data.info.present, held?.data.children.rows));
	},
	useRowLevel: (workspace, path) => {
		const hold = useWorkspace(workspace, INFO);
		const held = hold.kind === "ready" ? hold.held : undefined;
		// Watched, not read: its row holds the reference for as long as it shows, and a read would follow `children`
		// that long; a watch ends with the fold.
		const children = useWatch(held?.plain.children)?.rows;
		return useAnswer(hold, useHeldLevel(path, held?.data.info.present, children));
	},
	usePathLevel: (workspace, path) => {
		const hold = useWorkspace(workspace, INFO_CHILDREN);
		const held = hold.kind === "ready" ? hold.held : undefined;
		return useAnswer(hold, useHeldLevel(path, held?.data.info.present, held?.data.children.rows));
	},
	useFacts: (workspace) => {
		const hold = useWorkspace(workspace, INFO);
		const held = hold.kind === "ready" ? hold.held : undefined;
		// An inert reader has no `makes` (Present gives it): read only where granted, the hold stays ready without it.
		return useAnswer(hold, useFactsOf(held, useWatch(held?.can.present?.makes)));
	},
	useThings: useManagedThings,
	useGrouping: useKindGrouping,
};

/**
 * `hold`'s answer (see `LevelAnswer`), ready with `value` once it is made (`undefined` meanwhile: loading): one object
 * while the hold's state and `value` stay.
 */
function useAnswer<T>(hold: HoldStates, value: T | undefined): LevelAnswer<T> {
	const notReady = hold.kind === "ready" ? undefined : hold;
	return useMemo((): LevelAnswer<T> => {
		switch (notReady?.kind) {
			case undefined:
				return value === undefined ? LOADING : { kind: "ready", value };
			case "loading":
				return LOADING;
			case "unavailable":
				return { kind: "unavailable", why: notReady.why };
			case "failed":
				return { kind: "failed", error: notReady.error };
		}
	}, [notReady, value]);
}

/** A `Workspace` hold's states, whatever it reads (only its state is looked at). */
type HoldStates = { readonly kind: "ready" } | Exclude<Hold<typeof Workspace>, { readonly kind: "ready" }>;

const LOADING = { kind: "loading" } as const;

/** A held level at `path` (`present` and `children` once read): one object while all three stay. */
function useHeldLevel(
	path: readonly WorkspaceId[],
	present: boolean | undefined,
	children: HeldLevel["children"],
): HeldLevel | undefined {
	return useMemo(() => (present === undefined ? undefined : { path, present, children }), [path, present, children]);
}

/** A held `Workspace` reading its `info` (and maybe more), as the facts use it. */
type InfoHeld = Held<typeof Workspace, readonly ["info"]>;

/**
 * The facts of `held` (none while it isn't ready), with what the reader may make there (`makes`; none where they may
 * make nothing): one object while what the rail reads of them stays, so a change of what it doesn't read (the level's
 * parent, Private, its things from above) changes nothing.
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
