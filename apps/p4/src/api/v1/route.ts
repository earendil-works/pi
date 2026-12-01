// The page's address (target §21, "The address"): the base owns the front, `/`, `/me`,
// `/w/<workspace>[/t/<thing> | /p/<person> | /g/<group>][/settings]` and `?view=`; everything after it is the piece of
// the view shown there. A view never writes the address: its host hands it a `ViewRoute` over its piece and receives
// each change (`OnPiece`), and the view declares its piece's shape (`RouteShape`). Here: the address as a `Route`, the
// one formatter (`targetPath`, `homePath`), the history steps hosts make (`navigate`, `redirect`) and the screen's id
// (`useScreenId`: the history entry's key). Browser only, but `routeOf` and the formatters are pure.

import { useMemo, useSyncExternalStore } from "react";

/**
 * What is displayed (decision 70): a workspace, or a thing, a person or a group as seen from a workspace (a thing's
 * ticks are per place, so a thing is always named with one).
 */
export type Target =
	| { readonly kind: "workspace"; readonly workspace: string }
	| { readonly kind: "thing"; readonly workspace: string; readonly thing: string }
	| { readonly kind: "person"; readonly workspace: string; readonly person: string }
	| { readonly kind: "group"; readonly workspace: string; readonly group: string };

/**
 * How a target shows: in a view (its id, `undefined` while the address names none: the view order resolves it), or as
 * its Settings face (`/settings`, which carries no view id).
 */
export type Face = { readonly kind: "view"; readonly view: string | undefined } | { readonly kind: "settings" };

/**
 * Where the page is: home (`/` and the home view's piece), the person's own page (`/me`), a target in a face with its
 * view's piece, or a path that is none of these.
 */
export type Route =
	| { readonly kind: "home"; readonly piece: readonly string[] }
	| { readonly kind: "me" }
	| { readonly kind: "target"; readonly target: Target; readonly face: Face; readonly piece: readonly string[] }
	| { readonly kind: "unknown" };

/**
 * What a view gets from its host: its own segments parsed (`value`), what follows them (`inner`: the piece of a view it
 * hosts), and the two ways to change them: a history entry, or in place. `inner` left out is `[]`.
 */
export type ViewRoute<R> = {
	readonly value: R;
	readonly inner: readonly string[];
	go(value: R, inner?: readonly string[]): void;
	replace(value: R, inner?: readonly string[]): void;
};

/**
 * The shape of a view's piece: `parse` reads its own segments from the front (`[]` is the view's start; `undefined`:
 * malformed, a trust boundary: anything may be typed into an address) and leaves the rest as `inner`; `format` writes
 * them; `opens`, the target a value opens, if any (an app's opened workspace): the View menu's and breadcrumb's owner.
 */
export type RouteShape<R> = {
	parse(segments: readonly string[]): { readonly value: R; readonly inner: readonly string[] } | undefined;
	format(value: R): readonly string[];
	opens?(value: R): Target | undefined;
};

/** How a hosted part records a change of its piece: a history entry (`push`), or in place (`replace`). */
export type OnPiece = (piece: readonly string[], how: "push" | "replace") => void;

/** A view id's characters (it appears in `?view=` and in a Super Admin tab's `~v.<view>`). */
export const VIEW_ID = /^[a-z0-9][a-z0-9._-]{0,63}$/;

/** The first segments after `/w/<workspace>` the base reads; a view's piece never starts with one. */
export const RESERVED_SEGMENTS: ReadonlySet<string> = new Set(["t", "p", "g", "settings"]);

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
	const [first, workspace, ...after] = segments;
	if (first === undefined) return { kind: "home", piece: [] };
	if (first === "me") return segments.length === 1 ? ME : UNKNOWN;
	if (first !== "w") return { kind: "home", piece: segments };
	if (workspace === undefined) return UNKNOWN;
	const [inner, id] = after;
	const named = id !== undefined && (inner === "t" || inner === "p" || inner === "g");
	const target = named ? innerTarget(workspace, inner, id) : { kind: "workspace" as const, workspace };
	const tail = named ? after.slice(2) : after;
	const view = url.searchParams.get("view") ?? undefined;
	if (tail[0] === "settings") return { kind: "target", target, face: SETTINGS, piece: tail.slice(1) };
	return { kind: "target", target, face: { kind: "view", view }, piece: tail };
}

/** The address of `target` in `face` (its view, `?view=`; or Settings) with the view's `piece` after it. */
export function targetPath(target: Target, face: Face = NO_VIEW, piece: readonly string[] = []): string {
	const segments = ["w", target.workspace, ...targetSegments(target)];
	if (face.kind === "settings") segments.push("settings");
	const path = pathOf([...segments, ...piece]);
	return face.kind === "view" && face.view !== undefined ? `${path}?view=${encodeURIComponent(face.view)}` : path;
}

/** The address of home with the home view's `piece`. */
export function homePath(piece: readonly string[]): string {
	return pathOf(piece);
}

/** Goes to `path` without reloading the page: a new history entry, with a key of its own (`useScreenId`). */
export function navigate(path: string): void {
	history.pushState(newEntry(), "", path);
	dispatchEvent(new Event(NAVIGATED));
}

/**
 * Goes to `path` in place of where the page is: going back skips the path it left. For an address resolved or
 * corrected in place (a view id written in, an app link canonicalized, a malformed piece replaced by the start), so no
 * Back step lands on it again. The entry keeps its key and the rest of its state (an open sheet's marker): it is the
 * same screen (`useScreenId`), its lists kept, and a sheet open on it stays its sheet.
 */
export function redirect(path: string): void {
	history.replaceState({ ...entryState(), [ENTRY]: currentEntry() || crypto.randomUUID() }, "", path);
	dispatchEvent(new Event(NAVIGATED));
}

/**
 * Gives the entry the document loaded on a key of its own (`useScreenId`) where it has none, in place (no history
 * step), keeping what its state holds: a reload or Back to it keeps the key, and two documents (two browser tabs, a
 * link opened cold) are two screens. The page's entry calls it once, before it renders.
 */
export function keyEntry(): void {
	if (currentEntry() !== "") return;
	history.replaceState({ ...entryState(), [ENTRY]: crypto.randomUUID() }, "");
}

/**
 * The id of the screen a component is on, for a list's `view` (target §14: each screen keeps its own list ends): the
 * history entry's key. Back to an entry gives its lists the id they had there, so `useHeld` holds them again within
 * its linger with no fetch, and two entries of one address are two screens with their own ends. Components of one
 * screen asking for the same list with the same filters share it (one object, one window: a page more shows in both).
 * A sheet's entry keeps its screen's key (`useSheet`), so a sheet opening changes no list. Every entry has a key:
 * `navigate` gives a new one, `redirect` keeps the entry's, and the page's entry gives the one the document loaded on
 * its own (`keyEntry`), so two documents of one person are two screens.
 */
export function useScreenId(): string {
	return useSyncExternalStore(subscribe, currentEntry);
}

const UNKNOWN = { kind: "unknown" } as const;

const ME = { kind: "me" } as const;

const SETTINGS = { kind: "settings" } as const;

const NO_VIEW = { kind: "view", view: undefined } as const;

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

/** The target `/w/<workspace>/<inner>/<id>` names. */
function innerTarget(workspace: string, inner: "t" | "p" | "g", id: string): Target {
	switch (inner) {
		case "t":
			return { kind: "thing", workspace, thing: id };
		case "p":
			return { kind: "person", workspace, person: id };
		case "g":
			return { kind: "group", workspace, group: id };
	}
}

/** The segments after `/w/<workspace>` that name `target` inside its workspace. */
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

/** `segments` as a path, each encoded. */
function pathOf(segments: readonly string[]): string {
	return `/${segments.map(encodeURIComponent).join("/")}`;
}

/** The field of `history.state` holding the entry's key. */
const ENTRY = "p4entry";

/** The current entry's key, `""` when it has none (before `keyEntry`, or a state other page code wrote). */
function currentEntry(): string {
	// The history's state is any page code's: a trust boundary.
	const state: unknown = history.state;
	const key = typeof state === "object" && state !== null ? (state as Record<string, unknown>)[ENTRY] : undefined;
	return typeof key === "string" ? key : "";
}

/** What the current entry's state holds (a sheet's marker among it), to keep beside its key on a replace. */
function entryState(): object {
	// The history's state is any page code's: a trust boundary.
	const state: unknown = history.state;
	return typeof state === "object" && state !== null ? state : {};
}

/** A new entry's state: its key. */
function newEntry(): Record<string, string> {
	return { [ENTRY]: crypto.randomUUID() };
}

/** The event `navigate` and `redirect` dispatch; `popstate` covers back and forward. */
const NAVIGATED = "p4:navigate";

/** Subscribes `changed` to the route's changes. */
function subscribe(changed: () => void): () => void {
	addEventListener("popstate", changed);
	addEventListener(NAVIGATED, changed);
	return () => {
		removeEventListener("popstate", changed);
		removeEventListener(NAVIGATED, changed);
	};
}
