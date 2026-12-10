// The moves of a session's area (target §20 "The session frame", §21 "Back, reload, links"): the stored area
// (`area-grid.ts`) with the address's focused view in it, and every move that opens, focuses, arranges, closes or moves
// inside a view. The focused view and its piece are the coding app's piece (`~side/<part>/<entry piece…>`,
// `~thing/<thing>/<view piece…>`; the transcript: none for the main conversation, `~c/<conversation>` for a subagent's
// shown in its place), so a link, a reload or Back lands on them; the other views keep their last piece, and the
// transcript the conversation it shows, in the stored area. Showing a subagent's conversation is a step; going back to
// the main one a replace (a Back when the entry below shows it).
//
// On a desktop focusing a view (its tab, a toggle, an open with the focus, an entry's `go`) is a history step;
// closing one is a replace (the focus goes to its neighbour, else the transcript); the agent's open without the focus,
// drags, splits and resizes write the stored area only. On a phone one view shows at a time: from the transcript to a
// view, or back to it, is a step; from one view to another a replace, so Back from any view lands on the transcript;
// closing the shown view shows the transcript. A close whose replace repeats the entry below goes back to it (the
// history owner's rule), so no Back after a close lands on the same screen again.
// A side entry the address names that the registry doesn't have (its plugin went, a typo in a link) falls back to the
// transcript in place; a stored view of such an entry stays stored but isn't shown, so it comes back with its plugin.

import type { ConversationKey, ThingId } from "@earendil-works/p4/v1";
import {
	groupOf,
	keepPanes,
	type PaneId,
	type PaneNode,
	type SessionSide,
	type SideOpenOptions,
	type SidePartToken,
	type StoredGrid,
	useNarrowViewport,
	type ViewRoute,
} from "@earendil-works/p4/v1/web";
import { useEffect, useMemo, useRef } from "react";
import { type CodingRoute, MAIN } from "./app-route.ts";
import {
	type AreaFocus,
	type AreaGrid,
	type AreaView,
	arranged,
	closeViews,
	openView,
	paneOfView,
	samePiece,
	seen,
	TRANSCRIPT,
	withFocused,
	withPiece,
} from "./area-grid.ts";
import type { SidePart } from "./session-parts.ts";

/** What the frame draws the area from, and how it moves. */
export type AreaMoves = {
	/** The area as shown: the stored one with the focused view in it, without views of entries the registry lacks. */
	readonly grid: AreaGrid;
	/** The focused view's pane: the address's (the transcript when it names none). */
	readonly focused: PaneId;
	/** Whether one view shows at a time (the viewport's form). */
	readonly narrow: boolean;
	/** What the frame provides to what it shows (`useSessionSide`). */
	readonly side: SessionSide;
	/** The side entries open in the area, by part (their header toggles show pressed). */
	readonly openParts: ReadonlySet<string>;
	/** What changes the area: one object for the hook's life. */
	readonly act: AreaActions;
};

/** What changes the area, each acting on the area, the focus and the route as they are at the call. */
export type AreaActions = {
	/** Focuses the view `pane` (a tab, a bar, a chip; the transcript too). */
	focus(pane: PaneId): void;
	/** Closes the views `panes`; when the focus moves, the address is replaced (no Back step). */
	close(panes: readonly PaneId[]): void;
	/** The person's arrangement (a drag, a split, a resize, a tab shown): the area only, never the focus. */
	arrange(tree: PaneNode): void;
	/** The view `pane` moved inside itself (`how`: a push or a replace). */
	piece(pane: PaneId, piece: readonly string[], how: "push" | "replace"): void;
	/** The view `pane` was shown to the person: no longer unseen. */
	seen(pane: PaneId): void;
	/** A side entry's header toggle: opens it with the focus at its kept piece, or closes it when open. */
	toggle(part: string): void;
	/** Shows `conversation` (a subagent's; `null`: the main one) in the transcript, with the focus. */
	conversation(conversation: ConversationKey | null): void;
};

/** The area's moves over the app's `route`, the registry's side `entries`, and the session's stored area. */
export function useAreaMoves(
	route: ViewRoute<CodingRoute>,
	entries: readonly SidePart[],
	[stored, setStored]: StoredGrid<AreaGrid>,
): AreaMoves {
	const narrow = useNarrowViewport();
	const asked = focusOfRoute(route);
	const part = asked.kind === "view" && asked.view.kind === "part" ? asked.view.part : undefined;
	const missing = part !== undefined && !entries.some((entry) => entry.part === part);
	const focus: AreaFocus = missing ? MAIN_FOCUS : asked;
	const grid = withFocused(stored, focus);
	const focused = focus.kind === "transcript" ? TRANSCRIPT : paneOfView(focus.view);
	useEffect(() => {
		if (missing) route.replace(MAIN);
	}, [missing, route]);
	// The focused view's stored state follows the address: written once it differs (a write per change, not per render).
	useEffect(() => {
		if (grid !== stored) setStored(grid);
	}, [grid, stored, setStored]);
	// What the actions read: set by each render; the area's changes made before the next render compose.
	const latest = useRef<Latest>({ grid, focused, route, setStored, narrow, entries });
	latest.current = { grid, focused, route, setStored, narrow, entries };
	const act = useMemo(() => areaActions(latest), []);
	const side = useMemo<SessionSide>(
		() => ({
			open: (target: SidePartToken<unknown> | ThingId, value?: unknown, options?: SideOpenOptions) => {
				// The overloads' two forms: a thing's id (a text) with its options, or an entry's token, value, options.
				if (typeof target === "string") openIn(latest, { kind: "thing", thing: target }, value as SideOpenOptions);
				else openIn(latest, { kind: "part", part: target.part, value }, options);
			},
		}),
		[],
	);
	const shown = useMemo(() => {
		const known = (pane: PaneId) => {
			const view = grid.views[pane];
			return view?.kind === "thing" || entries.some((entry) => entry.part === view?.part);
		};
		const tree = keepPanes(grid.tree, (pane) => pane === TRANSCRIPT || known(pane)) ?? grid.tree;
		return tree === grid.tree ? grid : { ...grid, tree };
	}, [grid, entries]);
	const openParts = useMemo(
		() => new Set(Object.values(shown.views).flatMap((view) => (view.kind === "part" ? [view.part] : []))),
		[shown],
	);
	return { grid: shown, focused, narrow, side, openParts, act };
}

/** What the actions read, set by each render (`grid` also by each write). */
type Latest = {
	grid: AreaGrid;
	readonly focused: PaneId;
	readonly route: ViewRoute<CodingRoute>;
	readonly setStored: (grid: AreaGrid) => void;
	readonly narrow: boolean;
	readonly entries: readonly SidePart[];
};

/** The area's actions over what `latest` holds at each call (see `AreaActions`). */
function areaActions(latest: { current: Latest }): AreaActions {
	const write = (change: (grid: AreaGrid) => AreaGrid) => {
		const next = change(latest.current.grid);
		if (next === latest.current.grid) return;
		latest.current.grid = next;
		latest.current.setStored(next);
	};
	const actions: AreaActions = {
		focus: (pane) => {
			const { grid, focused } = latest.current;
			if (pane === focused) return;
			show(latest.current, pane === TRANSCRIPT ? undefined : grid.views[pane]);
		},
		close: (panes) => {
			const { grid, focused, route, narrow } = latest.current;
			const closed = closeViews(grid, panes, focused);
			write(() => closed.grid);
			if (closed.focus === focused) return;
			// On a phone closing the shown view shows Chat, as Back from any view does.
			const view = closed.focus === TRANSCRIPT || narrow ? undefined : closed.grid.views[closed.focus];
			if (view === undefined) route.replace(transcriptRoute(closed.grid.conversation));
			else route.replace(routeOfView(view), view.piece);
		},
		arrange: (tree) => write((grid) => arranged(grid, tree)),
		piece: (pane, piece, how) => {
			const { grid, focused, route, narrow } = latest.current;
			const view = grid.views[pane];
			if (view === undefined) return;
			if (pane !== focused) {
				if (how === "push") show(latest.current, { ...view, piece });
				else write((now) => withPiece(now, pane, piece));
			} else if (how === "push" && !narrow) route.go(routeOfView(view), piece);
			else route.replace(routeOfView(view), piece);
		},
		seen: (pane) => write((grid) => seen(grid, pane)),
		toggle: (part) => {
			const pane = paneOfView({ kind: "part", part, piece: [] });
			if (latest.current.grid.views[pane] !== undefined) actions.close([pane]);
			else show(latest.current, { kind: "part", part, piece: [] });
		},
		conversation: (conversation) => {
			const { grid, focused, route } = latest.current;
			if (focused === TRANSCRIPT && grid.conversation === conversation) return;
			if (conversation === null) route.replace(MAIN);
			else route.go({ kind: "conversation", conversation });
		},
	};
	return actions;
}

/** What `useSessionSide().open` asks for: an entry with a value of its token's type, or a thing. */
type Asked =
	| { readonly kind: "part"; readonly part: string; readonly value: unknown }
	| { readonly kind: "thing"; readonly thing: ThingId };

/**
 * Opens `asked` in the area: with the focus (the default) it becomes the focused view (see `show`); without, it is
 * placed by the area's rule and stays unseen until shown. An entry the registry doesn't have opens nothing. A value
 * left out keeps the view where it was, else its start.
 */
function openIn(latest: { current: Latest }, asked: Asked, options: SideOpenOptions | undefined): void {
	const { grid, focused, entries } = latest.current;
	const entry = asked.kind === "part" ? entries.find((part) => part.part === asked.part) : undefined;
	if (asked.kind === "part" && entry === undefined) return;
	const start = asked.kind === "part" ? { kind: "part" as const, part: asked.part } : asked;
	const kept = grid.views[paneOfView({ ...start, piece: [] })]?.piece ?? [];
	const piece = asked.kind === "part" && asked.value !== undefined ? entry!.pieceOf(asked.value) : kept;
	const view: AreaView = { ...start, piece };
	if (options?.focus !== false) {
		show(latest.current, view);
		return;
	}
	const focusedGroup = groupOf(grid.tree, focused)?.paneGroup;
	const next = openView(grid, view, { focus: false, focusedGroup });
	latest.current.grid = next;
	latest.current.setStored(next);
}

/**
 * Makes `view` (`undefined`: the transcript) the focused view at its piece: a desktop's step; on a phone a step from
 * or to the transcript and a replace between two views. Nothing when it is focused already at that piece.
 */
function show(now: Latest, view: AreaView | undefined): void {
	const { focused, route, narrow, grid } = now;
	const pane = view === undefined ? TRANSCRIPT : paneOfView(view);
	if (pane === focused && (view === undefined || samePiece(view.piece, route.inner))) return;
	const between = narrow && focused !== TRANSCRIPT && view !== undefined;
	// The transcript shows the conversation it showed last.
	if (view === undefined) route.go(transcriptRoute(grid.conversation));
	else if (between) route.replace(routeOfView(view), view.piece);
	else route.go(routeOfView(view), view.piece);
}

/** The transcript focused on the main conversation. */
const MAIN_FOCUS: AreaFocus = { kind: "transcript", conversation: null };

/** What the app's route focuses: a view at the route's piece, else the transcript with its conversation. */
function focusOfRoute(route: ViewRoute<CodingRoute>): AreaFocus {
	const { value, inner } = route;
	if (value.kind === "side") return { kind: "view", view: { kind: "part", part: value.part, piece: inner } };
	if (value.kind === "thing") return { kind: "view", view: { kind: "thing", thing: value.thing, piece: inner } };
	if (value.kind === "conversation") return { kind: "transcript", conversation: value.conversation };
	return MAIN_FOCUS;
}

/** The app's route showing `conversation` (`null`: the main one) in the transcript. */
function transcriptRoute(conversation: ConversationKey | null): CodingRoute {
	return conversation === null ? MAIN : { kind: "conversation", conversation };
}

/** The app's route naming `view`. */
function routeOfView(view: AreaView): CodingRoute {
	return view.kind === "part" ? { kind: "side", part: view.part } : { kind: "thing", thing: view.thing };
}
