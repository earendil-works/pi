// A session's area as the coding app keeps it (target §20, "The session frame"; §21, "The pane grid"): the pane tree of
// the layout plugin's grid, holding the transcript (`TRANSCRIPT`, never closed) and the views the person or the agent
// opened (a side entry of `SessionParts`, one view each but a view per piece for an entry with a tab per piece, a thing
// by its id), each view's last piece, the group that last took a view other than the transcript (`lastThing`), the
// views new to the person (`unseen`), the panes in the order the person last focused them (`recent`, the most recent
// first: where the focus goes back to when the focused view closes); which tab of a group is pending (a preview the
// next pending open there takes the place of, until the person keeps it) is the tree's (`PaneGroup.pending`). A
// session's area shows its main conversation's transcript; it is stored per person, device and session (the stored page slot `Areas`, a part per
// session) and read back by `parseAreaGrid`, a trust boundary. A side entry placed `below` (the terminals) opens the first time in a
// group split under the transcript's, the transcript keeping `TRANSCRIPT_ABOVE_SHARE` of the height; one placed
// `grouped` (an open file) with its entry's other tabs, else in a group split off right beside the transcript's; every
// other view beside the transcript. A view the person adds from a group's "+" menu goes into that group as a tab,
// except from the transcript's group, which keeps the transcript to itself: there it takes its entry's placement from
// that group, `below` in a group split under it, any other beside it (a tab of the group right of it, else a group
// split off to its right). Where the person moves a view afterwards is kept. Plain data and pure functions:
// where a view opens (`openView`, the placement rule), what the layout's edit changes (`arranged`, applied to the whole
// stored tree, views whose entry the registry lacks included), what a close leaves and where the focus goes back to
// (`closeViews`), what the address's focused view makes of the grid (`withFocused`).

import type { ThingId } from "@earendil-works/pi-roam/v1";
import {
	activatePane,
	applyPaneEdit,
	closePanes,
	groupOf,
	groupsOf,
	keepPane,
	keepPanes,
	markPending,
	openPane,
	openPending,
	type PaneEdit,
	type PaneGroup,
	type PaneGroupId,
	type PaneId,
	type PaneNode,
	panesOf,
	paneTree,
	parsePaneTree,
	splitPane,
} from "@earendil-works/pi-roam/v1/web/layout";
import type { SidePlacement, SideTabs } from "@earendil-works/pi-roam/v1/web/transcript";
import { codingWeb } from "./web-plugin.ts";

/**
 * A view of the area other than the transcript, with its last piece; a side entry's with its tabs (`SideTabs`: one, or
 * one per piece).
 */
export type AreaView =
	| { readonly kind: "part"; readonly part: string; readonly tabs: SideTabs; readonly piece: readonly string[] }
	| { readonly kind: "thing"; readonly thing: ThingId; readonly piece: readonly string[] };

/**
 * A session's area: the pane tree, each view by its pane id, the group that last took a view other than the transcript
 * (`null`: none yet, or it went), the views not shown to the person since they opened (by pane id), and the panes of
 * the tree the address focused, the most recent first (a pane once, the transcript among them; one never focused, as an
 * agent's open leaves it, not at all).
 */
export type AreaGrid = {
	readonly tree: PaneNode;
	readonly views: Readonly<Record<PaneId, AreaView>>;
	readonly lastThing: PaneGroupId | null;
	readonly unseen: readonly PaneId[];
	readonly recent: readonly PaneId[];
};

/** How a view opens: as its group's pending tab, or kept (a pending one so opened is kept). */
export type OpenTab = "pending" | "kept";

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
	recent: [],
};

/** The transcript's share of the area when the first view splits off to its right. */
export const TRANSCRIPT_SHARE = 0.6;

/**
 * The person's session areas on this device, a part per session (its id), read back by
 * `parseAreaGrid`: what a session shows before anything opened in it is `FRESH_AREA`. Version 1: a side entry's `tabs`,
 * a group's pending tab in the tree and the panes focused last read back as their defaults where a record lacks them,
 * and code that can't name them drops only those (a file's tab, the pending mark, the order); a new version would drop
 * every person's layout instead.
 */
export const Areas = codingWeb.pageSlot("area", {
	initial: FRESH_AREA,
	stored: { version: 1, parse: parseAreaGrid },
});

/**
 * The pane id of a view: `side:<part>`, a side entry with a tab per piece `side:<part>/<piece…>` (each segment
 * URI-encoded, so no segment's `/` joins two), or `thing:<thing>`.
 */
export function paneOfView(view: AreaView): PaneId {
	// Made here: the area's pane ids.
	if (view.kind === "thing") return `thing:${view.thing}` as PaneId;
	if (view.tabs === "one") return `side:${view.part}` as PaneId;
	return `side:${[view.part, ...view.piece.map(encodeURIComponent)].join("/")}` as PaneId;
}

/**
 * `grid` with `view` opened (the placement rule): a view open already stays where it is, active in its group when
 * `focus`, and opened `kept` it is kept (no longer its group's pending tab). One the person picked from group `group`'s
 * "+" menu (where `group` names one of the tree's) opens from that group (`openPicked`). Else it goes into the group the
 * rule picks (`groupFor`): one `placement`d `below` into a new group split under the transcript's (`belowGroup`); one
 * `placement`d `grouped` as a tab of the group holding its entry's other tabs, else into a new group split off right
 * beside the transcript's (`besideGroup`); any other as a tab of the group that last took a view other than the
 * transcript, else of the first group without the transcript, else (the first time) into a group split off to the
 * transcript's right, the transcript keeping `TRANSCRIPT_SHARE`. Opened `pending`, it is its group's pending tab (the
 * layout's `openPending`): in the place of that group's pending tab, whose view goes, active. A new tab is otherwise
 * active when `focus`, or when its group isn't `focusedGroup` (the one the person looks at keeps what it shows);
 * without `focus` the view is unseen until shown. Its piece is `view`'s. `placement` left out: `beside`; `tab` left
 * out: a new view kept, an open one as it was.
 */
export function openView(
	grid: AreaGrid,
	view: AreaView,
	options: {
		readonly focus: boolean;
		readonly focusedGroup: PaneGroupId | undefined;
		readonly placement?: SidePlacement;
		readonly tab?: OpenTab;
		readonly group?: PaneGroupId;
	},
): AreaGrid {
	const pane = paneOfView(view);
	const views = { ...grid.views, [pane]: view };
	if (groupOf(grid.tree, pane) !== undefined) {
		const shown = options.focus ? activatePane(grid.tree, pane) : grid.tree;
		return { ...grid, views, tree: options.tab === "kept" ? keepPane(shown, pane) : shown };
	}
	const unseen = options.focus ? grid.unseen : [...grid.unseen, pane];
	const picked = groupsOf(grid.tree).find((group) => group.paneGroup === options.group);
	if (picked !== undefined) return openPicked({ ...grid, views, unseen }, pane, picked, options);
	const into = groupFor(grid, view, options.placement);
	// A view under the transcript, or grouped with its own, is no group's other views join: the last group stays the
	// one beside.
	const beside = options.placement === undefined || options.placement === "beside";
	if (options.tab === "pending" && into !== undefined) {
		const { tree, replaced } = openPending(grid.tree, pane, into.paneGroup);
		const kept = viewEntries({ ...grid, views }).filter(([each]) => each !== replaced);
		return {
			...grid,
			tree,
			views: Object.fromEntries(kept),
			unseen: unseen.filter((each) => each !== replaced),
			recent: grid.recent.filter((each) => each !== replaced),
			lastThing: beside ? into.paneGroup : grid.lastThing,
		};
	}
	const tree = placedTree(grid.tree, pane, into, options);
	return {
		...grid,
		tree: options.tab === "pending" ? markPending(tree, pane).tree : tree,
		views,
		unseen,
		lastThing: beside ? groupOf(tree, pane)!.paneGroup : grid.lastThing,
	};
}

/**
 * `grid` (holding the view of `pane` already) with `pane` opened from group `picked`, the person's pick from its "+"
 * menu, kept: a tab of `picked` unless it holds the transcript (the chat stays alone in its group, and a view added
 * from it goes as its entry's `placement` says): `below` in a new group split under it (`belowGroup`, `picked`
 * keeping `TRANSCRIPT_ABOVE_SHARE`); `grouped` as a tab of it; any other beside it: a tab of the group directly right
 * of it (`rightOf`), else in a new group split off to its right (`besideGroup`). A view placed beside makes its group
 * the one that last took a view. Its tab is active as `openView` says.
 */
function openPicked(
	grid: AreaGrid,
	pane: PaneId,
	picked: PaneGroup,
	options: {
		readonly focus: boolean;
		readonly focusedGroup: PaneGroupId | undefined;
		readonly placement?: SidePlacement;
	},
): AreaGrid {
	const from = picked.paneGroup;
	const tab = (group: PaneGroupId) => withTab(grid.tree, group, pane, options.focus || group !== options.focusedGroup);
	const beside = options.placement === undefined || options.placement === "beside";
	if (!picked.tabs.includes(TRANSCRIPT))
		return { ...grid, tree: tab(from), lastThing: beside ? from : grid.lastThing };
	switch (options.placement) {
		case "below":
			return { ...grid, tree: belowGroup(grid.tree, pane, from) };
		case "grouped":
			return { ...grid, tree: tab(from) };
		case "beside":
		case undefined: {
			const right = rightOf(grid.tree, from);
			const tree = right === undefined ? besideGroup(grid.tree, pane, from) : tab(right);
			return { ...grid, tree, lastThing: groupOf(tree, pane)!.paneGroup };
		}
	}
}

/**
 * The group directly right of group `group` in `tree`: the first group of the node after the nearest row split's child
 * holding it; `undefined` where none is right of it.
 */
function rightOf(tree: PaneNode, group: PaneGroupId): PaneGroupId | undefined {
	if (tree.kind === "group") return undefined;
	const at = tree.children.findIndex((child) => groupsOf(child).some((each) => each.paneGroup === group));
	if (at < 0) return undefined;
	const inner = rightOf(tree.children[at]!, group);
	if (inner !== undefined || tree.direction !== "row") return inner;
	const next = tree.children[at + 1];
	return next === undefined ? undefined : groupsOf(next)[0]?.paneGroup;
}

/**
 * The group a view `placement`d so goes into as a tab, by the rule (see `openView`); `undefined` where it opens in a
 * group of its own.
 */
function groupFor(grid: AreaGrid, view: AreaView, placement: SidePlacement | undefined): PaneGroup | undefined {
	const groups = groupsOf(grid.tree);
	switch (placement) {
		case "below":
			return undefined;
		case "grouped":
			return groups.find((group) => group.tabs.some((tab) => sameEntry(grid.views[tab], view)));
		case "beside":
		case undefined:
			return (
				groups.find((group) => group.paneGroup === grid.lastThing) ??
				groups.find((group) => !group.tabs.includes(TRANSCRIPT))
			);
	}
}

/** `tree` with `pane` as a tab of group `into` (active as `openView` says), else in a group of its own, by placement. */
function placedTree(
	tree: PaneNode,
	pane: PaneId,
	into: PaneGroup | undefined,
	options: {
		readonly focus: boolean;
		readonly focusedGroup: PaneGroupId | undefined;
		readonly placement?: SidePlacement;
	},
): PaneNode {
	if (into !== undefined)
		return withTab(tree, into.paneGroup, pane, options.focus || into.paneGroup !== options.focusedGroup);
	switch (options.placement) {
		case "below":
			return belowGroup(tree, pane, groupOf(tree, TRANSCRIPT)!.paneGroup);
		case "grouped":
			return besideGroup(tree, pane, groupOf(tree, TRANSCRIPT)!.paneGroup);
		case "beside":
		case undefined:
			return firstSplit(openPane(tree, pane, TRANSCRIPT));
	}
}

/** Whether `kept`, a view of the area, is a view of `view`'s side entry. */
function sameEntry(kept: AreaView | undefined, view: AreaView): boolean {
	return kept?.kind === "part" && view.kind === "part" && kept.part === view.part;
}

/**
 * `tree` with `pane` in a new group split off right beside group `from` (halving its share; the first split of the area
 * leaves the transcript `TRANSCRIPT_SHARE`), `from` keeping its tab in use: `pane` joins it as a tab not in use first,
 * as the layout splits only a pane already in the tree (`splitPane`).
 */
function besideGroup(tree: PaneNode, pane: PaneId, from: PaneGroupId): PaneNode {
	const split = splitPane(withTab(tree, from, pane, false), pane, from, "right");
	return groupsOf(tree).length === 1 ? firstSplit(split) : split;
}

/** The share of the height a group keeps when a view placed `below` splits off under it (the transcript's, mostly). */
export const TRANSCRIPT_ABOVE_SHARE = 0.65;

/**
 * `tree` with `pane` in a new group under group `from`, which keeps `TRANSCRIPT_ABOVE_SHARE` of what the two hold. The
 * layout splits only a pane already in the tree (`splitPane`): `pane` is opened first, and every group's tab in use is
 * put back after, as opening and moving it on changed the tab in use of the group it passed through.
 */
function belowGroup(tree: PaneNode, pane: PaneId, from: PaneGroupId): PaneNode {
	const anchor = groupsOf(tree).find((group) => group.paneGroup === from)!;
	const placed = splitPane(openPane(tree, pane, anchor.active ?? anchor.tabs[0]!), pane, from, "bottom");
	const restored = groupsOf(tree).reduce(
		(next, group) => (group.active === null ? next : activatePane(next, group.active)),
		placed,
	);
	return withShare(restored, from, groupOf(restored, pane)!.paneGroup, TRANSCRIPT_ABOVE_SHARE);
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
 * `grid` without the views `closed` (the transcript is never closed), and where the focus goes from `focused`: nowhere
 * while `focused` stays; else to the tab of its group the person focused last, else (its group gone too) to the pane
 * they focused last, else as the layout's `closePanes` says, else to the transcript. Every group whose tab in use
 * closed shows its tab focused last (where none of its tabs was focused, the layout's pick: its neighbour). Where one
 * view shows at a time (a phone), the pane focused last of what is left is `recent`'s first.
 */
export function closeViews(
	grid: AreaGrid,
	closed: readonly PaneId[],
	focused: PaneId,
): { readonly grid: AreaGrid; readonly focus: PaneId } {
	const gone = new Set(closed.filter((pane) => pane !== TRANSCRIPT));
	const next = closePanes(grid.tree, [...gone], focused);
	const recent = grid.recent.filter((pane) => !gone.has(pane));
	const tree = withLastActive(grid.tree, next.tree, gone, recent);
	const views = Object.fromEntries(viewEntries(grid).filter(([pane]) => !gone.has(pane)));
	const lastThing = groupsOf(tree).some((group) => group.paneGroup === grid.lastThing) ? grid.lastThing : null;
	const unseen = grid.unseen.filter((pane) => !gone.has(pane));
	const group = groupOf(grid.tree, focused)?.paneGroup;
	const inGroup = groupsOf(tree).find((each) => each.paneGroup === group)?.active ?? undefined;
	const focus = gone.has(focused) ? (inGroup ?? recent[0] ?? next.focus ?? TRANSCRIPT) : focused;
	return { grid: { ...grid, tree, views, lastThing, unseen, recent }, focus };
}

/**
 * `tree` (`before` without the panes `gone`) with each group whose tab in use went showing its tab first in `recent`
 * (the panes left, the one focused last first); a group with none of its tabs there keeps the layout's pick.
 */
function withLastActive(
	before: PaneNode,
	tree: PaneNode,
	gone: ReadonlySet<PaneId>,
	recent: readonly PaneId[],
): PaneNode {
	return groupsOf(before).reduce((next, group) => {
		if (group.active === null || !gone.has(group.active)) return next;
		const last = recent.find((pane) => group.tabs.includes(pane));
		return last === undefined ? next : activatePane(next, last);
	}, tree);
}

/** What the address focuses in a session's area: the transcript, or a view. */
export type AreaFocus = { readonly kind: "transcript" } | { readonly kind: "view"; readonly view: AreaView };

/**
 * `grid` with the address's focus in it, first in `recent`: the transcript, active in its group, or a view, active in
 * its group, shown (no longer unseen), its piece the address's (a view not open opens by the placement rule, at
 * `placement`, left out: `beside`). `grid` itself when nothing changes, so the stored grid is written only on a change.
 */
export function withFocused(grid: AreaGrid, focus: AreaFocus, placement?: SidePlacement): AreaGrid {
	if (focus.kind === "transcript") {
		const group = groupOf(grid.tree, TRANSCRIPT);
		if (group?.active === TRANSCRIPT && grid.recent[0] === TRANSCRIPT) return grid;
		const tree = group?.active === TRANSCRIPT ? grid.tree : activatePane(grid.tree, TRANSCRIPT);
		return { ...grid, tree, recent: focusedFirst(grid.recent, TRANSCRIPT) };
	}
	const focused = focus.view;
	const pane = paneOfView(focused);
	const group = groupOf(grid.tree, pane);
	const kept = grid.views[pane];
	const shown = group?.active === pane && kept !== undefined && sameView(kept, focused);
	if (shown && !grid.unseen.includes(pane) && grid.recent[0] === pane) return grid;
	const opened = openView(grid, focused, { focus: true, focusedGroup: undefined, placement });
	return {
		...opened,
		unseen: opened.unseen.filter((each) => each !== pane),
		recent: focusedFirst(opened.recent, pane),
	};
}

/** `recent` with `pane` first, once. */
function focusedFirst(recent: readonly PaneId[], pane: PaneId): readonly PaneId[] {
	return [pane, ...recent.filter((each) => each !== pane)];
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
	return a.kind === "part"
		? b.kind === "part" && a.part === b.part && a.tabs === b.tabs
		: b.kind === "thing" && a.thing === b.thing;
}

/** Whether two pieces hold the same segments, in order. */
export function samePiece(a: readonly string[], b: readonly string[]): boolean {
	return a === b || (a.length === b.length && a.every((segment, at) => segment === b[at]));
}

/**
 * A stored area read back (a trust boundary: storage holds whatever any version wrote): its tree, which must hold the
 * transcript, and each view whose key is its own pane id with a value of the right shape; only views both name are
 * kept, and a last group, an unseen view or a pane focused before only where it still is. `undefined`: no area (the
 * fresh one is shown).
 */
export function parseAreaGrid(value: unknown): AreaGrid | undefined {
	if (typeof value !== "object" || value === null) return undefined;
	const { tree, views, lastThing, unseen, recent } = value as Record<string, unknown>;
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
		// Each pane once: a record another version wrote may name one twice.
		recent: Array.isArray(recent) ? [...new Set(recent.filter((pane): pane is PaneId => panes.has(pane)))] : [],
	};
}

/** A stored view, or `undefined` when it isn't one. */
function storedView(value: unknown): AreaView | undefined {
	if (typeof value !== "object" || value === null) return undefined;
	const { kind, part, tabs, thing, piece } = value as Record<string, unknown>;
	if (!Array.isArray(piece) || !piece.every((segment) => typeof segment === "string")) return undefined;
	// A stored view without `tabs` has one tab.
	if (kind === "part")
		return typeof part === "string" && part !== "" && (tabs === undefined || tabs === "one" || tabs === "each")
			? { kind, part, tabs: tabs ?? "one", piece }
			: undefined;
	// A thing's id this code stored, read back as one.
	return kind === "thing" && typeof thing === "string" && thing !== ""
		? { kind, thing: thing as ThingId, piece }
		: undefined;
}
