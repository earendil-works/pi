// The page's address (target §21, "The address"): the base owns the front, `/`, `/me`, `/w/<id>/<id>/…[/t/<thing> |
// /p/<person> | /g/<group>][/settings]` (the full path of workspace ids from Pi down to the target's workspace; a
// Settings face only for a workspace or a thing), `?app=` and `?view=` (which app or view draws the main area);
// everything after a `-` segment is the piece of what draws it (at home too: `/-/<piece>`). An arrival address,
// `/at/w/<ws>[/t/<thing> | /p/<person> | /g/<group>][/settings][/-/<piece>][?from=<app> | ?app=<app> | ?view=<view>]`,
// names a target by its ids alone: the page resolves it on arrival, by the target's `Locate`, and replaces it in place
// with the full address (`page-view.ts`); `?from=` is the app the link was made in, which the arrival's rule reads
// (`app-order.ts`, `arrivalOf`). A view or an app never
// writes the address: its host hands it a `ViewRoute` over its piece and receives each change (`OnPiece`), and it
// declares its piece's shape (`RouteShape`). Here: the address as a `Route`, the formatters (`targetPath`, `atPath`,
// `homePath`), the history steps hosts make (`navigate`, `redirect`, through the page's history owner,
// `page-history.ts`; a link's plain click is a `navigate` too, `links.ts`), the page's start of its history
// (`startPageHistory`: one owner per page) and the screen's id (`useScreenId`: the history entry's key). Browser only,
// but `routeOf` and the formatters are pure.

import { useMemo, useSyncExternalStore } from "react";
import { VIEW_ID_PATTERN } from "../index.ts";
import type { GroupId, PersonId, ThingId, ViewId, WorkspaceId } from "../shared/ids.ts";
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
 * How a target shows: its Settings face (`/settings`: the base's, where no app draws it), or what the address names to
 * draw the main area: an app (`?app=`: the one the path's Opens with gives, a move from an app, or the switcher's view
 * of this place in another app), a view (`?view=`: no app), or nothing yet (the page host resolves it, in place).
 */
export type Face =
	| { readonly kind: "settings" }
	| { readonly kind: "app"; readonly app: ViewId }
	| { readonly kind: "view"; readonly view: ViewId }
	| { readonly kind: "none" };

/** How the address names an app: `?app=` (see `Face`). */
export type AppChoice = Extract<Face, { readonly kind: "app" }>;

/**
 * Where the page is: home (`/`, the app `?app=` names, `undefined` while it names none, and the app's piece), the
 * person's own page (`/me`), a target at its path (every workspace id from Pi down to `target.workspace`, the last) in
 * a face with its piece, a target by its ids alone (`at`: an arrival address, resolved on arrival, in a face, with
 * `from`, the app the link was made in, and its piece), or an address that is none of these (two choices among `?app=`,
 * `?view=` and `?from=`, a Settings face of a person or a group, which have none, and an arrival address no link
 * writes). `stray`: the Settings face carries a choice anyway (`?app=` or `?view=`), which the page host replaces away.
 */
export type Route =
	| { readonly kind: "home"; readonly app: AppChoice | undefined; readonly piece: readonly string[] }
	| { readonly kind: "me" }
	| {
			readonly kind: "target";
			readonly path: readonly WorkspaceId[];
			readonly target: Target;
			readonly face: Face;
			readonly piece: readonly string[];
			readonly stray: boolean;
	  }
	| {
			readonly kind: "at";
			readonly target: Target;
			readonly face: Face;
			/** The app the link was made in (`?from=`): only with no face or the Settings face, and no piece. */
			readonly from: ViewId | undefined;
			readonly piece: readonly string[];
	  }
	| { readonly kind: "unknown" };

/** A route of kind `kind`. */
export type RouteOf<K extends Route["kind"]> = Extract<Route, { readonly kind: K }>;

/**
 * What a view or an app gets from its host: its own segments parsed (`value`), what follows them (`inner`: the piece of
 * a view it hosts), and the two ways to change them: a history entry, or in place. `inner` left out is `[]`. A control
 * calling `go` inside a pane is a button or a link, so a press on it focuses no pane first (target §21, "The pane
 * grid").
 */
export type ViewRoute<R> = {
	readonly value: R;
	readonly inner: readonly string[];
	// Function properties, not methods: checked contravariantly, so a component sending `undefined` takes no route of a
	// shape that can't format it.
	readonly go: (value: R, inner?: readonly string[]) => void;
	readonly replace: (value: R, inner?: readonly string[]) => void;
};

/**
 * The shape of a view's or an app's piece: `parse` reads its own segments from the front (`[]` is the start;
 * `undefined`: malformed, a trust boundary: anything may be typed into an address) and leaves the rest as `inner`;
 * `format` writes them, none `""`, `.` or `..` (no address carries those back: the formatters throw for one).
 */
export type RouteShape<R> = {
	parse(segments: readonly string[]): { readonly value: R; readonly inner: readonly string[] } | undefined;
	// A function property (not a method): checked contravariantly, so a shape that formats `string` is no shape of
	// `string | undefined` (an app or a view whose component may send `undefined` needs a shape that formats it).
	readonly format: (value: R) => readonly string[];
};

/**
 * Any piece's shape, its value's type erased: what the base's registries keep of a view's or an app's `route` (a
 * value its `parse` answers goes back only to the same shape's `format`). Not exported from `/v1/web`.
 */
export type AnyRouteShape = {
	parse(segments: readonly string[]): { readonly value: unknown; readonly inner: readonly string[] } | undefined;
	readonly format: (value: never) => readonly string[];
};

/**
 * The route over a piece whose shape the base keeps erased (`AnyRouteShape`): its value of no type the host knows, and
 * no value it can send, since the shape may format none but its own. The host hands it to the registration's own
 * component, the one place that knows its type (a cast there, at the pairing). Not exported from `/v1/web`.
 */
export type ErasedRoute = {
	readonly value: unknown;
	readonly inner: readonly string[];
	readonly go: (value: never, inner?: readonly string[]) => void;
	readonly replace: (value: never, inner?: readonly string[]) => void;
};

/** How a hosted part records a change of its piece: a history entry (`push`), or in place (`replace`). */
export type OnPiece = (piece: readonly string[], how: "push" | "replace") => void;

/** A view's or an app's id's characters (in `?view=`, `?app=`, a tab's `~v.<view>`): `/v1`'s `VIEW_ID_PATTERN`. */
export const VIEW_ID = new RegExp(VIEW_ID_PATTERN);

/** The segment after which the piece of what draws the main area starts. */
export const PIECE = "-";

/** The segments the base reads after a path's ids; no id is one of them. */
export const RESERVED_SEGMENTS: ReadonlySet<string> = new Set(["t", "p", "g", "settings", PIECE]);

/** The page's route, following the browser's history. */
export function useRoute(): Route {
	const at = useAddress();
	return useMemo(() => routeOf(at), [at]);
}

/** The page's address (its path and query), following the browser's history: what `useRoute` reads. */
export function useAddress(): string {
	return useSyncExternalStore(subscribe, currentAddress);
}

/** The address the page is at. */
function currentAddress(): string {
	return location.pathname + location.search;
}

/** `at` (a path and its query) as a route. */
export function routeOf(at: string): Route {
	const url = new URL(at, "http://page");
	const segments = segmentsOf(url.pathname);
	if (segments === undefined) return UNKNOWN;
	// Whether the address names a choice is read off the query as it is; only the id is minted from a valid value.
	const asked = { app: url.searchParams.get("app"), view: url.searchParams.get("view") };
	if (asked.app !== null && asked.view !== null) return UNKNOWN;
	const appId = choiceOf(asked.app);
	const app: AppChoice | undefined = appId === undefined ? undefined : { kind: "app", app: appId };
	const view = choiceOf(asked.view);
	const [first, ...after] = segments;
	if (first === "me") return segments.length === 1 ? ME : UNKNOWN;
	if (first === undefined) return { kind: "home", app, piece: [] };
	if (first === PIECE) return { kind: "home", app, piece: after };
	if (first === "at") return atRoute(after, asked, app, view, url.searchParams.get("from"));
	if (first !== "w") return UNKNOWN;
	const ids = after.findIndex((segment) => RESERVED_SEGMENTS.has(segment));
	// The address's ids are made here: a path's segments are workspaces' ids.
	const path = (ids === -1 ? after : after.slice(0, ids)) as WorkspaceId[];
	const workspace = path.at(-1);
	if (workspace === undefined) return UNKNOWN;
	const named = targetNamed(workspace, after.slice(path.length));
	if (named === undefined) return UNKNOWN;
	const { target, settings, piece } = named;
	const face: Face = settings ? SETTINGS : (app ?? (view !== undefined ? { kind: "view", view } : NONE));
	return { kind: "target", path, target, face, piece, stray: settings && (asked.app !== null || asked.view !== null) };
}

/**
 * An arrival address's route from its segments after `at` (`w`, the workspace's id, the rest), its query's choice
 * (`asked`, `app`, `view`) and `?from=` (see `Route`).
 */
function atRoute(
	segments: readonly string[],
	asked: { readonly app: string | null; readonly view: string | null },
	app: AppChoice | undefined,
	view: ViewId | undefined,
	fromAsked: string | null,
): Route {
	const [w, id, ...rest] = segments;
	if (w !== "w" || id === undefined || RESERVED_SEGMENTS.has(id)) return UNKNOWN;
	// The address's id is made here: the segment after `w` is a workspace's.
	const named = targetNamed(id as WorkspaceId, rest);
	if (named === undefined) return UNKNOWN;
	const { target, settings, piece } = named;
	const choices = [asked.app, asked.view, fromAsked].filter((value) => value !== null).length;
	if (choices > 1) return UNKNOWN;
	const from = choiceOf(fromAsked);
	// Only what a link writes (`atPath`): `from` bare or with the Settings face; a Settings face with no other choice.
	if (fromAsked !== null && piece.length > 0) return UNKNOWN;
	if (settings && (asked.app !== null || asked.view !== null)) return UNKNOWN;
	const face: Face = settings ? SETTINGS : (app ?? (view !== undefined ? { kind: "view", view } : NONE));
	return { kind: "at", target, face, from, piece };
}

/**
 * The target `rest` names after its workspace `workspace` (`/t/<thing>`, `/p/<person>`, `/g/<group>`, or none),
 * whether it asks its Settings face (a workspace's or a thing's only), and the piece after `-`; `undefined` for
 * anything else.
 */
function targetNamed(
	workspace: WorkspaceId,
	rest: readonly string[],
): { readonly target: Target; readonly settings: boolean; readonly piece: readonly string[] } | undefined {
	let target: Target = { kind: "workspace", workspace };
	let after = rest;
	const [inner, id] = after;
	if (inner === "t" || inner === "p" || inner === "g") {
		if (id === undefined || RESERVED_SEGMENTS.has(id)) return undefined;
		target = innerTarget(workspace, inner, id);
		after = after.slice(2);
	}
	const settings = after[0] === "settings";
	if (settings && (target.kind === "person" || target.kind === "group")) return undefined;
	if (settings) after = after.slice(1);
	if (after.length > 0 && after[0] !== PIECE) return undefined;
	return { target, settings, piece: after.slice(1) };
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

/**
 * The arrival address `at` names (see `Route`): its target by its ids alone, in its face with its piece, made in the
 * app `from` (only with no face or the Settings face, and no piece); the page resolves it on arrival and replaces it
 * with the full address.
 */
export function atPath(at: RouteOf<"at">): string {
	const { target, face, piece, from } = at;
	const segments = ["at", "w", target.workspace, ...targetSegments(target)];
	if (face.kind === "settings") segments.push("settings");
	if (piece.length > 0) segments.push(PIECE, ...piece);
	const path = pathOf(segments);
	// A view's or an app's id holds only characters a query value carries as they are (`VIEW_ID_PATTERN`).
	return from === undefined ? withChoice(path, face) : `${path}?from=${from}`;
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
	// A screen's key lives only in this tab's history, never stored or compared across pages: random is enough.
	historyOf(window).push(path, () => ({ [ENTRY]: crypto.randomUUID() }));
}

/**
 * Goes to `path` in place of where the page is: going back skips the path it left; at `path` already, it writes
 * nothing. For an address resolved or corrected in place (the app or view the page resolved written in, a malformed
 * piece replaced by the start), so no Back step lands on it again. The entry keeps its key and the rest of its state (an open sheet's marker): it is the
 * same screen (`useScreenId`), its lists kept, and a sheet open on it stays its sheet.
 */
export function redirect(path: string): void {
	// A sheet whose component went this turn closes first, so this replace lands on the entry its close goes back to.
	sheetsOf(window).settle();
	// Where the entry already is, with its key, nothing is written: an effect that corrects the address may run again
	// before the page renders the corrected one (StrictMode's replayed mount, a dependency changed meanwhile).
	historyOf(window).replace(path, (state) =>
		path === currentAddress() && keyOf(state) !== "" ? undefined : keyed(state),
	);
}

/**
 * Starts the page's history, once, from the page's entry before it renders (no plugin calls it). The entry and
 * `/v1/web` import this one module, so the page has one history owner and one sheets' coordinator (a release compiles
 * the entry with the API, so both import the same compiled file). The coordinator starts first, so a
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

/**
 * A query's `?app=` or `?view=` value as an id, made here: `undefined` when absent or no id's characters
 * (`VIEW_ID`), so a malformed one names nothing, as a missing app or view does, and the formatter, which writes ids as
 * they are, writes the address back unchanged.
 */
function choiceOf(value: string | null): ViewId | undefined {
	return value !== null && VIEW_ID.test(value) ? (value as ViewId) : undefined;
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

/**
 * `segments` as a path, each encoded but for `:`, which a segment carries as it is (a composed key, readable): no name
 * or id holds another character to keep. Throws for a segment `""`, `.` or `..`, which no address carries back (the
 * parser drops an empty one, the browser resolves the dots): a piece's `format` broke its contract (`RouteShape`).
 */
function pathOf(segments: readonly string[]): string {
	const bad = segments.find((segment) => segment === "" || segment === "." || segment === "..");
	if (bad !== undefined) throw new Error(`an address segment can't be "${bad}": ${segments.join("/")}`);
	return `/${segments.map((segment) => encodeURIComponent(segment).replaceAll("%3A", ":")).join("/")}`;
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
	// As `navigate`'s: a key of this tab's history only.
	return { ...kept, [ENTRY]: keyOf(state) || crypto.randomUUID() };
}

/**
 * Subscribes `changed` to the route's changes: the page's current entry (a move, Back, Forward), told by the Navigation
 * API, or by `popstate` alone where the browser withholds the entry change (WebKit's Back in a cross-origin frame); told
 * twice, the second read finds the same route.
 */
function subscribe(changed: () => void): () => void {
	navigation.addEventListener("currententrychange", changed);
	window.addEventListener("popstate", changed);
	return () => {
		navigation.removeEventListener("currententrychange", changed);
		window.removeEventListener("popstate", changed);
	};
}
