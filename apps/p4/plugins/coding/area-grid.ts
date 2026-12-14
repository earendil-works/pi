// A session's area as the coding app keeps it (target §20, "The session frame"; §21, "The pane grid"): the pane tree of
// the layout plugin's grid, holding the transcript (`TRANSCRIPT`, never closed) and the views the person or the agent
// opened (a side entry of `SessionParts`, a thing by its id), each view's last piece, the group that last took a view
// other than the transcript (`lastThing`) and the views new to the person (`unseen`). A session's area is bound to one
// of its conversations (the main one, or a subagent's: target §9 "Subagents"), whose transcript it shows; each has its
// own, stored per person, device, session and conversation (the stored page slot `Areas`, a part per `areaPart`) and
// read back by `parseAreaGrid`, a trust boundary. A side entry placed `below` (the terminals) opens the first time in a
// group split under the transcript's, the transcript keeping `TRANSCRIPT_ABOVE_SHARE` of the height; one placed `apart`
// (an open file) in a group split under the group that last took a view, halving it; every other view beside the
// transcript. Where the person moves a view afterwards is kept. Plain data and pure functions: where a view opens
// (`openView`, the placement rule), what the layout's edit changes (`arranged`, applied to the whole stored tree,
// views whose entry the registry lacks included), what a close leaves (`closeViews`), what the address's focused view
// makes of the grid (`withFocused`).

import type { SessionId, ThingId } from "@earendil-works/p4/v1";
import type { ConversationKey } from "@earendil-works/p4/v1/harness";
import {
	activatePane,
	applyPaneEdit,
	closePanes,
	groupOf,
	groupsOf,
	keepPanes,
	openPane,
	type PaneEdit,
	type PaneGroupId,
	type PaneId,
	type PaneNode,
	panesOf,
	paneTree,
	parsePaneTree,
	splitPane,
} from "@earendil-works/p4/v1/web/layout";
import type { SidePlacement } from "@earendil-works/p4/v1/web/transcript";
import { codingWeb } from "./web-plugin.ts";

/** A view of the area other than the transcript, with its last piece. */
export type AreaView =
	| { readonly kind: "part"; readonly part: string; readonly piece: readonly string[] }
	| { readonly kind: "thing"; readonly thing: ThingId; readonly piece: readonly string[] };

/**
 * A session's area: the pane tree, each view by its pane id, the group that last took a view other than the transcript
 * (`null`: none yet, or it went), and the views not shown to the person since they opened (by pane id).
 */
export type AreaGrid = {
	readonly tree: PaneNode;
	readonly views: Readonly<Record<PaneId, AreaView>>;
	readonly lastThing: PaneGroupId | null;
	readonly unseen: readonly PaneId[];
};

/** A session's area as its frame holds it: the stored value and its change (`usePageSlot(Areas, …)`). */
export type StoredArea = readonly [area: AreaGrid, set: (area: AreaGrid) => void];

/** The transcript's pane id. */
export const TRANSCRIPT = "transcript" as PaneId;

/** An area of the transcript alone: what a session shows before anything opened in it. */
export const FRESH_AREA: AreaGrid = {
	tree: paneTree([TRANSCRIPT]),
	views: {},
	lastThing: null,
	unseen: [],
};

/** The transcript's share of the area when the first view splits off to its right. */
export const TRANSCRIPT_SHARE = 0.6;

/**
 * The person's session areas on this device, a part per session and conversation (`areaPart`), read back by
 * `parseAreaGrid`: what a session shows before anything opened in it is `FRESH_AREA`.
 */
export const Areas = codingWeb.pageSlot("area", {
	initial: FRESH_AREA,
	stored: { version: 1, parse: parseAreaGrid },
});

/**
 * The part of `Areas` for session `session`'s conversation `conversation` (`null`: the main one): the session's id,
 * then a subagent's `:<conversation>` (a session's id and a conversation's key hold no `:`).
 */
export function areaPart(session: SessionId, conversation: ConversationKey | null): string {
	return conversation === null ? session : `${session}:${conversation}`;
}

/** The pane id of a view: `side:<part>`, or `thing:<thing>`. */
export function paneOfView(view: AreaView): PaneId {
	// Made here: the area's pane ids.
	return (view.kind === "part" ? `side:${view.part}` : `thing:${view.thing}`) as PaneId;
}

/**
 * `grid` with `view` opened (the placement rule): a view open already stays where it is, active in its group when
 * `focus`; else one `placement`d `below` goes into a new group split under the transcript's group (`belowTranscript`),
 * any other into the group that last took a view other than the transcript, else into the first group without the
 * transcript: as a tab, or, `placement`d `apart`, into a new group split under that group, halving it (`underGroup`);
 * else (the first time) into a group split off to the transcript's right, the transcript keeping `TRANSCRIPT_SHARE`. A
 * new tab is active when `focus`, or when its group isn't `focusedGroup` (the one the person looks at keeps what it
 * shows); without `focus` the view is unseen until shown. Its piece is `view`'s. `placement` left out: `beside`.
 */
export function openView(
	grid: AreaGrid,
	view: AreaView,
	options: {
		readonly focus: boolean;
		readonly focusedGroup: PaneGroupId | undefined;
		readonly placement?: SidePlacement;
	},
): AreaGrid {
	const pane = paneOfView(view);
	const views = { ...grid.views, [pane]: view };
	if (groupOf(grid.tree, pane) !== undefined)
		return { ...grid, views, tree: options.focus ? activatePane(grid.tree, pane) : grid.tree };
	const unseen = options.focus ? grid.unseen : [...grid.unseen, pane];
	// A view under the transcript is no group's other views join: the last group stays the one beside.
	if (options.placement === "below") return { ...grid, views, tree: belowTranscript(grid.tree, pane), unseen };
	const groups = groupsOf(grid.tree);
	const into =
		groups.find((group) => group.paneGroup === grid.lastThing) ??
		groups.find((group) => !group.tabs.includes(TRANSCRIPT));
	// A view apart from the last group's keeps it in sight (the Files pane above the file it opened); its own group is
	// no group's other views join either.
	if (options.placement === "apart" && into !== undefined)
		return { ...grid, views, tree: underGroup(grid.tree, into.paneGroup, pane), unseen };
	const tree =
		into === undefined
			? firstSplit(openPane(grid.tree, pane, TRANSCRIPT))
			: withTab(grid.tree, into.paneGroup, pane, options.focus || into.paneGroup !== options.focusedGroup);
	return { ...grid, tree, views, lastThing: groupOf(tree, pane)!.paneGroup, unseen };
}

/** The transcript's share of the height when a view placed `below` splits off under it. */
export const TRANSCRIPT_ABOVE_SHARE = 0.65;

/**
 * `tree` with `pane` in a new group under the transcript's, the transcript's group keeping `TRANSCRIPT_ABOVE_SHARE`
 * of what the two hold. The layout splits only a pane already in the tree (`splitPane`): `pane` is opened first, and
 * every group's tab in use is put back after, as opening and moving it on changed the tab in use of the group it
 * passed through.
 */
function belowTranscript(tree: PaneNode, pane: PaneId): PaneNode {
	const transcript = groupOf(tree, TRANSCRIPT)!.paneGroup;
	const placed = splitPane(openPane(tree, pane, TRANSCRIPT), pane, transcript, "bottom");
	const restored = groupsOf(tree).reduce(
		(next, group) => (group.active === null ? next : activatePane(next, group.active)),
		placed,
	);
	return withShare(restored, transcript, groupOf(restored, pane)!.paneGroup, TRANSCRIPT_ABOVE_SHARE);
}

/**
 * `tree` with `pane` in a new group split under group `group`, each half its height, `group` keeping its tab in use:
 * `pane` joins it as a tab not in use first, as the layout splits only a pane already in the tree (`splitPane`).
 */
function underGroup(tree: PaneNode, group: PaneGroupId, pane: PaneId): PaneNode {
	return splitPane(withTab(tree, group, pane, false), pane, group, "bottom");
}

/** `tree` with the split holding groups `first` and `second` side by side giving `first` `share` of their two shares. */
function withShare(tree: PaneNode, first: PaneGroupId, second: PaneGroupId, share: number): PaneNode {
	if (tree.kind === "group") return tree;
	const at = tree.children.findIndex((child) => child.kind === "group" && child.paneGroup === first);
	const next = tree.children[at + 1];
	if (at >= 0 && next?.kind === "group" && next.paneGroup === second) {
		const sizes = [...tree.sizes];
		const both = sizes[at]! + sizes[at + 1]!;
		sizes[at] = both * share;
		sizes[at + 1] = both * (1 - share);
		return { ...tree, sizes };
	}
	return { ...tree, children: tree.children.map((child) => withShare(child, first, second, share)) };
}

/** `tree` (the transcript's group split in two by `openPane`) with the transcript keeping its share. */
function firstSplit(tree: PaneNode): PaneNode {
	return tree.kind === "split" ? { ...tree, sizes: [TRANSCRIPT_SHARE, 1 - TRANSCRIPT_SHARE] } : tree;
}

/** `tree` with `pane` as the last tab of group `group`, active there when `active`. */
function withTab(tree: PaneNode, group: PaneGroupId, pane: PaneId, active: boolean): PaneNode {
	if (tree.kind === "split")
		return { ...tree, children: tree.children.map((child) => withTab(child, group, pane, active)) };
	if (tree.paneGroup !== group) return tree;
	return { ...tree, tabs: [...tree.tabs, pane], active: active ? pane : tree.active };
}

/**
 * `grid` with the person's arrangement `edit` (a tab shown, a drag, a split, a resize) applied by id to its whole
 * tree (a view hidden from the layout, its entry's plugin away, keeps its place): a view other than the transcript
 * moved into another group makes that group the one that last took a view; the transcript moving changes nothing of
 * that. `grid` itself when the edit changes nothing (it no longer fits the tree).
 */
export function arranged(grid: AreaGrid, edit: PaneEdit): AreaGrid {
	const tree = applyPaneEdit(grid.tree, edit);
	if (tree === grid.tree) return grid;
	if ((edit.kind !== "move" && edit.kind !== "split") || edit.pane === TRANSCRIPT) return { ...grid, tree };
	const into = groupOf(tree, edit.pane)?.paneGroup;
	const moved = into !== undefined && into !== groupOf(grid.tree, edit.pane)?.paneGroup;
	return { ...grid, tree, lastThing: moved ? into : grid.lastThing };
}

/**
 * `grid` without the views `closed` (the transcript is never closed), and where the focus goes from `focused` (see the
 * layout's `closePanes`; the transcript when nothing else is left).
 */
export function closeViews(
	grid: AreaGrid,
	closed: readonly PaneId[],
	focused: PaneId,
): { readonly grid: AreaGrid; readonly focus: PaneId } {
	const gone = new Set(closed.filter((pane) => pane !== TRANSCRIPT));
	const next = closePanes(grid.tree, [...gone], focused);
	const views = Object.fromEntries(viewEntries(grid).filter(([pane]) => !gone.has(pane)));
	const lastThing = groupsOf(next.tree).some((group) => group.paneGroup === grid.lastThing) ? grid.lastThing : null;
	const unseen = grid.unseen.filter((pane) => !gone.has(pane));
	return { grid: { ...grid, tree: next.tree, views, lastThing, unseen }, focus: next.focus ?? TRANSCRIPT };
}

/** What the address focuses in a session's area: the transcript, or a view. */
export type AreaFocus = { readonly kind: "transcript" } | { readonly kind: "view"; readonly view: AreaView };

/**
 * `grid` with the address's focus in it: the transcript, active in its group, or a view, active in its group, shown (no
 * longer unseen), its piece the address's (a view not open opens by the placement rule, at `placement`, left out:
 * `beside`). `grid` itself when nothing changes, so the stored grid is written only on a change.
 */
export function withFocused(grid: AreaGrid, focus: AreaFocus, placement?: SidePlacement): AreaGrid {
	if (focus.kind === "transcript") {
		const group = groupOf(grid.tree, TRANSCRIPT);
		if (group?.active === TRANSCRIPT) return grid;
		return { ...grid, tree: activatePane(grid.tree, TRANSCRIPT) };
	}
	const focused = focus.view;
	const pane = paneOfView(focused);
	const group = groupOf(grid.tree, pane);
	const kept = grid.views[pane];
	if (group?.active === pane && kept !== undefined && sameView(kept, focused) && !grid.unseen.includes(pane))
		return grid;
	const opened = openView(grid, focused, { focus: true, focusedGroup: undefined, placement });
	return { ...opened, unseen: opened.unseen.filter((each) => each !== pane) };
}

/** `grid` with `pane` shown to the person (no longer unseen); `grid` itself when it wasn't. */
export function seen(grid: AreaGrid, pane: PaneId): AreaGrid {
	return grid.unseen.includes(pane) ? { ...grid, unseen: grid.unseen.filter((each) => each !== pane) } : grid;
}

/** `grid` with the view `pane`'s piece `piece` (a view not open: `grid` itself). */
export function withPiece(grid: AreaGrid, pane: PaneId, piece: readonly string[]): AreaGrid {
	const view = grid.views[pane];
	return view === undefined || samePiece(view.piece, piece)
		? grid
		: { ...grid, views: { ...grid.views, [pane]: { ...view, piece } } };
}

/** `grid`'s views with their pane ids. */
export function viewEntries(grid: AreaGrid): [PaneId, AreaView][] {
	// The record's keys are its views' pane ids.
	return Object.entries(grid.views) as [PaneId, AreaView][];
}

/** Whether `a` and `b` are the same view at the same piece, field by field. */
function sameView(a: AreaView, b: AreaView): boolean {
	if (!samePiece(a.piece, b.piece)) return false;
	return a.kind === "part" ? b.kind === "part" && a.part === b.part : b.kind === "thing" && a.thing === b.thing;
}

/** Whether two pieces hold the same segments, in order. */
export function samePiece(a: readonly string[], b: readonly string[]): boolean {
	return a === b || (a.length === b.length && a.every((segment, at) => segment === b[at]));
}

/**
 * A stored area read back (a trust boundary: storage holds whatever any version wrote): its tree, which must hold the
 * transcript, and each view whose key is its own pane id with a value of the right shape; only views both name are
 * kept, and a last group or an unseen view only where it still is. `undefined`: no area (the fresh one is shown).
 */
export function parseAreaGrid(value: unknown): AreaGrid | undefined {
	if (typeof value !== "object" || value === null) return undefined;
	const { tree, views, lastThing, unseen } = value as Record<string, unknown>;
	const parsed = parsePaneTree(tree);
	if (parsed === undefined || typeof views !== "object" || views === null) return undefined;
	const read: Record<PaneId, AreaView> = {};
	for (const [key, stored] of Object.entries(views)) {
		const view = storedView(stored);
		if (view !== undefined && paneOfView(view) === key) read[key as PaneId] = view;
	}
	const kept = keepPanes(parsed, (pane) => pane === TRANSCRIPT || Object.hasOwn(read, pane));
	if (kept === null || groupOf(kept, TRANSCRIPT) === undefined) return undefined;
	const panes = new Set(panesOf(kept));
	const groups = new Set(groupsOf(kept).map((group) => group.paneGroup));
	return {
		tree: kept,
		views: Object.fromEntries(Object.entries(read).filter(([pane]) => panes.has(pane as PaneId))),
		// A group id read back where the tree has it.
		lastThing:
			typeof lastThing === "string" && groups.has(lastThing as PaneGroupId) ? (lastThing as PaneGroupId) : null,
		unseen: Array.isArray(unseen) ? unseen.filter((pane): pane is PaneId => panes.has(pane)) : [],
	};
}

/** A stored view, or `undefined` when it isn't one. */
function storedView(value: unknown): AreaView | undefined {
	if (typeof value !== "object" || value === null) return undefined;
	const { kind, part, thing, piece } = value as Record<string, unknown>;
	if (!Array.isArray(piece) || !piece.every((segment) => typeof segment === "string")) return undefined;
	if (kind === "part") return typeof part === "string" && part !== "" ? { kind, part, piece } : undefined;
	// A thing's id this code stored, read back as one.
	return kind === "thing" && typeof thing === "string" && thing !== ""
		? { kind, thing: thing as ThingId, piece }
		: undefined;
}
