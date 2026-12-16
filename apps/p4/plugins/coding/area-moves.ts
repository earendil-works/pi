// The moves of a session's area (target §20 "The session frame", §21 "Back, reload, links"): every move that opens,
// focuses, arranges, closes or moves inside a view. The focused view and its piece are in the address, so a link, a
// reload or Back lands on them; the other views keep their last piece in the stored area.
//
// On a desktop focusing a view (its tab, a pick from a "+" menu, an open with the focus, an entry's `go`) is a history
// step, but a press inside a view focuses it in place (a replace; a press on a control, a link or a button among them,
// focuses nothing: an open's step is the one step);
// closing one is a replace (the focus goes to its neighbour, else the transcript); the agent's open without the focus,
// drags, splits and resizes write the stored area only. On a phone one view shows at a time: from the transcript to a
// view, or back to it, is a step; from one view to another a replace, so Back from any view lands on the transcript;
// closing the shown view shows the transcript. A close whose replace repeats the entry below goes back to it (the
// history owner's rule), so no Back after a close lands on the same screen again.
// A side entry with a tab per piece (an open file) has a view per piece: a move inside one to another piece focuses
// that piece's tab (opening it), a step or a replace as the move says, and leaves the first one open.
// A side entry the address names that the registry doesn't have (its plugin went, a typo in a link) falls back to the
// transcript in place; a stored view of such an entry stays stored but isn't shown, so it comes back with its plugin.

import type { ThingId } from "@earendil-works/p4/v1";
import type { ConversationKey } from "@earendil-works/p4/v1/harness";
import { type SidePartToken, useNarrowViewport, useScreenId, type ViewRoute } from "@earendil-works/p4/v1/web";
import {
	groupOf,
	type PaneEdit,
	type PaneFocus,
	type PaneGroupId,
	type PaneId,
} from "@earendil-works/p4/v1/web/layout";
import type { SessionSide, SideOpenOptions, SidePlacement, SideTabs } from "@earendil-works/p4/v1/web/transcript";
import { useEffect, useId, useLayoutEffect, useMemo, useRef } from "react";
import { type CodingRoute, MAIN } from "./app-route.ts";
import {
	type AreaFocus,
	type AreaGrid,
	type AreaView,
	arranged,
	closeViews,
	openView,
	paneOfView,
	type StoredArea,
	samePiece,
	seen,
	TRANSCRIPT,
	withFocused,
	withPiece,
} from "./area-grid.ts";
import type { SidePart } from "./session-parts.ts";

/** A pick from a "+" menu: a side entry by its part, or a thing living in the session. */
export type AddPick =
	| { readonly kind: "part"; readonly part: string }
	| { readonly kind: "thing"; readonly thing: ThingId };

/** What the frame draws the area from, and how it moves. */
export type AreaMoves = {
	/**
	 * The area as shown: the stored one with the focused view in it, its whole tree (the layout hides the views of
	 * entries the registry lacks, which keep their place).
	 */
	readonly grid: AreaGrid;
	/** The focused view's pane: the address's (the transcript when it names none). */
	readonly focused: PaneId;
	/** Whether one view shows at a time (the viewport's form). */
	readonly narrow: boolean;
	/** What the frame provides to what it shows (`useSessionSide`). */
	readonly side: SessionSide;
	/** The side entries open in the area, by part (an entry with one tab leaves the "+" menu while open). */
	readonly openParts: ReadonlySet<string>;
	/** The things open in the area (one open leaves the "+" menu). */
	readonly openThings: ReadonlySet<ThingId>;
	/** What changes the area: one object for the hook's life. */
	readonly act: AreaActions;
};

/** What changes the area, each acting on the area, the focus and the route as they are at the call. */
export type AreaActions = {
	/**
	 * Focuses the view `pane` (the transcript too): by its tab, a bar or a chip as an open with the focus does, by a
	 * press inside it in place (a replace).
	 */
	focus(pane: PaneId, how: PaneFocus): void;
	/** Closes the views `panes`; when the focus moves, the address is replaced (no Back step). */
	close(panes: readonly PaneId[]): void;
	/** The person's arrangement (a drag, a split, a resize, a tab shown), by ids: the area only, never the focus. */
	arrange(edit: PaneEdit): void;
	/** The view `pane` moved inside itself (`how`: a push or a replace). */
	piece(pane: PaneId, piece: readonly string[], how: "push" | "replace"): void;
	/** The view `pane` was shown to the person: no longer unseen. */
	seen(pane: PaneId): void;
	/**
	 * `pick` (a side entry or a thing) picked from a "+" menu: opens it with the focus, placed from group `group` (the
	 * band the menu is on: below it, or beside it), or by the area's rule where no group is named (the phone's strip);
	 * one open already is focused where it is.
	 */
	add(pick: AddPick, group?: PaneGroupId): void;
	/** Shows the area of `conversation` (a subagent's; `null`: the main one), its transcript focused. */
	conversation(conversation: ConversationKey | null): void;
};

/**
 * The moves of the area of `conversation` (`null`: the main one's) over the app's `route`, the registry's side
 * `entries`, and that area as stored.
 */
export function useAreaMoves(
	route: ViewRoute<CodingRoute>,
	conversation: ConversationKey | null,
	entries: readonly SidePart[],
	[stored, setStored]: StoredArea,
): AreaMoves {
	const narrow = useNarrowViewport();
	const asked = focusOfRoute(route, entries);
	const part = asked.kind === "view" && asked.view.kind === "part" ? asked.view.part : undefined;
	const missing = part !== undefined && !entries.some((entry) => entry.part === part);
	const focus: AreaFocus = missing ? TRANSCRIPT_FOCUS : asked;
	const grid = withFocused(stored, focus, placementOf(entries, focus));
	const focused = focus.kind === "transcript" ? TRANSCRIPT : paneOfView(focus.view);
	useEffect(() => {
		if (missing) route.replace(transcriptRoute(conversation));
	}, [missing, route, conversation]);
	// What the actions read: set at each commit (never during a render that may be thrown away), before any view's
	// passive effect, so an action a view takes as it shows (`seen`) composes with the address's grid; the area's changes
	// made before the next commit compose. A view the actions last moved the focus to stays pending while the route and
	// the history entry are the ones they moved from (its move may wait behind a traversal of the history owner's): that
	// view's own piece moves meanwhile (a press, then a button's replace in it) go to the route, composing with the move.
	// Only those: the focus the actions compare a new choice with is the route's, so a move dropped (the person's Back) or
	// refused never keeps the next choice from being made. The limit: the page isn't told of a refused write, so after
	// the browser refuses a press's move the pressed view stays pending, and its own later replace (without a press) can
	// still take the address.
	const screen = useScreenId();
	const latest = useRef<Latest>({
		grid,
		focused,
		pending: undefined,
		closed: undefined,
		route,
		screen,
		conversation,
		setStored,
		narrow,
		entries,
	});
	// The grid the last commit left the actions: an action's write since that this render's `stored` doesn't have yet is
	// newer than this render's grid.
	const committed = useRef(grid);
	useLayoutEffect(() => {
		// A change of main can switch the stored area while its conversation stays on screen.
		const sameArea = latest.current.setStored === setStored;
		const acted = sameArea && latest.current.grid !== committed.current && latest.current.grid !== stored;
		const kept = latest.current.pending;
		const pending = sameArea && kept?.route === route && kept.screen === screen ? kept : undefined;
		// The focused view the actions closed, while the address still focuses it: the stored grid without it holds.
		const closed = sameArea && latest.current.closed === focused ? focused : undefined;
		const now = acted ? latest.current.grid : closed === undefined ? grid : stored;
		latest.current = { grid: now, focused, pending, closed, route, screen, conversation, setStored, narrow, entries };
		committed.current = now;
		// The focused view's stored state follows the address: written once it differs (a write per change, not per
		// render), and never over a grid an action changed since, nor with a view the actions closed put back.
		if (!acted && closed === undefined && grid !== stored) setStored(grid);
	});
	const act = useMemo(() => areaActions(latest), []);
	// The area's key, once for its life (`SessionSide.area`).
	const area = useId();
	const side = useMemo<SessionSide>(
		() => ({
			area,
			open: (target: SidePartToken<unknown> | ThingId, value?: unknown, options?: SideOpenOptions) => {
				// The overloads' two forms: a thing's id (a text) with its options, or an entry's token, value, options.
				if (typeof target === "string") openIn(latest, { kind: "thing", thing: target }, value as SideOpenOptions);
				else openIn(latest, { kind: "part", part: target.part, value }, options);
			},
		}),
		[area],
	);
	const openParts = useMemo(
		() => new Set(Object.values(grid.views).flatMap((view) => (view.kind === "part" ? [view.part] : []))),
		[grid],
	);
	const openThings = useMemo(
		() => new Set(Object.values(grid.views).flatMap((view) => (view.kind === "thing" ? [view.thing] : []))),
		[grid],
	);
	return useMemo(
		() => ({ grid, focused, narrow, side, openParts, openThings, act }),
		[grid, focused, narrow, side, openParts, openThings, act],
	);
}

/** What the actions read, set by each render (`grid` also by each write, `pending` by each move). */
type Latest = {
	grid: AreaGrid;
	readonly focused: PaneId;
	/** The view the actions last moved the focus to, from the route and the history entry then (see `useAreaMoves`). */
	pending: { readonly pane: PaneId; readonly route: ViewRoute<CodingRoute>; readonly screen: string } | undefined;
	/**
	 * The focused view the actions closed, while the address still focuses it: its move away (a replace) lands a render
	 * after the close's write, and meanwhile the address's focus must not put the view back into the stored grid.
	 */
	closed: PaneId | undefined;
	readonly route: ViewRoute<CodingRoute>;
	/** The history entry's key (`useScreenId`). */
	readonly screen: string;
	/** The conversation the area is bound to (`null`: the main one). */
	readonly conversation: ConversationKey | null;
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
	return {
		focus: (pane, { by }) => {
			const { grid, focused } = latest.current;
			if (pane === focused) return;
			const view = pane === TRANSCRIPT ? undefined : grid.views[pane];
			if (by === "tab") show(latest.current, view);
			else moveTo(latest.current, view, "replace");
		},
		close: (panes) => {
			const { grid, focused, narrow } = latest.current;
			const closed = closeViews(grid, panes, focused);
			write(() => closed.grid);
			if (closed.focus === focused) return;
			latest.current.closed = focused;
			// On a phone closing the shown view shows Chat, as Back from any view does.
			const view = closed.focus === TRANSCRIPT || narrow ? undefined : closed.grid.views[closed.focus];
			moveTo(latest.current, view, "replace");
		},
		arrange: (edit) => write((grid) => arranged(grid, edit)),
		piece: (pane, piece, how) => {
			const { grid, focused, pending, narrow } = latest.current;
			const view = grid.views[pane];
			if (view === undefined) return;
			// A tab per piece: another piece is another tab, focused by the move (a push or a replace); this one stays.
			if (view.kind === "part" && view.tabs === "each") {
				moveTo(latest.current, { ...view, piece }, how === "push" && !narrow ? "push" : "replace");
				return;
			}
			if (pane !== focused && pane !== pending?.pane) {
				if (how === "push") show(latest.current, { ...view, piece });
				else write((now) => withPiece(now, pane, piece));
			} else moveTo(latest.current, { ...view, piece }, how === "push" && !narrow ? "push" : "replace");
		},
		seen: (pane) => write((grid) => seen(grid, pane)),
		add: (pick, group) =>
			openIn(latest, pick.kind === "part" ? { ...pick, value: undefined } : pick, undefined, group),
		conversation: (conversation) => {
			const { focused, route, conversation: bound } = latest.current;
			if (focused === TRANSCRIPT && bound === conversation) return;
			if (conversation === null) route.replace(MAIN);
			else route.go({ kind: "conversation", conversation });
		},
	};
}

/** What `useSessionSide().open` asks for: an entry with a value of its token's type, or a thing. */
type Asked =
	| { readonly kind: "part"; readonly part: string; readonly value: unknown }
	| { readonly kind: "thing"; readonly thing: ThingId };

/**
 * Opens `asked` in the area, placed from group `group` where one is named (the person's pick from its "+" menu), else
 * by the area's rule (`openView`), as the pending tab or kept: with the focus (the default) it becomes the
 * focused view (see `show`; a pending tab shown that the next one replaces, in place); without, it stays unseen until
 * shown. An entry the registry doesn't have opens nothing. A value left out keeps the view where it was, else its
 * start.
 */
function openIn(
	latest: { current: Latest },
	asked: Asked,
	options: SideOpenOptions | undefined,
	group?: PaneGroupId,
): void {
	const { grid, focused, entries } = latest.current;
	const entry = asked.kind === "part" ? entries.find((part) => part.part === asked.part) : undefined;
	if (asked.kind === "part" && entry === undefined) return;
	const start = asked.kind === "part" ? { kind: "part" as const, part: asked.part, tabs: entry!.tabs } : asked;
	const last = grid.views[paneOfView({ ...start, piece: [] })]?.piece ?? [];
	const piece = asked.kind === "part" && asked.value !== undefined ? entry!.pieceOf(asked.value) : last;
	const view: AreaView = { ...start, piece };
	const focus = options?.focus !== false;
	const tab = options?.pending === true ? "pending" : "kept";
	const focusedGroup = groupOf(grid.tree, focused)?.paneGroup;
	const next = openView(grid, view, { focus, focusedGroup, placement: entry?.placement, tab, group });
	// The pending tab shown, replaced by the next pending one: in place, so Back never walks through the previews.
	const inPlace = focusedGroup !== undefined && groupOf(next.tree, focused) === undefined;
	if (next !== grid) {
		latest.current.grid = next;
		latest.current.setStored(next);
	}
	if (!focus) return;
	if (inPlace) moveTo(latest.current, view, "replace");
	else show(latest.current, view);
}

/**
 * Makes `view` (`undefined`: the transcript) the focused view at its piece: a desktop's step; on a phone a step from
 * or to the transcript and a replace between two views. Nothing when it is focused already at that piece.
 */
function show(now: Latest, view: AreaView | undefined): void {
	const { focused, route, narrow } = now;
	const pane = view === undefined ? TRANSCRIPT : paneOfView(view);
	if (pane === focused && (view === undefined || samePiece(view.piece, route.inner))) return;
	const between = narrow && focused !== TRANSCRIPT && view !== undefined;
	moveTo(now, view, between ? "replace" : "push");
}

/**
 * Moves the route to `view` (`undefined`: the transcript) at its piece, a push or a replace; its pane is pending until
 * the route or the history entry changes (`Latest.pending`).
 */
function moveTo(now: Latest, view: AreaView | undefined, how: "push" | "replace"): void {
	const { route, screen, conversation } = now;
	now.pending = { pane: view === undefined ? TRANSCRIPT : paneOfView(view), route, screen };
	const value = view === undefined ? transcriptRoute(conversation) : routeOfView(view, conversation);
	if (how === "push") route.go(value, view?.piece);
	else route.replace(value, view?.piece);
}

/** The transcript focused. */
const TRANSCRIPT_FOCUS: AreaFocus = { kind: "transcript" };

/** What the app's route focuses: a view at the route's piece (a side entry's tabs as `entries` say), else the transcript. */
function focusOfRoute(route: ViewRoute<CodingRoute>, entries: readonly SidePart[]): AreaFocus {
	const { value, inner } = route;
	if (value.kind === "side")
		return {
			kind: "view",
			view: { kind: "part", part: value.part, tabs: tabsOf(entries, value.part), piece: inner },
		};
	if (value.kind === "thing") return { kind: "view", view: { kind: "thing", thing: value.thing, piece: inner } };
	return TRANSCRIPT_FOCUS;
}

/** Side entry `part`'s tabs (one for an entry the registry lacks: it shows nothing). */
function tabsOf(entries: readonly SidePart[], part: string): SideTabs {
	return entries.find((entry) => entry.part === part)?.tabs ?? "one";
}

/** Where `focus` opens the first time: its side entry's placement (none: the transcript, a thing, an unknown entry). */
function placementOf(entries: readonly SidePart[], focus: AreaFocus): SidePlacement | undefined {
	if (focus.kind === "transcript" || focus.view.kind !== "part") return undefined;
	const { part } = focus.view;
	return entries.find((entry) => entry.part === part)?.placement;
}

/** The app's route focusing the transcript of `conversation`'s area (`null`: the main one's). */
function transcriptRoute(conversation: ConversationKey | null): CodingRoute {
	return conversation === null ? MAIN : { kind: "conversation", conversation };
}

/** The app's route naming `view` in `conversation`'s area (`null`: the main one's). */
function routeOfView(view: AreaView, conversation: ConversationKey | null): CodingRoute {
	return view.kind === "part"
		? { kind: "side", part: view.part, conversation }
		: { kind: "thing", thing: view.thing, conversation };
}
