// The page's address (target §21, "The address"): the base owns the front, `/`, `/me`,
// `/w/<id>/<id>/…[/t/<thing> | /p/<person> | /g/<group>][/settings]` (the full path of workspace ids from Pi down to
// the target's workspace; a Settings face only for a workspace or a thing), `?app=` and `?view=` (which app or view
// draws the main area); everything after a `-` segment is the piece of what draws it (at home too: `/-/<piece>`). A
// view or an app never writes the address: its host hands it a `ViewRoute` over its piece and receives each change
// (`OnPiece`), and it declares its piece's shape (`RouteShape`). Here: the address as a `Route`, the one formatter
// (`targetPath`, `homePath`), the history steps hosts make (`navigate`, `redirect`, through the page's history owner,
// `page-history.ts`; `followLink`, a link's plain pick as a `navigate`, any other click the browser's), the page's
// start of its history (`startPageHistory`: one owner per page) and the screen's id (`useScreenId`: the history entry's
// key). Browser only, but `routeOf` and the formatters are pure.

import { useMemo, useSyncExternalStore } from "react";
import type { GroupId, PersonId, ThingId, ViewId, WorkspaceId } from "./ids.ts";
import { checkValue, type Schema, type Static, VIEW_ID_PATTERN } from "./index.ts";
import { type HistoryWindow, historyOf } from "./page-history.ts";
import { sheetsOf } from "./sheet.ts";

/**
 * What is displayed (decision 70): a workspace, or a thing, a person or a group as seen from a workspace (a thing's
 * ticks are per place, so a thing is always named with one). Ids only: the address carries the workspace's path beside
 * it.
 */
export type Target =
	| { readonly kind: "workspace"; readonly workspace: WorkspaceId }
	| { readonly kind: "thing"; readonly workspace: WorkspaceId; readonly thing: ThingId }
	| { readonly kind: "person"; readonly workspace: WorkspaceId; readonly person: PersonId }
	| { readonly kind: "group"; readonly workspace: WorkspaceId; readonly group: GroupId };

/**
 * How a target shows: its Settings face (`/settings`: the base's, no app draws it), or what the address names to draw
 * the main area: an app (`?app=`), a view (`?view=`: no app), or nothing yet (the page host resolves it, in place).
 */
export type Face =
	| { readonly kind: "settings" }
	| { readonly kind: "app"; readonly app: ViewId }
	| { readonly kind: "view"; readonly view: ViewId }
	| { readonly kind: "none" };

/**
 * Where the page is: home (`/`, the app `?app=` names, `undefined` while it names none, and the app's piece), the
 * person's own page (`/me`), a target at its path (every workspace id from Pi down to `target.workspace`, the last) in
 * a face with its piece, or an address that is none of these (both `?app=` and `?view=` anywhere among them, and a
 * Settings face of a person or a group, which have none). `stray`: the Settings face carries a choice anyway (`?app=`
 * or `?view=`), which the page host replaces away.
 */
export type Route =
	| { readonly kind: "home"; readonly app: ViewId | undefined; readonly piece: readonly string[] }
	| { readonly kind: "me" }
	| {
			readonly kind: "target";
			readonly path: readonly WorkspaceId[];
			readonly target: Target;
			readonly face: Face;
			readonly piece: readonly string[];
			readonly stray: boolean;
	  }
	| { readonly kind: "unknown" };

/**
 * What a view or an app gets from its host: its own segments parsed (`value`), what follows them (`inner`: the piece of
 * a view it hosts), and the two ways to change them: a history entry, or in place. `inner` left out is `[]`.
 */
export type ViewRoute<R> = {
	readonly value: R;
	readonly inner: readonly string[];
	go(value: R, inner?: readonly string[]): void;
	replace(value: R, inner?: readonly string[]): void;
};

/**
 * The shape of a view's or an app's piece: `parse` reads its own segments from the front (`[]` is the start;
 * `undefined`: malformed, a trust boundary: anything may be typed into an address) and leaves the rest as `inner`;
 * `format` writes them.
 */
export type RouteShape<R> = {
	parse(segments: readonly string[]): { readonly value: R; readonly inner: readonly string[] } | undefined;
	format(value: R): readonly string[];
};

/** How a hosted part records a change of its piece: a history entry (`push`), or in place (`replace`). */
export type OnPiece = (piece: readonly string[], how: "push" | "replace") => void;

/** A view's or an app's id's characters (in `?view=`, `?app=`, a tab's `~v.<view>`): `/v1`'s `VIEW_ID_PATTERN`. */
export const VIEW_ID = new RegExp(VIEW_ID_PATTERN);

/**
 * `id` (a view's or an app's id, any name or id of Chord's name characters) as it goes inside a path segment: its `/`
 * written `:`, which no npm package name, Chord name or id holds, so the segment stays one and reads back with
 * `idOfPath`.
 */
export function pathName(id: string): string {
	return id.replaceAll("/", ":");
}

/**
 * The id `pathName` wrote into `segment`, checked against its brand's schema (`idOfPath(segment, ViewId)`: an address
 * is a trust boundary), or `undefined` when the text isn't one.
 */
export function idOfPath<S extends Schema<string>>(segment: string, schema: S): Static<S> | undefined {
	const id = segment.replaceAll(":", "/");
	// The address's ids are made here, each checked against its brand's schema.
	return checkValue(schema, id) === undefined ? (id as Static<S>) : undefined;
}

/** The segment after which the piece of what draws the main area starts. */
export const PIECE = "-";

/** The segments the base reads after a path's ids; no id is one of them. */
export const RESERVED_SEGMENTS: ReadonlySet<string> = new Set(["t", "p", "g", "settings", PIECE]);

/** The page's route, following the browser's history. */
export function useRoute(): Route {
	const at = useSyncExternalStore(subscribe, () => location.pathname + location.search);
	return useMemo(() => routeOf(at), [at]);
}

/** `at` (a path and its query) as a route. */
export function routeOf(at: string): Route {
	const url = new URL(at, "http://page");
	const segments = segmentsOf(url.pathname);
	if (segments === undefined) return UNKNOWN;
	// The address's view and app ids are made here, as its ids are below.
	const app = (url.searchParams.get("app") ?? undefined) as ViewId | undefined;
	const view = (url.searchParams.get("view") ?? undefined) as ViewId | undefined;
	if (app !== undefined && view !== undefined) return UNKNOWN;
	const [first, ...after] = segments;
	if (first === "me") return segments.length === 1 ? ME : UNKNOWN;
	if (first === undefined) return { kind: "home", app, piece: [] };
	if (first === PIECE) return { kind: "home", app, piece: after };
	if (first !== "w") return UNKNOWN;
	const ids = after.findIndex((segment) => RESERVED_SEGMENTS.has(segment));
	// The address's ids are made here: a path's segments are workspaces' ids.
	const path = (ids === -1 ? after : after.slice(0, ids)) as WorkspaceId[];
	const workspace = path.at(-1);
	if (workspace === undefined) return UNKNOWN;
	let rest = after.slice(path.length);
	let target: Target = { kind: "workspace", workspace };
	const [inner, id] = rest;
	if (inner === "t" || inner === "p" || inner === "g") {
		if (id === undefined || RESERVED_SEGMENTS.has(id)) return UNKNOWN;
		target = innerTarget(workspace, inner, id);
		rest = rest.slice(2);
	}
	const settings = rest[0] === "settings";
	if (settings && (target.kind === "person" || target.kind === "group")) return UNKNOWN;
	if (settings) rest = rest.slice(1);
	if (rest.length > 0 && rest[0] !== PIECE) return UNKNOWN;
	const named = app !== undefined || view !== undefined;
	const face: Face = settings
		? SETTINGS
		: app !== undefined
			? { kind: "app", app }
			: view !== undefined
				? { kind: "view", view }
				: NONE;
	return { kind: "target", path, target, face, piece: rest.slice(1), stray: settings && named };
}

/**
 * The address of `target` at `path` (every workspace id from Pi down to `target.workspace`) in `face` (its Settings
 * face, an app, a view, or nothing named) with `piece` after it.
 */
export function targetPath(
	path: readonly WorkspaceId[],
	target: Target,
	face: Face = NONE,
	piece: readonly string[] = [],
): string {
	const segments = ["w", ...path, ...targetSegments(target)];
	if (face.kind === "settings") segments.push("settings");
	if (piece.length > 0) segments.push(PIECE, ...piece);
	return withChoice(pathOf(segments), face);
}

/** The address of home drawn by app `app` (none: the page host resolves it) with that app's `piece`. */
export function homePath(piece: readonly string[], app?: ViewId): string {
	const path = piece.length === 0 ? "/" : pathOf([PIECE, ...piece]);
	return withChoice(path, app === undefined ? NONE : { kind: "app", app });
}

/**
 * Goes to `path` without reloading the page: a new history entry, with a key of its own (`useScreenId`). With sheets
 * open, the new page takes the entry of their stack, which closes (`sheet.ts`).
 */
export function navigate(path: string): void {
	historyOf(window).push(path, () => ({ [ENTRY]: crypto.randomUUID() }));
}

/** A link's click, as React or the DOM gives it: which button, which modifier keys, and its default to prevent. */
export type LinkClick = {
	readonly button: number;
	readonly ctrlKey: boolean;
	readonly metaKey: boolean;
	readonly shiftKey: boolean;
	readonly altKey: boolean;
	preventDefault(): void;
};

/**
 * Follows a click on a link to `path` (its `href`) on the page: a plain pick (the primary button, no modifier key) is a
 * `navigate`, the browser's own following prevented; any other click (Ctrl or Cmd for a new tab, Shift for a window,
 * Alt for a download, the middle button) stays the browser's, the page left as it is.
 */
export function followLink(event: LinkClick, path: string): void {
	if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
	event.preventDefault();
	navigate(path);
}

/**
 * Goes to `path` in place of where the page is: going back skips the path it left. For an address resolved or
 * corrected in place (the app or view the page resolved written in, a malformed piece replaced by the start), so no
 * Back step lands on it again. The entry keeps its key and the rest of its state (an open sheet's marker): it is the
 * same screen (`useScreenId`), its lists kept, and a sheet open on it stays its sheet.
 */
export function redirect(path: string): void {
	historyOf(window).replace(path, keyed);
}

/**
 * Starts the page's history, once, from the page's entry before it renders (base-internal: no plugin calls it). Through
 * `/v1/web`, so the page has one history owner and one sheets' coordinator, the plugins' (in a release the entry is
 * built from source beside the compiled API: a path import would be a second copy). The coordinator starts first, so a
 * page loaded on a stack of sheets' entry asks its way back to the entry under it; then the entry the document loaded
 * on, or the one the way back reaches, gets a key of its own (`useScreenId`) where it has none, in place, keeping what
 * its state holds: a reload or Back to it keeps the key, and two documents (two browser tabs, a link opened cold) are
 * two screens. The keying waits behind the way back and reads that entry when it is made, so an entry with its key
 * gets no write.
 */
export function startPageHistory(): void {
	startHistoryOf(window);
}

/** `startPageHistory`'s work on `window` (its tests give it a recorded one). */
export function startHistoryOf(window: HistoryWindow): void {
	sheetsOf(window);
	historyOf(window).replace(undefined, (state) => (keyOf(state) === "" ? keyed(state) : undefined));
}

/**
 * The id of the screen a component is on, for a list's `view` (target §14: each screen keeps its own list ends): the
 * history entry's key. Back to an entry gives its lists the id they had there, so `useHeld` holds them again within
 * its linger with no fetch, and two entries of one address are two screens with their own ends. Components of one
 * screen asking for the same list with the same filters share it (one object, one window: a page more shows in both).
 * The open sheets' entry keeps its screen's key (`useSheet`), so a sheet opening changes no list. Every entry has a
 * key: `navigate` gives a new one, `redirect` keeps the entry's, and the page's entry gives the one the document loaded
 * on its own (`startPageHistory`), so two documents of one person are two screens.
 */
export function useScreenId(): string {
	return useSyncExternalStore(subscribe, currentEntry);
}

const UNKNOWN = { kind: "unknown" } as const;

const ME = { kind: "me" } as const;

const SETTINGS = { kind: "settings" } as const;

const NONE = { kind: "none" } as const;

/** A path's segments, decoded (`undefined`: a malformed escape, a trust boundary: anything may be typed). */
function segmentsOf(pathname: string): string[] | undefined {
	try {
		return pathname
			.split("/")
			.filter((segment) => segment !== "")
			.map(decodeURIComponent);
	} catch {
		return undefined;
	}
}

/** The target `<path>/<inner>/<id>` names, `workspace` the path's last. */
function innerTarget(workspace: WorkspaceId, inner: "t" | "p" | "g", id: string): Target {
	switch (inner) {
		// The address's ids are made here, each by the segment naming it.
		case "t":
			return { kind: "thing", workspace, thing: id as ThingId };
		case "p":
			return { kind: "person", workspace, person: id as PersonId };
		case "g":
			return { kind: "group", workspace, group: id as GroupId };
	}
}

/** The segments after a path that name `target` inside its workspace. */
function targetSegments(target: Target): string[] {
	switch (target.kind) {
		case "workspace":
			return [];
		case "thing":
			return ["t", target.thing];
		case "person":
			return ["p", target.person];
		case "group":
			return ["g", target.group];
	}
}

/** `path` with the query `face` names: `?app=`, `?view=`, or none (nothing named, or the Settings face). */
function withChoice(path: string, face: Face): string {
	switch (face.kind) {
		// A view's or an app's id holds only characters a query value carries as they are (`VIEW_ID_PATTERN`).
		case "app":
			return `${path}?app=${face.app}`;
		case "view":
			return `${path}?view=${face.view}`;
		case "settings":
		case "none":
			return path;
	}
}

/** `segments` as a path, each encoded but for `@` and `:`, which a segment carries as they are (`pathName`). */
function pathOf(segments: readonly string[]): string {
	return `/${segments.map((segment) => encodeURIComponent(segment).replaceAll("%40", "@").replaceAll("%3A", ":")).join("/")}`;
}

/** The field of `history.state` holding the entry's key. */
const ENTRY = "p4entry";

/** The current entry's key, `""` when it has none (before `startPageHistory`, or a state other page code wrote). */
function currentEntry(): string {
	return keyOf(history.state);
}

/** The key in an entry's state `state`, `""` for none (the history's state is any page code's: a trust boundary). */
function keyOf(state: unknown): string {
	const key = typeof state === "object" && state !== null ? (state as Record<string, unknown>)[ENTRY] : undefined;
	return typeof key === "string" ? key : "";
}

/** Entry state `state` with its key kept, or a new one where it has none: what a replace writes. */
function keyed(state: unknown): object {
	const kept = typeof state === "object" && state !== null ? state : {};
	return { ...kept, [ENTRY]: keyOf(state) || crypto.randomUUID() };
}

/** Subscribes `changed` to the route's changes: the page's current entry (a move, Back, Forward). */
function subscribe(changed: () => void): () => void {
	navigation.addEventListener("currententrychange", changed);
	return () => navigation.removeEventListener("currententrychange", changed);
}
