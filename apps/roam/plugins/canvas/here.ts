// Who has each board open, on the server: `BoardViewer` served, and one host-wide hub behind it (`BoardsHere`). Each
// open view of a board holds a `BoardViewer` with a tab id of its own; Chord's presence (`host.references`) lists the
// holds, so a closed tab or a dropped link takes a view out in that batch, and a view says `leave` as it unmounts,
// which takes it out before its hold's linger ends. A view is listed from its first `look` (what of the board it shows,
// its cursor) on. Nothing is stored: what views said of themselves lives in memory, kept only for views still held.
//
// A view's row carries its last cursor so that someone opening the board draws everyone's at once; the live cursor is
// the kind's `point`, an event. A person's last cursor on a board is kept after their view goes, in memory only, so a
// reload or a reconnect puts it back where it was; a server restart or a reload of the plugin forgets it (one small
// entry per person and board they looked at, for the hub's life). A reload starts the hub with no views: each view is
// listed again at its next look, which a page sends whenever its connection comes back.
//
// A row is keyed by the hold that made it: its tab id and its caller (`owner`), from the `BoardViewer`'s own params and
// principal, never from what a view says. Two people's views with one tab id are two rows.

import {
	type Admission,
	type Admit,
	allow,
	arr,
	type CallerKey,
	constant,
	deny,
	type EpochMs,
	epochNow,
	type FacetHost,
	map,
	method,
	nul,
	obj,
	type PiRoamPrincipal,
	type Presence,
	str,
	union,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { callerKey, callerOfPrincipal, Gives } from "@earendil-works/pi-roam/v1/server";
import { BoardId, BoardKind, BoardViewer, Point, Rect, TabId, Viewer } from "./contract.ts";
import { canvasPlugin } from "./plugin.ts";

/** Who a view's look or leave comes from: the board, the workspace and the tab of its hold, and its caller. */
const ViewerCaller = { board: BoardId, workspace: WorkspaceId, tab: TabId, owner: str<CallerKey>() };

/** Every board's open views, by board, then by the workspace they see it in (see the file's head). */
export const BoardsHere = canvasPlugin.local("here", {
	version: 1,
	params: {},
	members: {
		/** Each board's open views, by board id, then workspace id, in the order their holds came. */
		byBoard: map(map(arr(Viewer))),
		/** What a view shows and its cursor; its first look lists it. */
		look: method(obj({ ...ViewerCaller, viewport: Rect, cursor: union([Point, nul()]) })),
		/** A view closed: it is listed no more, its cursor kept for its person's next view of the board. */
		leave: method(obj(ViewerCaller)),
	},
});

/** How long a look waits at most before the hub publishes it, with the looks that came meanwhile: 100 ms. */
const PUBLISH_MS = 100;

/** Who made a view's row: its tab and its caller. */
type Owner = { readonly tab: TabId; readonly owner: CallerKey };

/** What a view said of itself last: the board it shows, where, what of it, its cursor, and since when it is listed. */
type Look = {
	readonly board: BoardId;
	readonly workspace: WorkspaceId;
	readonly viewport: Viewer["viewport"];
	readonly cursor: Viewer["cursor"];
	readonly since: EpochMs;
};

/** The rows as last told, by board, then workspace, each kept while unchanged (`byBoard`'s answer). */
type ByBoard = Record<string, Record<string, Viewer[]>>;

/** Serves `BoardsHere` and `BoardViewer` on `host`. */
export function serveHere(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(BoardsHere, (_params, self) => {
		// Each view's look, by tab, then caller: kept only for views still held (`self.on` below drops the rest).
		const looks = new Map<TabId, Map<CallerKey, Look>>();
		// Each person's (or agent's) last cursor on a board, by board, then caller: kept after their view goes.
		const lastCursors = new Map<BoardId, Map<CallerKey, Point>>();
		// A change of what views said: `byBoard` reads the maps again.
		const changed = self.writable(0);
		const references = host.references(BoardViewer);
		let last: ByBoard = {};
		// Set as the hub's attempt ends: its writables are sealed then, so a publish due later does nothing.
		let ended = false;
		let due: ReturnType<typeof setTimeout> | undefined;
		/** Publishes what views said now (a view gone: at once). */
		const touch = () => {
			if (due !== undefined) clearTimeout(due);
			due = undefined;
			if (!ended) changed.set(changed.value + 1);
		};
		/**
		 * Publishes a look within `PUBLISH_MS`, looks meanwhile joined: every publish rebuilds the rows of every board and
		 * reaches every holder, so however often views look, the hub publishes at most `1000 / PUBLISH_MS` times a second.
		 */
		const soon = () => {
			due ??= setTimeout(touch, PUBLISH_MS);
		};
		self.open(
			async () => null,
			() => {
				ended = true;
				if (due !== undefined) clearTimeout(due);
			},
		);
		const lookOf = ({ tab, owner }: Owner) => looks.get(tab)?.get(owner);
		/** Forgets view `who`'s look, keeping its cursor for its caller's next view of the board. */
		const forget = (who: Owner) => {
			const look = lookOf(who);
			if (look === undefined) return false;
			if (look.cursor !== null) remember(lastCursors, look.board, who.owner, look.cursor);
			const byOwner = looks.get(who.tab)!;
			byOwner.delete(who.owner);
			if (byOwner.size === 0) looks.delete(who.tab);
			return true;
		};
		// A hold that went (a closed tab, a dropped link, Read withdrawn) is forgotten at once: the listing alone would
		// only leave it out when next read, and keep its look in memory.
		self.on(references, ({ value: held }) => {
			// The holds by tab, then caller: one pass over them, then a lookup per look.
			const byTab = new Map<TabId, Map<CallerKey, Presence<typeof BoardViewer, PiRoamPrincipal>[]>>();
			for (const one of held) {
				if (one.principal === undefined) continue;
				const byOwner =
					byTab.get(one.params.tab) ?? new Map<CallerKey, Presence<typeof BoardViewer, PiRoamPrincipal>[]>();
				const owner = callerKey(one.principal);
				byOwner.set(owner, [...(byOwner.get(owner) ?? []), one]);
				byTab.set(one.params.tab, byOwner);
			}
			let dropped = false;
			for (const [tab, byOwner] of [...looks]) {
				for (const [owner, look] of [...byOwner]) {
					const holds = byTab.get(tab)?.get(owner) ?? [];
					if (holds.some((one) => heldBy(one, { tab, owner }, look))) continue;
					dropped = forget({ tab, owner }) || dropped;
				}
			}
			if (dropped) touch();
		});
		return {
			byBoard: self.derive([references, changed], ([held]) => {
				last = byBoard(held, lookOf, last);
				return last;
			}),
			look: async ({ board, workspace, tab, owner, viewport, cursor }) => {
				const before = lookOf({ tab, owner });
				// A view that hasn't pointed yet starts where its person's last view of the board left the cursor.
				const shown = cursor ?? before?.cursor ?? lastCursors.get(board)?.get(owner) ?? null;
				const since = before !== undefined && before.board === board ? before.since : epochNow();
				const byOwner = looks.get(tab) ?? new Map<CallerKey, Look>();
				byOwner.set(owner, { board, workspace, viewport, cursor: shown, since });
				looks.set(tab, byOwner);
				// A view's first look lists it at once; later ones are joined.
				if (before === undefined) touch();
				else soon();
				return null;
			},
			leave: async ({ tab, owner }) => {
				if (forget({ tab, owner })) touch();
				return null;
			},
		};
	});
	host.serve(
		BoardViewer,
		({ workspace, board, tab }, principal, _admitted, self) => {
			const hub = self.get(BoardsHere, {});
			// The hold's own params and caller: a view speaks only for itself.
			const caller = { board, workspace, tab, owner: callerKey(principal) };
			return {
				look: (seen, ctx) => hub.look({ ...caller, ...seen }, ctx),
				leave: (ctx) => hub.leave(caller, ctx),
			};
		},
		{ admit: looker },
	);
}

/** Keeps `cursor` as `owner`'s last on `board`. */
function remember(
	lastCursors: Map<BoardId, Map<CallerKey, Point>>,
	board: BoardId,
	owner: CallerKey,
	cursor: Point,
): void {
	const byOwner = lastCursors.get(board) ?? new Map<CallerKey, Point>();
	byOwner.set(owner, cursor);
	lastCursors.set(board, byOwner);
}

/** Whether `held` is the hold of view `who` showing `look`'s board where `look` says. */
function heldBy(held: Presence<typeof BoardViewer, PiRoamPrincipal>, who: Owner, look: Look): boolean {
	return (
		held.params.tab === who.tab &&
		held.params.board === look.board &&
		held.params.workspace === look.workspace &&
		held.principal !== undefined &&
		callerKey(held.principal) === who.owner
	);
}

/** No view: a board's, or a workspace's, rows while none is listed. */
export const NO_VIEWERS: Viewer[] = [];

/**
 * The listed views by board, then workspace (`held`: one per hold; a person's or an agent's whose view looked and
 * didn't leave), each workspace's rows from `previous` while they are the same, each board's object too.
 */
function byBoard(
	held: readonly Presence<typeof BoardViewer, PiRoamPrincipal>[],
	lookOf: (who: Owner) => Look | undefined,
	previous: ByBoard,
): ByBoard {
	// Maps, not objects, while grouping: a board or workspace id is no key of an object's prototype.
	const grouped = new Map<BoardId, Map<WorkspaceId, Viewer[]>>();
	for (const one of held) {
		const { params, principal } = one;
		if (principal === undefined || principal.kind === "server") continue;
		const who = { tab: params.tab, owner: callerKey(principal) };
		const look = lookOf(who);
		if (look === undefined || !heldBy(one, who, look)) continue;
		const row: Viewer = {
			tab: params.tab,
			by: callerOfPrincipal(principal),
			name: principal.kind === "person" ? principal.name : "",
			viewport: look.viewport,
			cursor: look.cursor,
			since: look.since,
		};
		const workspaces = grouped.get(params.board) ?? new Map<WorkspaceId, Viewer[]>();
		const rows = workspaces.get(params.workspace) ?? [];
		rows.push(row);
		workspaces.set(params.workspace, rows);
		grouped.set(params.board, workspaces);
	}
	const next: ByBoard = {};
	for (const [board, workspaces] of grouped) {
		const before = Object.hasOwn(previous, board) ? previous[board]! : {};
		const kept: Record<string, Viewer[]> = {};
		let same = Object.keys(before).length === workspaces.size;
		for (const [workspace, rows] of workspaces) {
			const old = Object.hasOwn(before, workspace) ? before[workspace] : undefined;
			kept[workspace] = old !== undefined && sameRows(old, rows) ? old : rows;
			same &&= kept[workspace] === old;
		}
		next[board] = same ? before : kept;
	}
	return next;
}

/** Whether two lists of rows say the same, in the same order. */
function sameRows(a: readonly Viewer[], b: readonly Viewer[]): boolean {
	return a.length === b.length && a.every((row, i) => sameRow(row, b[i]!));
}

/** Whether two rows say the same, the caller included. */
function sameRow(a: Viewer, b: Viewer): boolean {
	return (
		a.tab === b.tab &&
		a.name === b.name &&
		a.since === b.since &&
		sameCaller(a.by, b.by) &&
		sameRect(a.viewport, b.viewport) &&
		samePoint(a.cursor, b.cursor)
	);
}

/** Whether two callers are the same one. */
function sameCaller(a: Viewer["by"], b: Viewer["by"]): boolean {
	switch (a.kind) {
		case "person":
			return b.kind === "person" && b.person === a.person;
		case "agent":
			return b.kind === "agent" && b.session === a.session;
		case "server":
			return b.kind === "server";
	}
}

/** Whether two rectangles are the same. */
function sameRect(a: Viewer["viewport"], b: Viewer["viewport"]): boolean {
	return a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h;
}

/** Whether two cursors are the same (both none included). */
function samePoint(a: Viewer["cursor"], b: Viewer["cursor"]): boolean {
	return a === null || b === null ? a === b : a.x === b.x && a.y === b.y;
}

const OPEN: Admission<Record<string, never>> = allow({});

const NO_LOOK: Admission<never> = deny("canvas: no access to this board");

/**
 * `BoardViewer`'s admission: a person or a session's agents who may look at the board where they see it (live: a thing
 * of the board kind they are let in on with Read; Draw gives it, and an answer's ticks hold the ticks they give);
 * nobody else.
 */
const looker: Admit<typeof BoardViewer, PiRoamPrincipal> = ({ workspace, board }, principal, self) => {
	if (principal.kind === "server") return constant(NO_LOOK);
	const { answers } = self.get(Gives, { workspace, callerKey: callerKey(principal) });
	// Own keys only: a board id is no key of the object's prototype.
	return self.derive([answers], ([given]) => {
		const answer = Object.hasOwn(given, board) ? given[board] : undefined;
		return answer?.kind === BoardKind.name && answer.ticks.includes("read") ? OPEN : NO_LOOK;
	});
};
