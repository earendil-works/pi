// The arrangement of a view grid: groups of views (each shows one of them, with tabs for the others), side by side or
// one above the other in splits that nest. Plain data and pure functions: every change returns a new layout, and
// the layout is what is saved. Views are named by ID; what a view is, is the application's.

/** Views side by side (`row`), or one above the other (`column`). */
export type ViewGridDirection = "row" | "column";

/** A group of views: one shows (`active`), the others are tabs. */
export interface ViewGridGroup {
	readonly kind: "group";
	readonly id: string;
	readonly views: readonly string[];
	readonly active: string | undefined;
}

/** Groups and splits side by side or one above the other; `sizes` are their shares of the room, adding up to 1. */
export interface ViewGridSplit {
	readonly kind: "split";
	readonly id: string;
	readonly direction: ViewGridDirection;
	readonly children: readonly ViewGridNode[];
	readonly sizes: readonly number[];
}

export type ViewGridNode = ViewGridGroup | ViewGridSplit;

export interface ViewGridLayout {
	/** Nothing when every view is closed. */
	readonly root: ViewGridNode | null;
	/** The group last used: where a view opens unless told otherwise. */
	readonly focus: string | undefined;
}

/** A side of a group, where a view dropped on it opens in a group of its own. */
export type ViewGridSide = "left" | "right" | "top" | "bottom";

/** Where a moved or opened view goes: into a group (at `index` among its tabs, else last), or beside it. */
export type ViewGridPlace =
	| { readonly group: string; readonly index?: number | undefined }
	| { readonly group: string; readonly side: ViewGridSide; readonly share?: number | undefined };

export const EMPTY_LAYOUT: ViewGridLayout = { root: null, focus: undefined };

let counter = 0;
/** A new node's ID: unique within a page, and across pages for the time a layout is kept. */
export const newId = (prefix: string): string =>
	`${prefix}-${Date.now().toString(36)}${(counter++).toString(36)}${Math.random().toString(36).slice(2, 6)}`;

/** A layout of one group with `views`, the first showing. */
export function singleGroup(views: readonly string[], id: string = newId("g")): ViewGridLayout {
	return { root: { kind: "group", id, views, active: views[0] }, focus: id };
}

/** The groups, in reading order (left to right, top to bottom). */
export function groupsOf(layout: ViewGridLayout): ViewGridGroup[] {
	const out: ViewGridGroup[] = [];
	const walk = (node: ViewGridNode): void => {
		if (node.kind === "group") out.push(node);
		else for (const child of node.children) walk(child);
	};
	if (layout.root) walk(layout.root);
	return out;
}

/** Every view, in reading order. */
export const viewsOf = (layout: ViewGridLayout): string[] => groupsOf(layout).flatMap((group) => group.views);

export const findGroup = (layout: ViewGridLayout, id: string): ViewGridGroup | undefined =>
	groupsOf(layout).find((group) => group.id === id);

/** The group a view is in. */
export const groupOf = (layout: ViewGridLayout, view: string): ViewGridGroup | undefined =>
	groupsOf(layout).find((group) => group.views.includes(view));

/** The group used last, or the first one. */
export const focusedGroup = (layout: ViewGridLayout): ViewGridGroup | undefined =>
	(layout.focus === undefined ? undefined : findGroup(layout, layout.focus)) ?? groupsOf(layout)[0];

/** Replaces each node by what `map` makes of it, from the leaves up; `null` removes it. */
function mapNodes(node: ViewGridNode, map: (node: ViewGridNode) => ViewGridNode | null): ViewGridNode | null {
	if (node.kind === "group") return map(node);
	const children: ViewGridNode[] = [];
	const sizes: number[] = [];
	node.children.forEach((child, index) => {
		const mapped = mapNodes(child, map);
		if (mapped) {
			children.push(mapped);
			sizes.push(node.sizes[index] ?? 0);
		}
	});
	return map({ ...node, children, sizes });
}

/**
 * Puts a layout in order: no empty groups, no splits of one child, a split in a split of the same direction merged
 * into it, sizes that add up to 1, every group showing one of its views, and the focus on a group there is.
 */
export function normalize(layout: ViewGridLayout): ViewGridLayout {
	const tidy = (node: ViewGridNode): ViewGridNode | null => {
		if (node.kind === "group") {
			if (node.views.length === 0) return null;
			const active = node.active !== undefined && node.views.includes(node.active) ? node.active : node.views[0];
			return active === node.active ? node : { ...node, active };
		}
		if (node.children.length === 0) return null;
		if (node.children.length === 1) return node.children[0] ?? null;
		// A child split of the same direction gives its children to this one, in its share.
		const children: ViewGridNode[] = [];
		const sizes: number[] = [];
		node.children.forEach((child, index) => {
			const size = node.sizes[index] ?? 0;
			if (child.kind === "split" && child.direction === node.direction) {
				const total = sum(child.sizes) || 1;
				child.children.forEach((grandchild, at) => {
					children.push(grandchild);
					sizes.push((size * (child.sizes[at] ?? 0)) / total);
				});
			} else {
				children.push(child);
				sizes.push(size);
			}
		});
		return { ...node, children, sizes: shares(sizes) };
	};
	const root = layout.root ? mapNodes(layout.root, tidy) : null;
	const next = { root, focus: layout.focus };
	const focus =
		root && layout.focus !== undefined && findGroup(next, layout.focus) ? layout.focus : groupsOf(next)[0]?.id;
	return { root, focus };
}

const sum = (values: readonly number[]): number => values.reduce((total, value) => total + value, 0);

/** Sizes as shares adding up to 1; equal shares where they add up to nothing. */
function shares(sizes: readonly number[]): number[] {
	const total = sum(sizes.map((size) => (Number.isFinite(size) && size > 0 ? size : 0)));
	if (total <= 0) return sizes.map(() => 1 / sizes.length);
	return sizes.map((size) => (Number.isFinite(size) && size > 0 ? size : 0) / total);
}

/** Changes the group `id` by `change`. */
function changeGroup(
	layout: ViewGridLayout,
	id: string,
	change: (group: ViewGridGroup) => ViewGridNode | null,
): ViewGridLayout {
	if (!layout.root) return layout;
	const root = mapNodes(layout.root, (node) => (node.kind === "group" && node.id === id ? change(node) : node));
	return normalize({ root, focus: layout.focus });
}

/** Shows `view` in its group, and makes that group the one in use. */
export function activate(layout: ViewGridLayout, view: string): ViewGridLayout {
	const group = groupOf(layout, view);
	if (!group) return layout;
	if (group.active === view && layout.focus === group.id) return layout;
	return changeGroup({ ...layout, focus: group.id }, group.id, (node) => ({ ...node, active: view }) as ViewGridGroup);
}

/** Makes group `id` the one in use, without changing what it shows. */
export function focus(layout: ViewGridLayout, id: string): ViewGridLayout {
	return layout.focus === id || !findGroup(layout, id) ? layout : { ...layout, focus: id };
}

/** Closes `view`. Its group shows the tab beside it, or goes when it was the last one. */
export function close(layout: ViewGridLayout, view: string): ViewGridLayout {
	const group = groupOf(layout, view);
	if (!group) return layout;
	const at = group.views.indexOf(view);
	const views = group.views.filter((each) => each !== view);
	const active = group.active === view ? (views[Math.min(at, views.length - 1)] ?? undefined) : group.active;
	return changeGroup(layout, group.id, (node) => ({ ...(node as ViewGridGroup), views, active }));
}

/** Takes `view` out of the layout without anything else changing (the start of a move). */
function without(layout: ViewGridLayout, view: string): ViewGridLayout {
	const group = groupOf(layout, view);
	if (!group) return layout;
	const at = group.views.indexOf(view);
	const views = group.views.filter((each) => each !== view);
	const active = group.active === view ? views[Math.min(at, views.length - 1)] : group.active;
	if (!layout.root) return layout;
	// Not normalized yet: the group may be left empty, and goes after the view has landed (its ID may be the place).
	const root = mapNodes(layout.root, (node) =>
		node.kind === "group" && node.id === group.id ? { ...node, views, active } : node,
	);
	return { root, focus: layout.focus };
}

/** The axis and order of a side: a view put at the `left` goes first in a `row`. */
const SIDES: Record<ViewGridSide, { direction: ViewGridDirection; before: boolean }> = {
	left: { direction: "row", before: true },
	right: { direction: "row", before: false },
	top: { direction: "column", before: true },
	bottom: { direction: "column", before: false },
};

/**
 * Puts `view` (in no group) at `place`, and makes it show and its group the one in use. Beside a group, it gets a
 * new group, with `share` of the group's room (half by default).
 */
function put(layout: ViewGridLayout, view: string, place: ViewGridPlace, newGroup: string): ViewGridLayout {
	if (!layout.root) return singleGroup([view], newGroup);
	if (!("side" in place)) {
		const target = findGroup(layout, place.group);
		if (!target) return put(layout, view, { group: focusedGroup(layout)?.id ?? "" }, newGroup);
		const index = Math.min(Math.max(place.index ?? target.views.length, 0), target.views.length);
		const views = [...target.views.slice(0, index), view, ...target.views.slice(index)];
		return normalize({
			root: mapNodes(layout.root, (node) =>
				node.kind === "group" && node.id === target.id ? { ...node, views, active: view } : node,
			),
			focus: target.id,
		});
	}
	const { direction, before } = SIDES[place.side];
	const share = Math.min(Math.max(place.share ?? 0.5, 0.1), 0.9);
	const added: ViewGridGroup = { kind: "group", id: newGroup, views: [view], active: view };
	const insert = (node: ViewGridNode): ViewGridNode => {
		if (node.kind === "group") {
			if (node.id !== place.group) return node;
			// A group on its own, or in a split that runs the other way: a split of the two takes its place.
			return {
				kind: "split",
				id: newId("s"),
				direction,
				children: before ? [added, node] : [node, added],
				sizes: before ? [share, 1 - share] : [1 - share, share],
			};
		}
		// The group is a child of this split, which runs the same way: the new group goes next to it, in its room.
		const index = node.children.findIndex((child) => child.kind === "group" && child.id === place.group);
		if (index >= 0 && node.direction === direction) {
			const size = node.sizes[index] ?? 0;
			const children = [...node.children];
			const sizes = [...node.sizes];
			children.splice(before ? index : index + 1, 0, added);
			sizes.splice(index, 1, ...(before ? [size * share, size * (1 - share)] : [size * (1 - share), size * share]));
			return { ...node, children, sizes };
		}
		return { ...node, children: node.children.map(insert) };
	};
	const root = insert(layout.root);
	if (!findGroup({ root, focus: undefined }, newGroup)) return put(layout, view, { group: place.group }, newGroup);
	return normalize({ root, focus: newGroup });
}

/** Opens `view` (not in the layout yet) at `place`: in the group in use, unless told otherwise. */
export function open(layout: ViewGridLayout, view: string, place?: ViewGridPlace): ViewGridLayout {
	if (groupOf(layout, view)) return activate(layout, view);
	const where = place ?? { group: focusedGroup(layout)?.id ?? newId("g") };
	return put(layout, view, where, newId("g"));
}

/**
 * Moves `view` to `place`: among the tabs of a group (its own included, to another position), or beside a group in a
 * group of its own. Moving a group's only view beside that group changes nothing.
 */
export function move(layout: ViewGridLayout, view: string, place: ViewGridPlace): ViewGridLayout {
	const from = groupOf(layout, view);
	if (!from) return layout;
	if ("side" in place) {
		if (place.group === from.id && from.views.length === 1) return activate(layout, view);
		return put(without(layout, view), view, place, newId("g"));
	}
	let index = place.index;
	// Within its own group, the index counts the tabs with the view still among them.
	if (place.group === from.id && index !== undefined && index > from.views.indexOf(view)) index -= 1;
	return put(without(layout, view), view, { group: place.group, index }, newId("g"));
}

/** Sets the shares of the split `id`'s children (each at least `least`, as a share). */
export function resize(layout: ViewGridLayout, id: string, sizes: readonly number[]): ViewGridLayout {
	if (!layout.root) return layout;
	const root = mapNodes(layout.root, (node) =>
		node.kind === "split" && node.id === id && node.children.length === sizes.length
			? { ...node, sizes: shares(sizes) }
			: node,
	);
	return { root, focus: layout.focus };
}

/** Whether `layout` is one this code can show: well formed, with each view in one group only. */
export function isValidLayout(value: unknown): value is ViewGridLayout {
	if (typeof value !== "object" || value === null) return false;
	const { root, focus } = value as { root?: unknown; focus?: unknown };
	if (focus !== undefined && typeof focus !== "string") return false;
	const seen = new Set<string>();
	const ids = new Set<string>();
	const valid = (node: unknown, depth: number): boolean => {
		if (depth > 16 || typeof node !== "object" || node === null) return false;
		const each = node as Record<string, unknown>;
		if (typeof each.id !== "string" || ids.has(each.id)) return false;
		ids.add(each.id);
		if (each.kind === "group") {
			if (!Array.isArray(each.views) || each.views.length === 0) return false;
			for (const view of each.views) {
				if (typeof view !== "string" || seen.has(view)) return false;
				seen.add(view);
			}
			return each.active === undefined || (typeof each.active === "string" && each.views.includes(each.active));
		}
		if (each.kind !== "split" || (each.direction !== "row" && each.direction !== "column")) return false;
		if (!Array.isArray(each.children) || !Array.isArray(each.sizes) || each.children.length !== each.sizes.length)
			return false;
		if (each.children.length < 2) return false;
		return (
			each.sizes.every((size) => typeof size === "number" && Number.isFinite(size) && size >= 0) &&
			each.children.every((child) => valid(child, depth + 1))
		);
	};
	return root === null || valid(root, 0);
}
