// A session's views (plugins/views): the transcript with its composer, the steps of a run of the agent's work, and
// the plugin views the agent opened, arranged in a view grid. The arrangement is the owner's, kept by the server for
// every device, and shows at once as this browser last knew it; a change shows at once and is saved a moment later. A
// guest arranges the views on its own page.
//
// PORT: only the presentational arrangement logic is here. The source's data wiring is not ported:
// `useSessionViews` (the server-kept arrangement: useObject/useReadable/useLastKnown/liveIn/keptIn/SessionViews) and
// `usePluginViews` (the session's PluginViews object). The wiring layer keeps a `Views` value itself and feeds the
// pure functions below. The types the source took from ../views/contract.ts (SessionLayout, isSessionLayout,
// PluginView, Arrangement, pluginViewKey, TRANSCRIPT_VIEW) are copied here, marked below.

import { useCallback, useState, useSyncExternalStore } from "react";
import { ViewLayout } from "../ui/index.ts";

type Layout = ViewLayout.ViewGridLayout;

// PORT: copied from the old app's plugins/views/contract.ts (types and small helpers only; the schemas and remote
// objects stayed behind).
type Node =
	| { kind: "group"; id: string; views: string[]; active?: string | undefined }
	| { kind: "split"; id: string; direction: "row" | "column"; children: Node[]; sizes: number[] };

/** A session's views and their arrangement, as the server keeps it. */
export type SessionLayout = {
	version: 1;
	views: {
		id: string;
		view: { kind: "transcript" } | { kind: "steps"; item?: string | undefined } | { kind: "plugin"; view: string };
	}[];
	root: Node | null;
	focus?: string | undefined;
	shown?: Record<string, number> | undefined;
	arranged?: number | undefined;
};

/** A plugin view of a session: its kind, the item it shows, its title, and when the agent last asked to show it. */
export type PluginView = {
	id: string;
	kind: string;
	item?: string | undefined;
	title: string;
	/** When the agent last opened or showed it: pages bring it to the front (and show it again) when this grows. */
	focus: number;
	created: number;
};

/** How the agent last asked the views to be laid out, and when. Each arrangement is adopted once. */
export type Arrangement = { layout: unknown; stamp: number };

/** The ID a plugin view has in an arrangement: its own, prefixed (the transcript and the steps view have fixed IDs). */
export const pluginViewKey = (id: string): string => `plugin:${id}`;

/** The transcript's ID where the agent names views (`view_arrange`): the chat is no plugin view, but is arranged too. */
export const TRANSCRIPT_VIEW = "transcript";

// PORT: the source checked a saved layout with the contract's compiled schema (`isSessionLayout`); this structural
// check keeps `fromSaved` safe without the old app's schema compiler.
export function isSessionLayout(value: unknown): value is SessionLayout {
	if (typeof value !== "object" || value === null) return false;
	const layout = value as Record<string, unknown>;
	if (layout.version !== 1 || !Array.isArray(layout.views)) return false;
	const isNode = (node: unknown, depth: number): boolean => {
		if (depth > 16 || typeof node !== "object" || node === null) return false;
		const record = node as Record<string, unknown>;
		if (record.kind === "group")
			return (
				typeof record.id === "string" &&
				Array.isArray(record.views) &&
				record.views.length > 0 &&
				record.views.every((view) => typeof view === "string") &&
				(record.active === undefined || typeof record.active === "string")
			);
		if (record.kind === "split")
			return (
				typeof record.id === "string" &&
				(record.direction === "row" || record.direction === "column") &&
				Array.isArray(record.children) &&
				record.children.length >= 2 &&
				record.children.every((child) => isNode(child, depth + 1)) &&
				Array.isArray(record.sizes) &&
				record.sizes.every((size) => typeof size === "number")
			);
		return false;
	};
	if (layout.root !== null && !isNode(layout.root, 0)) return false;
	return layout.views.every((entry: unknown) => {
		if (typeof entry !== "object" || entry === null) return false;
		const { id, view } = entry as Record<string, unknown>;
		if (typeof id !== "string" || typeof view !== "object" || view === null) return false;
		const kind = (view as Record<string, unknown>).kind;
		return kind === "transcript" || kind === "steps" || kind === "plugin";
	});
}

export type View = SessionLayout["views"][number]["view"];

/** The transcript and the steps view: one of each per session, so they have fixed IDs. */
export const TRANSCRIPT = "transcript";
export const STEPS = "steps";

/** A session's views and their arrangement, as the grid takes them. */
export interface Views {
	readonly grid: Layout;
	readonly views: ReadonlyMap<string, View>;
	/** The `focus` stamps of the plugin views this arrangement took in, by their IDs in the session. */
	readonly shown?: Readonly<Record<string, number>> | undefined;
	/** The stamp of the agent's arrangement this one adopted last. */
	readonly arranged?: number | undefined;
}

export const DEFAULT: Views = {
	grid: { root: { kind: "group", id: "main", views: [TRANSCRIPT], active: TRANSCRIPT }, focus: "main" },
	views: new Map([[TRANSCRIPT, { kind: "transcript" }]]),
};

/** A saved arrangement as the grid takes it; a broken or foreign one is the default. */
export function fromSaved(saved: SessionLayout | null | undefined): Views {
	if (!saved || !isSessionLayout(saved)) return DEFAULT;
	const grid = { root: saved.root, focus: saved.focus } as Layout;
	if (!ViewLayout.isValidLayout(grid)) return DEFAULT;
	const views = new Map(saved.views.map((entry) => [entry.id, entry.view]));
	// Every view in the arrangement is known; one that is not (written by newer code) leaves.
	let tidy = grid;
	for (const id of ViewLayout.viewsOf(grid)) if (!views.has(id)) tidy = ViewLayout.close(tidy, id);
	return {
		grid: tidy,
		views,
		...(saved.shown ? { shown: saved.shown } : {}),
		...(saved.arranged === undefined ? {} : { arranged: saved.arranged }),
	};
}

/** The arrangement as it is saved: only the views it holds. */
export function toSaved({ grid, views, shown, arranged }: Views): SessionLayout {
	const ids = ViewLayout.viewsOf(grid);
	return {
		version: 1,
		views: ids.flatMap((id) => {
			const view = views.get(id);
			return view ? [{ id, view }] : [];
		}),
		root: grid.root as SessionLayout["root"],
		...(grid.focus === undefined ? {} : { focus: grid.focus }),
		...(shown && Object.keys(shown).length ? { shown: { ...shown } } : {}),
		...(arranged === undefined ? {} : { arranged }),
	};
}

/** A change is saved this long (ms) after the last one: a resize changes the arrangement many times a second. */
export const SAVE_AFTER = 400;

// PORT: `useSessionViews` is not ported (data wiring: the server-kept arrangement). This page-local stand-in keeps
// the same shape — `[views, change]` — so the wiring layer can swap in a server-backed version; here a change shows
// at once and lives only as long as the page.
export function useLocalViews(): readonly [Views, (change: (views: Views) => Views) => void] {
	const [views, setViews] = useState<Views>(DEFAULT);
	const change = useCallback((edit: (views: Views) => Views) => {
		setViews((before) => edit(before));
	}, []);
	return [views, change];
}

/** Opens the transcript again (all views were closed). */
export const openTranscript = (views: Views): Views => ({
	...views,
	grid: ViewLayout.open(views.grid, TRANSCRIPT),
	views: new Map(views.views).set(TRANSCRIPT, { kind: "transcript" }),
});

/**
 * Shows the steps of the run `item`: in the steps view, opened if it is not there. Where views show one at a time,
 * among the transcript's tabs; else beside the transcript, at the right, in a narrower share.
 */
export function openSteps(views: Views, item: string, oneAtATime: boolean): Views {
	const map = new Map(views.views).set(STEPS, { kind: "steps", item });
	if (ViewLayout.groupOf(views.grid, STEPS))
		return { ...views, grid: ViewLayout.activate(views.grid, STEPS), views: map };
	const beside = ViewLayout.groupOf(views.grid, TRANSCRIPT) ?? ViewLayout.focusedGroup(views.grid);
	const grid =
		oneAtATime || !beside
			? ViewLayout.open(views.grid, STEPS, beside ? { group: beside.id } : undefined)
			: ViewLayout.open(views.grid, STEPS, { group: beside.id, side: "right", share: 0.4 });
	return { ...views, grid, views: map };
}

/** The run whose steps show (in the steps view, while it is the one its group shows). */
export function shownSteps(views: Views): string | undefined {
	const group = ViewLayout.groupOf(views.grid, STEPS);
	const view = views.views.get(STEPS);
	return group?.active === STEPS && view?.kind === "steps" ? view.item : undefined;
}

/** The plugin view a view of the arrangement is (its ID in the session), if it is one. */
export const pluginViewOf = (view: View | undefined): string | undefined =>
	view?.kind === "plugin" ? view.view : undefined;

/** How long (ms) after the agent opened or showed a view a phone switches to it: later, it only gets a tab. */
const RECENT = 60_000;

/**
 * Where a plugin view opens: among the other plugin views; else beside the transcript, at the right (where views show
 * one at a time, among its tabs); else in the group in use.
 */
function placePluginView(views: Views, grid: Layout, key: string, oneAtATime: boolean): Layout {
	if (ViewLayout.groupOf(grid, key)) return ViewLayout.activate(grid, key);
	const sibling = [...views.views].find(
		([other, view]) => other !== key && view.kind === "plugin" && ViewLayout.groupOf(grid, other),
	);
	const among = sibling ? ViewLayout.groupOf(grid, sibling[0]) : undefined;
	if (among) return ViewLayout.open(grid, key, { group: among.id });
	const beside = ViewLayout.groupOf(grid, TRANSCRIPT) ?? ViewLayout.focusedGroup(grid);
	if (oneAtATime || !beside) return ViewLayout.open(grid, key, beside ? { group: beside.id } : undefined);
	return ViewLayout.open(grid, key, { group: beside.id, side: "right", share: 0.5 });
}

/**
 * The arrangement with the session's plugin views as they are now: views closed since (by the agent, or by someone
 * else) leave; the agent's newest arrangement is adopted once (views it leaves out are hidden until the agent shows
 * them again); a view the agent opened or showed again since this arrangement took it in comes to the front. The same
 * `views` when nothing changes.
 */
export function withPluginViews(
	views: Views,
	plugin: readonly PluginView[],
	arrangement: Arrangement | null | undefined,
	oneAtATime: boolean,
	now: number,
): Views {
	const byId = new Map(plugin.map((view) => [view.id, view]));
	let grid = views.grid;
	const map = new Map(views.views);
	let changed = false;
	for (const [key, view] of views.views) {
		const id = pluginViewOf(view);
		if (id === undefined || byId.has(id)) continue;
		grid = ViewLayout.close(grid, key);
		map.delete(key);
		changed = true;
	}
	const shown: Record<string, number> = {};
	for (const [id, focus] of Object.entries(views.shown ?? {}))
		if (byId.has(id)) shown[id] = focus;
		else changed = true;
	let arranged = views.arranged;
	if (arrangement && arrangement.stamp > (arranged ?? 0)) {
		const root = arrangedTree(arrangement.layout, byId);
		if (root) {
			grid = ViewLayout.normalize({ root, focus: ViewLayout.focusedGroup({ root, focus: undefined })?.id });
			map.set(TRANSCRIPT, { kind: "transcript" });
			for (const view of plugin) map.set(pluginViewKey(view.id), { kind: "plugin", view: view.id });
		}
		for (const view of plugin) shown[view.id] = view.focus;
		arranged = arrangement.stamp;
		changed = true;
	}
	for (const view of [...plugin].sort((a, b) => a.focus - b.focus)) {
		const seen = shown[view.id];
		if (seen !== undefined && view.focus <= seen) continue;
		const key = pluginViewKey(view.id);
		map.set(key, { kind: "plugin", view: view.id });
		const before = ViewLayout.focusedGroup(grid)?.active;
		grid = placePluginView({ ...views, views: map }, grid, key, oneAtATime);
		// Opened a while ago (the page was away): a phone keeps showing what it showed, the view gets a tab.
		if (oneAtATime && now - view.focus > RECENT && before !== undefined) grid = ViewLayout.activate(grid, before);
		shown[view.id] = view.focus;
		changed = true;
	}
	return changed ? { grid, views: map, shown, ...(arranged === undefined ? {} : { arranged }) } : views;
}

/**
 * The tree of an agent's arrangement (checked by `arrangementError` when it was made) in the grid's terms, keeping
 * only the transcript and the views of `known`: views closed since drop out; the transcript comes first in a row when
 * it was left out.
 */
function arrangedTree(value: unknown, known: ReadonlyMap<string, PluginView>): ViewLayout.ViewGridNode | undefined {
	const keyOf = (id: unknown): string | undefined =>
		id === TRANSCRIPT_VIEW ? TRANSCRIPT : typeof id === "string" && known.has(id) ? pluginViewKey(id) : undefined;
	const group = (views: readonly string[], active?: string): ViewLayout.ViewGridNode => ({
		kind: "group",
		id: ViewLayout.newId("g"),
		views,
		active: active ?? views[0],
	});
	const split = (
		direction: "row" | "column",
		children: ViewLayout.ViewGridNode[],
		sizes: number[],
	): ViewLayout.ViewGridNode => {
		const total = sizes.reduce((sum, size) => sum + size, 0);
		return {
			kind: "split",
			id: ViewLayout.newId("s"),
			direction,
			children,
			sizes: sizes.map((size) => size / total),
		};
	};
	const build = (node: unknown, depth: number): ViewLayout.ViewGridNode | undefined => {
		if (depth > 8) return undefined;
		const key = keyOf(node);
		if (key !== undefined) return group([key]);
		if (typeof node !== "object" || node === null || Array.isArray(node)) return undefined;
		const record = node as Record<string, unknown>;
		if (Array.isArray(record.tabs)) {
			const views = [...new Set(record.tabs.map(keyOf).filter((each) => each !== undefined))];
			if (!views.length) return undefined;
			const active = keyOf(record.active);
			return group(views, active !== undefined && views.includes(active) ? active : undefined);
		}
		const direction = Array.isArray(record.row) ? "row" : "column";
		const list: unknown[] = Array.isArray(record.row)
			? record.row
			: Array.isArray(record.column)
				? record.column
				: [];
		const sizes = Array.isArray(record.sizes) ? record.sizes : [];
		const children: ViewLayout.ViewGridNode[] = [];
		const shares: number[] = [];
		list.slice(0, 16).forEach((child, index) => {
			const built = build(child, depth + 1);
			if (!built) return;
			children.push(built);
			const share = sizes[index];
			shares.push(typeof share === "number" && share > 0 ? share : 1);
		});
		if (children.length <= 1) return children[0];
		return split(direction, children, shares);
	};
	const tree = build(value, 0);
	if (!tree) return undefined;
	const all = ViewLayout.viewsOf({ root: tree, focus: undefined });
	// A view named twice (the check refuses it; an older document may hold it) would break the grid: none of it then.
	if (new Set(all).size !== all.length) return undefined;
	return all.includes(TRANSCRIPT) ? tree : split("row", [group([TRANSCRIPT]), tree], [0.4, 0.6]);
}

/** A phone's width (composer.tsx has the same query): views show one at a time. */
const ONE_AT_A_TIME = "(max-width: 40rem)";

export function useOneAtATime(): boolean {
	return useSyncExternalStore(
		(changed) => {
			const query = matchMedia(ONE_AT_A_TIME);
			query.addEventListener("change", changed);
			return () => query.removeEventListener("change", changed);
		},
		() => matchMedia(ONE_AT_A_TIME).matches,
	);
}
