// Super Admin's stored grid (target §21, "Super Admin", "The pane grid"): the pane tree and each tab's state (its face,
// and its last view face with that view's piece), as `useStoredGrid` keeps it per person, device and the path Super
// Admin is opened on; what the address's focused tab makes of it (`withFocused`; one tab per thing, whichever workspace
// it is seen from: `thingTab`); the key it is stored under (`adminGridKey`); and the grid read back from storage
// (`parseGrid`, a trust boundary).

import type { ViewId, WorkspaceId } from "@earendil-works/p4/v1";
import {
	activatePane,
	groupOf,
	keepPanes,
	openPane,
	type PaneId,
	type PaneNode,
	panesOf,
	paneTree,
	parsePaneTree,
} from "@earendil-works/p4/v1/web";
import { type TabFace, type TabKey, tabOf } from "./admin-route.ts";
import { adminPlugin } from "./plugin.ts";

/**
 * A tab's stored state: whether it shows its Settings face, and its last view face (the view's id, `undefined` until
 * one was resolved, and that view's piece), so a switch back to View restores it.
 */
export type TabState = {
	readonly settings: boolean;
	readonly view: ViewId | undefined;
	readonly piece: readonly string[];
};

/** Super Admin's stored grid: the pane tree, and each tab's state by its key's text (its pane id). */
export type AdminGrid = { readonly tree: PaneNode; readonly tabs: Readonly<Record<PaneId, TabState>> };

/** The admin plugin's name for its stored grids (`adminGridKey`). */
const GRID = adminPlugin.id("grid");

/**
 * The key Super Admin's grid is stored under (`useStoredGrid`'s keys are every host's): the admin plugin's name for it,
 * then `:` (no name holds one, so no other plugin's name makes this key) and the workspace Super Admin is opened on, or
 * `home` (a workspace's id is a UUID: never `home`).
 */
export function adminGridKey(workspace: WorkspaceId | undefined): string {
	return `${GRID}:${workspace ?? "home"}`;
}

/** The focused tab as the address names it: its key, its face (`undefined` until resolved) and its view's piece. */
export type FocusedTab = {
	readonly pane: PaneId;
	readonly tab: TabKey;
	readonly face: TabFace | undefined;
	readonly piece: readonly string[];
};

/** `grid`'s tabs with their pane ids, in the record's order. */
export function tabEntries(grid: AdminGrid): [PaneId, TabState][] {
	// The record's keys are its tabs' pane ids.
	return Object.entries(grid.tabs) as [PaneId, TabState][];
}

/** The Settings face. */
export const SETTINGS: TabFace = { kind: "settings" };

/** An empty grid: one group with no tabs. */
export const EMPTY: AdminGrid = { tree: paneTree([]), tabs: {} };

/** A stored tab's face and piece: Settings, its last view with that view's piece, or unresolved. */
export function storedFace(state: TabState): { readonly face: TabFace | undefined; readonly piece: readonly string[] } {
	if (state.settings) return { face: SETTINGS, piece: [] };
	return state.view === undefined
		? { face: undefined, piece: [] }
		: { face: { kind: "view", view: state.view }, piece: state.piece };
}

/** Whether two faces are the same, field by field. */
export function sameFace(a: TabFace | undefined, b: TabFace | undefined): boolean {
	if (a === undefined || b === undefined) return a === b;
	return a.kind === "settings" ? b.kind === "settings" : b.kind === "view" && a.view === b.view;
}

/** A tab whose face is not resolved yet. */
const UNRESOLVED: TabState = { settings: false, view: undefined, piece: [] };

/** `state` showing `face` with `piece`: the Settings face keeps the last view and its piece, a view takes `piece`. */
export function withFace(state: TabState, face: TabFace, piece: readonly string[]): TabState {
	return face.kind === "settings"
		? { settings: true, view: state.view, piece: state.piece }
		: { settings: false, view: face.view, piece };
}

/**
 * `grid` with the focused tab in it, active in its group, its state the address's (an unresolved face keeps what was
 * stored); `grid` itself when nothing changes, so the stored grid is written only on a change. A thing open in a tab
 * under another key (seen from another workspace) is that tab, taking the address's key: one thing, one tab.
 */
export function withFocused(start: AdminGrid, focused: FocusedTab): AdminGrid {
	const other = start.tabs[focused.pane] === undefined ? thingTab(start, focused.pane) : undefined;
	const grid = other === undefined ? start : renamed(start, other, focused.pane);
	const old = grid.tabs[focused.pane];
	const state: TabState =
		focused.face === undefined ? (old ?? UNRESOLVED) : withFace(old ?? UNRESOLVED, focused.face, focused.piece);
	const group = groupOf(grid.tree, focused.pane);
	// A new tab goes into the first group (the layout's `openPane` with no anchor).
	const tree =
		group === undefined
			? openPane(grid.tree, focused.pane)
			: group.active === focused.pane
				? grid.tree
				: activatePane(grid.tree, focused.pane);
	const same =
		old !== undefined &&
		old.settings === state.settings &&
		old.view === state.view &&
		samePiece(old.piece, state.piece);
	if (tree === grid.tree && same) return grid;
	return { tree, tabs: { ...grid.tabs, [focused.pane]: state } };
}

/** The key another tab of the thing tab `key` names is open under (`undefined`: none, or `key` names no thing). */
export function thingTab(grid: AdminGrid, key: PaneId): PaneId | undefined {
	const tab = tabOf(key);
	if (tab?.kind !== "thing") return undefined;
	return tabEntries(grid).find(([other]) => {
		const open = tabOf(other);
		return other !== key && open?.kind === "thing" && open.thing === tab.thing;
	})?.[0];
}

/** `grid` with tab `from` renamed `to`, in its place in the tree, its state kept. */
function renamed(grid: AdminGrid, from: PaneId, to: PaneId): AdminGrid {
	const { [from]: state, ...tabs } = grid.tabs;
	return { tree: renamedPane(grid.tree, from, to), tabs: { ...tabs, [to]: state } };
}

/** `node` with pane `from` named `to` (in its group's tabs and as its active pane). */
function renamedPane(node: PaneNode, from: PaneId, to: PaneId): PaneNode {
	if (node.kind === "split") return { ...node, children: node.children.map((child) => renamedPane(child, from, to)) };
	return {
		...node,
		tabs: node.tabs.map((pane) => (pane === from ? to : pane)),
		active: node.active === from ? to : node.active,
	};
}

/** Whether two pieces hold the same segments, in order. */
export function samePiece(a: readonly string[], b: readonly string[]): boolean {
	return a === b || (a.length === b.length && a.every((segment, at) => segment === b[at]));
}

/**
 * A stored grid read back (a trust boundary: storage holds whatever any version wrote): its tree, and each tab whose
 * key is a tab's with a state of the right shape; only tabs both name are kept.
 */
export function parseGrid(value: unknown): AdminGrid | undefined {
	if (typeof value !== "object" || value === null) return undefined;
	const { tree, tabs } = value as Record<string, unknown>;
	const parsed = parsePaneTree(tree);
	if (parsed === undefined || typeof tabs !== "object" || tabs === null) return undefined;
	const states: Record<PaneId, TabState> = {};
	for (const [key, state] of Object.entries(tabs)) {
		const read = stateOf(state);
		// A stored key that names a tab is that tab's pane id.
		if (tabOf(key) !== undefined && read !== undefined) states[key as PaneId] = read;
	}
	const kept = keepPanes(parsed, (key) => Object.hasOwn(states, key)) ?? paneTree([]);
	const panes = new Set(panesOf(kept));
	// The record's keys are its tabs' pane ids.
	const entries = Object.entries(states) as [PaneId, TabState][];
	return { tree: kept, tabs: Object.fromEntries(entries.filter(([key]) => panes.has(key))) };
}

/** A stored tab state, or `undefined` when it isn't one. */
function stateOf(value: unknown): TabState | undefined {
	if (typeof value !== "object" || value === null) return undefined;
	const { settings, view, piece } = value as Record<string, unknown>;
	if (typeof settings !== "boolean" || !(view === undefined || typeof view === "string")) return undefined;
	if (!Array.isArray(piece) || !piece.every((segment) => typeof segment === "string")) return undefined;
	// A view id this code stored, read back as one.
	return { settings, view: view as ViewId | undefined, piece };
}
