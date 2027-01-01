// A session's tabs as a model (`SessionTabs`, target §20 "The session frame"): the views open in its area (the
// transcript first, then the others in the area's order), the one shown, the side entries the "+" offers and the
// session's things not open, with the area's moves to show, close, keep and open them, and New… (`make`) where the
// reader may make a thing in the session. The area (`session-area.tsx`)
// gathers it and provides it to everything drawn inside it, the phone's strip (`SessionStripView`) and the transcript's
// dock among them, so a plugin draws the tabs where and how it wants (`useSessionTabs`).

import type { KindName, ThingId } from "@earendil-works/pi-roam/v1";
import { namedContext, useMessageText } from "@earendil-works/pi-roam/v1/web";
import {
	groupsOf,
	type Pane,
	type PaneId,
	type PaneNode,
	panesOf,
	type TabShows,
} from "@earendil-works/pi-roam/v1/web/layout";
import { type ComponentType, type RefObject, useContext, useMemo } from "react";
import { TRANSCRIPT } from "./area-grid.ts";
import type { AreaActions } from "./area-moves.ts";
import { codingPlugin } from "./plugin.ts";
import type { SidePart } from "./session-parts.ts";

/**
 * One view open in a session's area: its pane, what it is (`transcript`, a side entry's `part`, a `thing`), its tab's
 * title and icon, whether it is new to the person (`unseen`), may close (`closable`: all but the transcript), is its
 * group's pending tab (`pending`: replaced by the next pending open until kept) and is the one shown (`shown`), and what
 * it shows for its menu's items (`shows`, `TabMenuActions`; `undefined` while a thing isn't found or may not be seen).
 */
export type SessionTab = {
	readonly pane: PaneId;
	readonly kind: "transcript" | "part" | "thing";
	readonly title: string;
	readonly icon: ComponentType | undefined;
	readonly unseen: boolean;
	readonly closable: boolean;
	readonly pending: boolean;
	readonly shown: boolean;
	readonly shows?: TabShows | undefined;
};

/** A side entry the "+" offers: its part, its title in the reader's words, its icon. */
export type SessionTabEntry = { readonly part: string; readonly title: string; readonly icon: ComponentType };

/**
 * The session's things not already in `views`, excluding fixed parts. A replacement strip can list these
 * alongside the open tabs without repeating a thing.
 */
export type SessionTabThings =
	| { readonly kind: "loading" }
	| {
			readonly kind: "ready";
			readonly rows: readonly { readonly thing: ThingId; readonly kind: KindName; readonly name: string }[];
	  }
	| { readonly kind: "failed"; readonly error: string };

/** What opens a view in the area: a side entry by its part, or a thing living in the session. */
export type SessionTabPick =
	| { readonly kind: "part"; readonly part: string }
	| { readonly kind: "thing"; readonly thing: ThingId };

/**
 * A session's tabs (see the file's head): `views` in order, `shown` (the pane shown, the focused one), `show` (a
 * history step to it, as a tab's press; on a phone from the transcript to a view and back a step, from view to view a
 * replace), `close` (the views given, the transcript never; the address replaced where the focus moves), `keep` (a
 * pending view kept), `entries` and `things` to open with `open` (shown and focused, placed by the area's rule; one open
 * already is shown where it is), `make` (the add sheet making a thing in the session, what is made opening in the area
 * as `open` opens it; `undefined` where the reader may make nothing there), and `area`, the area's element, where a swipe across the session's views starts
 * (`useDrawerSwipe`'s `within`).
 */
export type SessionTabs = {
	readonly views: readonly SessionTab[];
	readonly shown: PaneId;
	readonly show: (pane: PaneId) => void;
	readonly close: (panes: readonly PaneId[]) => void;
	readonly keep: (pane: PaneId) => void;
	readonly entries: readonly SessionTabEntry[];
	readonly things: SessionTabThings;
	readonly open: (pick: SessionTabPick) => void;
	readonly make: (() => void) | undefined;
	readonly area: RefObject<HTMLElement | null>;
};

/**
 * A session's tabs around what its area draws; none outside one. Frozen: plugins built with this contract read it by this
 * name, so only optional fields join it.
 */
const SessionTabsContext = namedContext<SessionTabs | undefined>(codingPlugin.id("session-tabs"), undefined);

/** Provides a session's tabs to what its area draws. */
export const SessionTabsProvider = SessionTabsContext.Provider;

/** The tabs of the session whose area draws the caller (its strip, its transcript's dock); `undefined` outside one. */
export function useSessionTabs(): SessionTabs | undefined {
	return useContext(SessionTabsContext);
}

/**
 * The model of an area's `panes` (the transcript's and the views' the area draws) in `tree`, `focused` shown (the
 * transcript where the area draws no pane of it), its kinds by pane (`kinds`: a view's, `part` or `thing`), the "+"
 * menu's `entries` and the `things` to recall, moved by `act`, New… (`make`), its element `area`: one object per change
 * of them.
 */
export function useSessionTabsOf(
	panes: readonly Pane[],
	tree: PaneNode,
	focused: PaneId,
	kinds: ReadonlyMap<PaneId, "part" | "thing">,
	entries: readonly SidePart[],
	things: SessionTabThings,
	act: AreaActions,
	make: (() => void) | undefined,
	area: RefObject<HTMLElement | null>,
): SessionTabs {
	const text = useMessageText();
	const views = useMemo(() => {
		const byId = new Map(panes.map((pane) => [pane.pane, pane]));
		const shown = byId.has(focused) ? focused : TRANSCRIPT;
		const pending = new Set(groupsOf(tree).flatMap((group) => group.pending ?? []));
		const order = [TRANSCRIPT, ...panesOf(tree).filter((pane) => pane !== TRANSCRIPT)];
		return order.flatMap((id): SessionTab[] => {
			const pane = byId.get(id);
			if (pane === undefined) return [];
			return [
				{
					pane: id,
					kind: id === TRANSCRIPT ? "transcript" : (kinds.get(id) ?? "part"),
					title: pane.title,
					icon: pane.icon,
					unseen: pane.unseen === true,
					closable: pane.closable,
					pending: pending.has(id),
					shown: id === shown,
					shows: pane.shows,
				},
			];
		});
	}, [panes, tree, focused, kinds]);
	const offered = useMemo(
		() => entries.map(({ part, title, icon }) => ({ part, title: text(title), icon })),
		[entries, text],
	);
	return useMemo(() => {
		const pending = new Set(views.flatMap((view) => (view.pending ? [view.pane] : [])));
		return {
			views,
			shown: views.find((view) => view.shown)?.pane ?? TRANSCRIPT,
			show: (pane) => act.focus(pane, { by: "tab" }),
			close: (panes) => act.close(panes),
			keep: (pane) => {
				if (pending.has(pane)) act.arrange({ kind: "keep", pane });
			},
			entries: offered,
			things,
			open: (pick) => act.add(pick),
			make,
			area,
		};
	}, [views, offered, things, act, make, area]);
}
