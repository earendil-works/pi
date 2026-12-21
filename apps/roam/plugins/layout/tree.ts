// A pane layout's tree (`PaneLayout`; views reach part of it through `contract.web.ts`): plain JSON a view keeps (in
// page state, in the browser's storage) and changes only through these functions. A node is a split (a row or a column
// of nodes, each with its share of the size) or a group (tabs of panes by id, one of them active, and at most one
// pending: a preview the next pending open in the group takes the place of, as a code editor's, until the person keeps
// it; a pending tab moved stays pending where its new group has none). The layout tells its
// host what the person changed as an edit by ids (`PaneEdit`), which the host applies to its whole tree
// (`applyPaneEdit`), so an edit made while some panes are hidden, or while the tree changed under a drag, keeps every
// pane. Every change keeps the tree tidy: a group that loses its last pane goes (its share to its neighbour), a split
// left with one node becomes that node, a split inside a split of its direction merges into it, and shares always add
// up to 1.

import type { Brand } from "@earendil-works/pi-roam/v1";

/** A split: `children` side by side (`row`) or stacked (`column`), each with its share of the size in `sizes`. */
export type PaneSplit = {
	readonly kind: "split";
	readonly direction: "row" | "column";
	readonly children: readonly PaneNode[];
	readonly sizes: readonly number[];
};

/** A pane's id, as its host names it: made where the host registers its panes (admin: its tab keys). */
export type PaneId = Brand<string, "pi.layout.pane">;

/**
 * A group's id in its tree: made here (`FIRST_GROUP` for a new tree's group, `paneTree`, else a fresh one for every
 * group a change makes: never one a group had before, so an edit made before a change can't name a group made after
 * it) and by a stored tree's parse.
 */
export type PaneGroupId = Brand<string, "pi.layout.paneGroup">;

/**
 * A group of tabs: its id (unique in the tree), its panes by id in tab order, the active one (`null`: none), and the
 * pending one (`null`: none; see the file's head).
 */
export type PaneGroup = {
	readonly kind: "group";
	readonly paneGroup: PaneGroupId;
	readonly tabs: readonly PaneId[];
	readonly active: PaneId | null;
	readonly pending: PaneId | null;
	readonly zoomed?: true;
};

/** A node of a pane layout's tree. */
export type PaneNode = PaneSplit | PaneGroup;

/** Where a pane dropped on a group's body splits it: the new group's side. */
export type PaneEdge = "left" | "right" | "top" | "bottom";

/**
 * What the person changed in a layout's arrangement, by ids (never the focus, never a close: `onClose`): a tab shown
 * (`activate`: its tab, a chip, a swipe, a pick from ⋯); a pending tab kept (`keep`: a double-click on its tab, a
 * double tap on its chip); a pane moved into a group's band before tab `before`
 * (`null`: last); a pane split off into a new group at `edge` of a group; the boundary between two neighbours of a
 * split moved (`resize`: the split is the lowest one holding group `first` on one side and group `second` on the
 * other, in that order, along `direction`; `share` is the first side's part of the two's room); the group of `pane`
 * zoomed (`zoom`; `null`: none).
 */
export type PaneEdit =
	| { readonly kind: "activate"; readonly pane: PaneId }
	| { readonly kind: "keep"; readonly pane: PaneId }
	| { readonly kind: "move"; readonly pane: PaneId; readonly paneGroup: PaneGroupId; readonly before: PaneId | null }
	| { readonly kind: "split"; readonly pane: PaneId; readonly paneGroup: PaneGroupId; readonly edge: PaneEdge }
	| { readonly kind: "zoom"; readonly pane: PaneId | null }
	| ResizeEdit;

/** A `PaneEdit` moving a split's boundary (see there). */
export type ResizeEdit = {
	readonly kind: "resize";
	readonly direction: PaneSplit["direction"];
	readonly first: PaneGroupId;
	readonly second: PaneGroupId;
	readonly share: number;
};

/** The smallest share a node of a split keeps when its divider is dragged. */
export const MIN_SHARE = 0.1;

/** The id of a new tree's group (`g1`, `paneTree`; every group a change makes gets a fresh id, `freshGroupId`). */
const FIRST_GROUP = "g1" as PaneGroupId;

/** A tree of one group holding `panes`, the first active. */
export function paneTree(panes: readonly PaneId[]): PaneGroup {
	return { kind: "group", paneGroup: FIRST_GROUP, tabs: [...panes], active: panes[0] ?? null, pending: null };
}

/** Every pane of `tree`, in the tree's order (groups depth first, tabs in order). */
export function panesOf(tree: PaneNode): PaneId[] {
	return tree.kind === "group" ? [...tree.tabs] : tree.children.flatMap(panesOf);
}

/** Every group of `tree`, in the tree's order. */
export function groupsOf(tree: PaneNode): PaneGroup[] {
	return tree.kind === "group" ? [tree] : tree.children.flatMap(groupsOf);
}

/** The group holding `pane`, if any. */
export function groupOf(tree: PaneNode, pane: PaneId): PaneGroup | undefined {
	return groupsOf(tree).find((group) => group.tabs.includes(pane));
}

/**
 * `tree` with `edit` applied by its ids, to whatever the tree is now (the host's whole tree, hidden panes included);
 * `tree` itself when the edit no longer fits: its pane or group gone, its resize's groups no longer on two sides of a
 * split of its direction, a pane split off a group it is the only tab of. A move whose `before` tab left the group
 * puts the pane last.
 */
export function applyPaneEdit(tree: PaneNode, edit: PaneEdit): PaneNode {
	switch (edit.kind) {
		case "activate": {
			const group = groupOf(tree, edit.pane);
			return group === undefined || group.active === edit.pane ? tree : activatePane(tree, edit.pane);
		}
		case "keep":
			return keepPane(tree, edit.pane);
		case "move":
			return movePane(tree, edit.pane, edit.paneGroup, edit.before);
		case "split":
			return splitPane(tree, edit.pane, edit.paneGroup, edit.edge);
		case "resize":
			return resizeBetween(tree, edit);
		case "zoom":
			return zoomPane(tree, edit.pane);
	}
}

/**
 * `tree` with the group of `pane` zoomed and no other (`null`: none zoomed); `tree` itself when that changes nothing,
 * or no group holds `pane`.
 */
export function zoomPane(tree: PaneNode, pane: PaneId | null): PaneNode {
	const target = pane === null ? undefined : groupOf(tree, pane)?.paneGroup;
	if (pane !== null && target === undefined) return tree;
	if (zoomedGroup(tree)?.paneGroup === target) return tree;
	return mapGroups(tree, (group) => {
		if (group.paneGroup === target) return { ...group, zoomed: true };
		if (group.zoomed === undefined) return group;
		const { zoomed: _zoomed, ...rest } = group;
		return rest;
	});
}

/** The zoomed group of `tree`, if any. */
export function zoomedGroup(tree: PaneNode): PaneGroup | undefined {
	return groupsOf(tree).find((group) => group.zoomed === true);
}

/** A direction to a neighbouring group. */
export type PaneDirection = "left" | "right" | "up" | "down";

/**
 * The group beside the group of `pane` in `direction`, as the tree's shares lay its groups out (each group a box of the
 * unit square): of those whose facing edge meets this one's, the one sharing most of it, the first in the tree's order
 * among equals; `undefined` at the tree's edge, or when no group holds `pane`. A host or layout leaves out the groups
 * it doesn't draw first (`keepPanes`), so a hidden group is never the neighbour.
 */
export function neighbourOf(tree: PaneNode, pane: PaneId, direction: PaneDirection): PaneGroup | undefined {
	const boxes = boxesOf(tree, { x: 0, y: 0, width: 1, height: 1 });
	const from = boxes.find(({ group }) => group.tabs.includes(pane));
	if (from === undefined) return undefined;
	let best: { readonly group: PaneGroup; readonly shared: number } | undefined;
	for (const { group, box } of boxes) {
		if (group === from.group) continue;
		const shared = facing(from.box, box, direction);
		if (shared > EPSILON && (best === undefined || shared > best.shared + EPSILON)) best = { group, shared };
	}
	return best?.group;
}

/** A group's box in the unit square. */
type Box = { readonly x: number; readonly y: number; readonly width: number; readonly height: number };

/** Below it, two edges meet and two spans overlap by nothing: shares are sums of products of floats. */
const EPSILON = 1e-9;

/** Each group of `node` with its box, laid out inside `box` by the splits' shares, in the tree's order. */
function boxesOf(node: PaneNode, box: Box): { readonly group: PaneGroup; readonly box: Box }[] {
	if (node.kind === "group") return [{ group: node, box }];
	const row = node.direction === "row";
	let at = row ? box.x : box.y;
	return node.children.flatMap((child, index) => {
		const size = (row ? box.width : box.height) * node.sizes[index]!;
		const part = row ? { ...box, x: at, width: size } : { ...box, y: at, height: size };
		at += size;
		return boxesOf(child, part);
	});
}

/**
 * How much of `from`'s edge facing `direction` box `to` shares, where `to`'s opposite edge meets it; 0 where they
 * don't meet.
 */
function facing(from: Box, to: Box, direction: PaneDirection): number {
	const meets =
		direction === "left"
			? Math.abs(to.x + to.width - from.x)
			: direction === "right"
				? Math.abs(from.x + from.width - to.x)
				: direction === "up"
					? Math.abs(to.y + to.height - from.y)
					: Math.abs(from.y + from.height - to.y);
	if (meets > EPSILON) return 0;
	return direction === "left" || direction === "right"
		? Math.min(from.y + from.height, to.y + to.height) - Math.max(from.y, to.y)
		: Math.min(from.x + from.width, to.x + to.width) - Math.max(from.x, to.x);
}

/** `tree` with `pane` active in its group (unchanged when no group holds it). */
export function activatePane(tree: PaneNode, pane: PaneId): PaneNode {
	return mapGroups(tree, (group) => (group.tabs.includes(pane) ? { ...group, active: pane } : group));
}

/**
 * `tree` with `pane` opened, active: where it is already; else as a tab of the first group that does not hold `anchor`
 * (the group beside it; with no anchor, the first group); else in a new group split off to the right of `anchor`'s
 * group (or of the whole tree).
 */
export function openPane(tree: PaneNode, pane: PaneId, anchor?: PaneId): PaneNode {
	if (groupOf(tree, pane) !== undefined) return activatePane(tree, pane);
	const beside = groupsOf(tree).find((group) => anchor === undefined || !group.tabs.includes(anchor));
	if (beside !== undefined) return insertTab(tree, beside.paneGroup, pane, beside.tabs.length);
	const target = (anchor === undefined ? undefined : groupOf(tree, anchor)) ?? groupsOf(tree)[0];
	if (target === undefined) return freshGroup([pane]);
	return splitGroup(tree, target.paneGroup, pane, "right");
}

/**
 * `tree` with pane `next` in pane `pane`'s place, as its tab, active and pending where `pane` was (unchanged when no
 * group holds `pane`); `next` open already elsewhere leaves that tab, so it is in the tree once.
 */
export function replacePane(tree: PaneNode, pane: PaneId, next: PaneId): PaneNode {
	if (pane === next || groupOf(tree, pane) === undefined) return tree;
	const without = groupOf(tree, next) === undefined ? tree : (tidy(removeTab(tree, next)) ?? tree);
	return mapGroups(without, (group) =>
		group.tabs.includes(pane)
			? {
					...group,
					tabs: group.tabs.map((tab) => (tab === pane ? next : tab)),
					active: group.active === pane ? next : group.active,
					pending: group.pending === pane ? next : group.pending,
				}
			: group,
	);
}

/**
 * `tree` with `pane` opened as the pending tab of group `group`, active there: in the place of that group's pending
 * tab, which is then closed (`replaced`: the host drops what it kept for it), else as the group's last tab. A pane open
 * already only becomes active (pending or not, as it was); an unknown group changes nothing.
 */
export function openPending(
	tree: PaneNode,
	pane: PaneId,
	group: PaneGroupId,
): { readonly tree: PaneNode; readonly replaced: PaneId | null } {
	if (groupOf(tree, pane) !== undefined) return { tree: activatePane(tree, pane), replaced: null };
	const target = groupsOf(tree).find((each) => each.paneGroup === group);
	if (target === undefined) return { tree, replaced: null };
	if (target.pending !== null) return { tree: replacePane(tree, target.pending, pane), replaced: target.pending };
	return markPending(insertTab(tree, group, pane, target.tabs.length), pane);
}

/**
 * `tree` with `pane`, open already (a host placed it by a rule of its own: a new group), its group's pending tab: the
 * group's pending tab before it is closed (`replaced`); unchanged where no group holds `pane`.
 */
export function markPending(
	tree: PaneNode,
	pane: PaneId,
): { readonly tree: PaneNode; readonly replaced: PaneId | null } {
	const group = groupOf(tree, pane);
	if (group === undefined || group.pending === pane) return { tree, replaced: null };
	const replaced = group.pending;
	const marked = mapGroups(tree, (each) => (each.paneGroup === group.paneGroup ? { ...each, pending: pane } : each));
	return { tree: replaced === null ? marked : closePanes(marked, [replaced], undefined).tree, replaced };
}

/** `tree` with `pane` kept: no longer its group's pending tab (`tree` itself when it wasn't). */
export function keepPane(tree: PaneNode, pane: PaneId): PaneNode {
	if (groupOf(tree, pane)?.pending !== pane) return tree;
	return mapGroups(tree, (group) => (group.pending === pane ? { ...group, pending: null } : group));
}

/**
 * `tree` without `pane`: its group activates the tab after it (else before it); a group left empty goes. A tree whose
 * last pane closes is one empty group.
 */
export function closePane(tree: PaneNode, pane: PaneId): PaneNode {
	return closePanes(tree, [pane], undefined).tree;
}

/**
 * `tree` with `pane` moved into group `group` before its tab `before` (`null`, or a tab no longer there: last), active
 * there; `tree` itself when the pane or the group is gone.
 */
export function movePane(tree: PaneNode, pane: PaneId, group: PaneGroupId, before: PaneId | null): PaneNode {
	const source = groupOf(tree, pane);
	const target = groupsOf(tree).find((each) => each.paneGroup === group);
	if (source === undefined || target === undefined) return tree;
	const anchor = before === null ? -1 : target.tabs.indexOf(before);
	const index = anchor === -1 ? target.tabs.length : anchor;
	if (source.paneGroup === group) {
		const tabs = source.tabs.filter((tab) => tab !== pane);
		tabs.splice(index > source.tabs.indexOf(pane) ? index - 1 : index, 0, pane);
		return mapGroups(tree, (each) => (each.paneGroup === group ? { ...each, tabs, active: pane } : each));
	}
	// The target group never empties here, so it survives the source's tidying.
	const without = tidy(removeTab(tree, pane));
	if (without === undefined) return freshGroup([pane]);
	const moved = insertTab(without, group, pane, index);
	return source.pending === pane ? pendingIfNone(moved, group, pane) : moved;
}

/**
 * `tree` with `pane` moved into a new group on the `edge` side of group `group`, which keeps the other half. Nothing
 * changes when `pane` is the only tab of `group` (there would be nothing left to split).
 */
export function splitPane(tree: PaneNode, pane: PaneId, group: PaneGroupId, edge: PaneEdge): PaneNode {
	const source = groupOf(tree, pane);
	if (source === undefined || (source.paneGroup === group && source.tabs.length === 1)) return tree;
	if (groupsOf(tree).every((each) => each.paneGroup !== group)) return tree;
	const without = tidy(removeTab(tree, pane));
	if (without === undefined) return freshGroup([pane]);
	const split = splitGroup(without, group, pane, edge);
	return source.pending === pane ? pendingIfNone(split, groupOf(split, pane)!.paneGroup, pane) : split;
}

/** `tree` with `pane` (a pending tab moved into group `group`) pending there, unless the group has its own. */
function pendingIfNone(tree: PaneNode, group: PaneGroupId, pane: PaneId): PaneNode {
	return mapGroups(tree, (each) =>
		each.paneGroup === group && each.pending === null ? { ...each, pending: pane } : each,
	);
}

/**
 * The before side's part of the room of two neighbours of shares `before` and `after` once the boundary between them
 * moved by `delta` (a share of their split's size): each keeps at least `MIN_SHARE`, or what it has where that is less
 * (a split of many children, whose pair together holds less than twice `MIN_SHARE`): a share never reaches 0. The
 * movement is clamped to the room the shrinking side has above that floor. A resize's `share` (`ResizeEdit`).
 */
export function pairShare(before: number, after: number, delta: number): number {
	const moved = movedPair(before, after, delta);
	return moved === undefined ? before / (before + after) : moved[0] / (moved[0] + moved[1]);
}

/**
 * `tree` with the resize `edit` applied: in the lowest split holding group `edit.first` in one child and `edit.second`
 * in a later one, along `edit.direction`, those two children share their room as `edit.share` says (within the floor
 * `pairShare` keeps), every other child keeping its share; `tree` itself where no such split is.
 */
function resizeBetween(tree: PaneNode, edit: ResizeEdit): PaneNode {
	if (tree.kind === "group") return tree;
	const first = tree.children.findIndex((child) => holds(child, edit.first));
	const second = tree.children.findIndex((child) => holds(child, edit.second));
	if (first === -1 || second === -1) return tree;
	if (first === second) {
		const child = tree.children[first]!;
		const resized = resizeBetween(child, edit);
		if (resized === child) return tree;
		return { ...tree, children: tree.children.map((each, at) => (at === first ? resized : each)) };
	}
	if (tree.direction !== edit.direction || first > second) return tree;
	const before = tree.sizes[first]!;
	const after = tree.sizes[second]!;
	const moved = movedPair(before, after, (before + after) * edit.share - before);
	if (moved === undefined) return tree;
	const sizes = [...tree.sizes];
	sizes[first] = moved[0];
	sizes[second] = moved[1];
	return { ...tree, sizes };
}

/** Whether `node` holds group `group`. */
function holds(node: PaneNode, group: PaneGroupId): boolean {
	return node.kind === "group" ? node.paneGroup === group : node.children.some((child) => holds(child, group));
}

/**
 * The shares of two neighbours `before` and `after` once `delta` moved from `after` to `before` (a negative one the
 * other way), within the floor `pairShare` names: no side is derived by subtracting near-equal numbers, which rounds a
 * tiny share to 0; `undefined` when nothing moves.
 */
function movedPair(before: number, after: number, delta: number): readonly [number, number] | undefined {
	const { least } = splitRange(before, after);
	if (delta >= 0) return shifted(before, after, delta, least);
	const moved = shifted(after, before, -delta, least);
	return moved === undefined ? undefined : [moved[1], moved[0]];
}

/**
 * The range the boundary between two neighbours of shares `before` and `after` moves in (as a resize moves it,
 * `pairShare`): `before` from `least` (the smaller of `MIN_SHARE` and either share, so a share already under it never
 * grows into nothing) to `before + after - least`; fixed when both are at `least`.
 */
export function splitRange(
	before: number,
	after: number,
): { readonly least: number; readonly min: number; readonly max: number; readonly fixed: boolean } {
	const least = Math.min(MIN_SHARE, before, after);
	const max = before + after - least;
	return { least, min: least, max, fixed: max <= least };
}

/**
 * The shares of two neighbours, `grow` and `shrink`, once `by` (at least 0) moved from `shrink` to `grow`, at most the
 * room `shrink` has above `least`, where it then keeps exactly `least`; `undefined` when nothing moves.
 */
function shifted(grow: number, shrink: number, by: number, least: number): readonly [number, number] | undefined {
	const room = shrink - least;
	if (by === 0 || room <= 0) return undefined;
	// Below the room, `shrink - by` is above 0: two different numbers never subtract to 0.
	return by >= room ? [grow + room, least] : [grow + by, shrink - by];
}

/**
 * `tree` with only the panes `keep` holds (a pane gone from the view, a thing removed from a session), tidied; `null`
 * when none is left.
 */
export function keepPanes(tree: PaneNode, keep: (pane: PaneId) => boolean): PaneNode | null {
	const pruned = mapGroups(tree, (group) => {
		const tabs = group.tabs.filter(keep);
		if (tabs.length === group.tabs.length) return group;
		const active = group.active !== null && tabs.includes(group.active) ? group.active : (tabs[0] ?? null);
		const pending = group.pending !== null && tabs.includes(group.pending) ? group.pending : null;
		return { ...group, tabs, active, pending };
	});
	return tidy(pruned) ?? null;
}

/**
 * `value` as a pane tree, or `undefined` when it is not one (a trust boundary: JSON from the browser's storage, which
 * another version of the view or a person may have written): every group with an id, tabs of strings, an active tab
 * among them, a pending one among them or none; every split with a direction and positive shares, one per child.
 * Read trees are tidied.
 */
export function parsePaneTree(value: unknown): PaneNode | undefined {
	const node = parsedNode(value);
	if (node === undefined) return undefined;
	const groups = groupsOf(node).map((group) => group.paneGroup);
	if (new Set(groups).size !== groups.length) return undefined;
	const panes = panesOf(node);
	if (new Set(panes).size !== panes.length) return undefined;
	const zoomed = zoomedGroup(node)?.active ?? null;
	const tidied = tidy(node) ?? { kind: "group", paneGroup: FIRST_GROUP, tabs: [], active: null, pending: null };
	return zoomed === null ? tidied : zoomPane(zoomPane(tidied, null), zoomed);
}

/** One node of `value`, checked (see `parsePaneTree`). */
function parsedNode(value: unknown): PaneNode | undefined {
	if (typeof value !== "object" || value === null) return undefined;
	const node = value as Record<string, unknown>;
	if (node.kind === "group") {
		const { paneGroup, tabs, active, pending } = node;
		if (typeof paneGroup !== "string" || !Array.isArray(tabs) || !tabs.every((tab) => typeof tab === "string")) {
			return undefined;
		}
		// Checked texts: the stored tree's group and pane ids are made here.
		const panes = tabs as PaneId[];
		const shown =
			typeof active === "string" && panes.includes(active as PaneId) ? (active as PaneId) : (panes[0] ?? null);
		// A stored tree may have no `pending`: its group has no pending tab.
		const previewed = typeof pending === "string" && panes.includes(pending as PaneId) ? (pending as PaneId) : null;
		const group: PaneGroup = {
			kind: "group",
			paneGroup: paneGroup as PaneGroupId,
			tabs: panes,
			active: shown,
			pending: previewed,
		};
		return node.zoomed === true ? { ...group, zoomed: true } : group;
	}
	if (node.kind === "split") {
		const { direction, children, sizes } = node;
		if ((direction !== "row" && direction !== "column") || !Array.isArray(children) || !Array.isArray(sizes)) {
			return undefined;
		}
		if (children.length !== sizes.length || !sizes.every((size) => typeof size === "number" && size > 0)) {
			return undefined;
		}
		const parsed = children.map(parsedNode);
		if (parsed.some((child) => child === undefined)) return undefined;
		return { kind: "split", direction, children: parsed as PaneNode[], sizes: normalized(sizes as number[]) };
	}
	return undefined;
}

/** `tree` with `change` applied to every group. */
function mapGroups(tree: PaneNode, change: (group: PaneGroup) => PaneNode): PaneNode {
	if (tree.kind === "group") return change(tree);
	return { ...tree, children: tree.children.map((child) => mapGroups(child, change)) };
}

/** `tree` with `pane` inserted into group `group` at `index` (clamped), active. */
function insertTab(tree: PaneNode, group: PaneGroupId, pane: PaneId, index: number): PaneNode {
	return mapGroups(tree, (each) => {
		if (each.paneGroup !== group) return each;
		const tabs = [...each.tabs];
		tabs.splice(Math.max(0, Math.min(index, tabs.length)), 0, pane);
		return { ...each, tabs, active: pane };
	});
}

/** `tree` with `pane` taken out of its group (the group may be left empty: `tidy` removes it). */
function removeTab(tree: PaneNode, pane: PaneId): PaneNode {
	return mapGroups(tree, (group) => {
		const at = group.tabs.indexOf(pane);
		if (at === -1) return group;
		const tabs = group.tabs.filter((tab) => tab !== pane);
		const active = group.active === pane ? (tabs[at] ?? tabs[at - 1] ?? null) : group.active;
		return { ...group, tabs, active, pending: group.pending === pane ? null : group.pending };
	});
}

/** `tree` with group `group` replaced by a split of it and a new group of `pane` on the `edge` side. */
function splitGroup(tree: PaneNode, group: PaneGroupId, pane: PaneId, edge: PaneEdge): PaneNode {
	const added = freshGroup([pane]);
	const direction = edge === "left" || edge === "right" ? "row" : "column";
	const before = edge === "left" || edge === "top";
	return tidy(
		mapGroups(tree, (each) =>
			each.paneGroup === group
				? { kind: "split", direction, children: before ? [added, each] : [each, added], sizes: [0.5, 0.5] }
				: each,
		),
	)!;
}

/**
 * A group id no group had before: `g-` and 64 random bits (the platform's random source, there also outside a secure
 * context), so a group that went never comes back under its id and an edit naming it fits nothing (made here).
 */
function freshGroupId(): PaneGroupId {
	const bits = crypto.getRandomValues(new Uint32Array(2));
	return `g-${bits[0]!.toString(16).padStart(8, "0")}${bits[1]!.toString(16).padStart(8, "0")}` as PaneGroupId;
}

/** A new group of `tabs` (none: an empty group, the tree whose last pane closed), the first active. */
function freshGroup(tabs: readonly PaneId[]): PaneGroup {
	return { kind: "group", paneGroup: freshGroupId(), tabs: [...tabs], active: tabs[0] ?? null, pending: null };
}

/**
 * `node` tidied: empty groups removed, each giving its share to its neighbour before it (else after it), a split of one
 * child replaced by it, a child split of the same direction merged into its parent (its children taking its share),
 * shares renormalized; `undefined` when nothing is left. The neighbour takes the whole share, never every child a part
 * of it: a view opened beside the transcript splits the transcript's share, and closing it gives that back, so the
 * panes beyond it keep their width however often views open and close there.
 */
function tidy(node: PaneNode): PaneNode | undefined {
	if (node.kind === "group") return node.tabs.length === 0 ? undefined : node;
	const kept: { readonly node: PaneNode; share: number }[] = [];
	let orphaned = 0;
	node.children.forEach((child, index) => {
		const share = node.sizes[index] ?? 1 / node.children.length;
		const tidied = tidy(child);
		const before = kept.at(-1);
		if (tidied !== undefined) {
			kept.push({ node: tidied, share: share + orphaned });
			orphaned = 0;
		} else if (before !== undefined) before.share += share;
		else orphaned += share;
	});
	const children: PaneNode[] = [];
	const sizes: number[] = [];
	for (const { node: each, share } of kept) {
		if (each.kind === "split" && each.direction === node.direction) {
			each.children.forEach((grandchild, at) => {
				children.push(grandchild);
				sizes.push(share * each.sizes[at]!);
			});
			continue;
		}
		children.push(each);
		sizes.push(share);
	}
	if (children.length === 0) return undefined;
	if (children.length === 1) return children[0];
	return { kind: "split", direction: node.direction, children, sizes: normalized(sizes) };
}

/** `sizes` scaled to add up to 1. */
function normalized(sizes: readonly number[]): number[] {
	const total = sizes.reduce((sum, size) => sum + size, 0);
	return sizes.map((size) => size / total);
}

/**
 * `tree` without the panes `closed` (one, or several from the close menu), and where the focus goes: `focused` when it
 * stays; else the pane its group shows next, else the nearest left in the tree's order after it, else before it;
 * `undefined` when no pane is left. A host closes so: the tree, then (when the focus moved) a replace of its address.
 */
export function closePanes(
	tree: PaneNode,
	closed: readonly PaneId[],
	focused: PaneId | undefined,
): { readonly tree: PaneNode; readonly focus: PaneId | undefined } {
	const gone = new Set(closed);
	// One pass over the groups, tidied once: a group losing its tab in use shows its nearest tab left, the right one
	// first (as closing them one by one would), whatever the number closed.
	const pruned = mapGroups(tree, (group) => {
		if (!group.tabs.some((tab) => gone.has(tab))) return group;
		const tabs = group.tabs.filter((tab) => !gone.has(tab));
		const pending = group.pending !== null && gone.has(group.pending) ? null : group.pending;
		if (group.active === null || !gone.has(group.active)) return { ...group, tabs, pending };
		const at = group.tabs.indexOf(group.active);
		const right = group.tabs.slice(at + 1).find((tab) => !gone.has(tab));
		const left = group.tabs.slice(0, at).findLast((tab) => !gone.has(tab));
		return { ...group, tabs, active: right ?? left ?? null, pending };
	});
	const next = tidy(pruned) ?? freshGroup([]);
	if (focused === undefined || !gone.has(focused)) return { tree: next, focus: focused };
	const group = groupOf(tree, focused)?.paneGroup;
	const inGroup = groupsOf(next).find((each) => each.paneGroup === group)?.active ?? undefined;
	if (inGroup !== undefined) return { tree: next, focus: inGroup };
	const order = panesOf(tree);
	const at = order.indexOf(focused);
	const after = order.slice(at + 1).find((pane) => !gone.has(pane));
	const before = order
		.slice(0, at)
		.reverse()
		.find((pane) => !gone.has(pane));
	return { tree: next, focus: after ?? before };
}
