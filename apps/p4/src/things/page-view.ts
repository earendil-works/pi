// The page host (target §21): what the page shows for the address, decided once, by the chrome's frame
// (`usePageView()`), and rendered by `PageView` (`page-view.tsx`). Home (`/`) shows the app `pickHomeApp` picks
// (`?app=`, the install's default, the first app) with its piece. A target first needs its address to name its real
// path: the path rows (`usePathRows`) from Pi down to its workspace, id by id; any other path is "Not available", as a
// denied target, never rewritten. Its Settings face shows in the app the path picks where that app declares a Settings
// piece (`AppView.settings`: the address replaced in place by the app's), else the generic Settings view with no app;
// otherwise the app `pickApp` picks (`?view=` meaning none, `?app=`, an app Opens with on the path) or, with none, the
// view the order picks (`useViewOrder`). A workspace's address holds its `Workspace` (what the order reads) from the
// first render, beside `Locate`; a thing's address that names a kind's view holds that view's object (with its follow
// set) while `Locate` loads, rendering nothing, so its hold leaves with Locate's and the view the order confirms finds
// it held; denied, Not available; another view, the address replaced. An address that doesn't name what draws it (no
// `?app=` or `?view=`, one not valid for this reader, a stray piece on the Settings face) is replaced in place (no
// history step) with the address it resolves to, and nothing shows until it has: every history entry and every copied
// link names its screen. What shows, on every page (the chrome's own too), is what the page's view host navigates
// from, bound by one owner (`PageHostBinding`, the things layer's page hold); a target that host found denied shows as
// "Not available" until the next move to another screen. A target the page already showed at the address's path
// follows its live path when that differs (it moved; `shown-targets.ts`, ERNDL-1343): the address is replaced with its
// new path, `?view=`, a registered app's `?app=` and the piece kept (nobody moved the page). That holds for the open
// page and for a Back or Forward to an entry from before the move. A target the page showed at the address's path that
// is gone for the reader (deleted, archived, access lost: `Locate` denies it now) is left for the nearest place above it
// the reader still sees, in place (no history step, so Back never returns to it): tried from its own workspace for a
// thing, person or group, the parent for a workspace, up to Pi, the address's app kept; a cold link to it stays "Not
// available". Hooks
// only, in the base's page code (`/v1/web`).

import type { Contract, ParamsOf, PathRow, ViewId, WorkspaceId } from "@earendil-works/p4/v1";
import {
	type AppChoice,
	type Face,
	homePath,
	type Route,
	redirect,
	type Target,
	targetPath,
	useHeld,
	useRegistry,
	useRoute,
	useWatch,
} from "@earendil-works/p4/v1/web";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { type AppPick, appNamed, pickApp, pickHomeApp } from "./app-order.ts";
import { Apps, type RegisteredApp, type RegisteredApps } from "./apps.ts";
import { DefaultApp } from "./default-app.ts";
import { parsePiece } from "./hosted-route.ts";
import { isPathOf, usePathRows } from "./path-rows.ts";
import { showedAt, wasShownAt } from "./shown-targets.ts";
import { useThingHold } from "./thing-page.ts";
import { type Shown, useAskedThingHold, useViewOrder, type ViewPick } from "./use-view-order.ts";
import { sameTarget, useBindPageHost, usePageRefused } from "./view-host.ts";
import { Workspace } from "./workspace.ts";

/**
 * What the page shows: `/me` and an unknown path (the chrome draws those), loading, "Not available" (a target denied
 * to this reader, or an address naming another path than its real one), home with no app registered, an app drawing
 * the main area, or a target in its face. An app and a target carry the address's target (none at home), its path
 * rows and its own name (`end`: a thing's, person's or group's).
 */
export type PageShown =
	| { readonly kind: "me" }
	| { readonly kind: "unknown" }
	| { readonly kind: "loading" }
	/** `refused`: an open the page's view host found denied (the address unchanged); else the address's own target. */
	| { readonly kind: "denied"; readonly refused: boolean }
	| { readonly kind: "nothing" }
	| {
			readonly kind: "app";
			readonly app: RegisteredApp;
			/** How the address names it: `?app=`. */
			readonly choice: AppChoice;
			/** The app's root on the path (`null`: no run of rows naming it in Opens with reaches the target). */
			readonly root: WorkspaceId | null;
			/** The registered apps it was picked from, among which a move from it picks (`appOfLink`). */
			readonly apps: RegisteredApps;
			/** The address's target, `undefined` at home. */
			readonly target: Target | undefined;
			readonly path: readonly PathRow[];
			readonly end: string | undefined;
			/** What the app focuses: `null` at home and at the app's start (the path ending at its root). */
			readonly focus: Target | null;
			readonly piece: readonly string[];
	  }
	| {
			readonly kind: "target";
			readonly target: Target;
			readonly path: readonly PathRow[];
			readonly end: string | undefined;
			/** Its view, its Settings face, or none (no view of it is offered to this reader). */
			readonly face:
				| { readonly kind: "view"; readonly view: ViewId }
				| { readonly kind: "settings" }
				| { readonly kind: "none" };
			readonly area: "main" | "page";
			readonly content: PageContent;
	  };

/** What renders a target with no app: a view with its piece, the Settings face, or none. */
export type PageContent =
	| { readonly kind: "view"; readonly shown: Shown; readonly piece: readonly string[] }
	| { readonly kind: "settings" }
	| { readonly kind: "none" };

/**
 * What the page shows for its address, the address replaced in place where it doesn't name its screen, and "Not
 * available" (`denied`) while a target the page's view host found denied shows on this screen. A reading: any number
 * of callers (the frame, an app's own bar) answer the same.
 */
export function usePageView(): PageShown {
	const route = useRoute();
	const decided = useDecided();
	const to = decided.kind === "replace" ? decided.path : undefined;
	// What this page showed a target at: an address naming one of those paths follows the target when it moves.
	const showing =
		decided.kind === "shown" && decided.shown.kind !== "denied" && route.kind === "target" ? route : undefined;
	useEffect(() => {
		if (showing !== undefined) showedAt(showing.target, showing.path);
	}, [showing]);
	useEffect(() => {
		if (to !== undefined && to !== location.pathname + location.search) redirect(to);
	}, [to]);
	const refused = usePageRefused();
	return refused ? REFUSED : shownOf(decided);
}

/**
 * The page's view host bound to what the page shows, on every page (the chrome's own too): the things layer's page
 * hold, so one owner binds it however many components read the page (the base's page code: the one copy of the host).
 */
export function PageHostBinding() {
	const decided = shownOf(useDecided());
	useBindPageHost(useDrawnPage(usePageRefused() ? REFUSED : decided));
	return null;
}

/**
 * What the page still draws for `page`, the page decided now (keeping its identity while that doesn't change): the one
 * rule (`drawnPage`) the page's frame (for its bar and its `PageView`) and the page's view host's binding follow, each
 * from its own last answer, so what draws, what links name and what opens move from agree.
 */
export function useDrawnPage(page: PageShown): PageShown {
	const route = useRoute();
	const apps = useRegistry(Apps);
	const last = useRef<PageShown>(LOADING);
	const drawn = drawnPage(page, last.current, route, apps);
	useLayoutEffect(() => {
		last.current = drawn;
	});
	return drawn;
}

/**
 * What the page still draws (target §21, "While the next address loads"): `page` decided now (a refusal on this screen
 * as `denied` refused), `last` what was drawn before (`loading` at first), at `route`, among the apps registered now
 * (`undefined` while they load: what was drawn stays as it was).
 * - `page` loading: `last`, but an app page only while `apps` registers its app (by id: the live registration, with the
 *   live registry, so what draws and what it moves and links by are never an older copy; a reloaded registration's
 *   piece read with its own shape, one it can't read its start); gone, nothing.
 * - `page` denied, not refused, at the address an app page `last` was drawn at: `last` the same way (the app shows its
 *   target unreadable in place while the page goes up).
 * - else `page`.
 * `last` itself where nothing changed, so a reader keyed on the answer runs again only for a change.
 */
export function drawnPage(page: PageShown, last: PageShown, route: Route, apps: RegisteredApps | undefined): PageShown {
	const kept =
		page.kind === "loading" ||
		(page.kind === "denied" && !page.refused && last.kind === "app" && drawsAt(last, route));
	if (!kept) return page;
	if (last.kind !== "app" || apps === undefined) return last;
	const app = apps.byId.get(last.app.app)?.value;
	if (app === undefined) return page;
	if (app === last.app) return apps === last.apps ? last : { ...last, apps };
	// A reloaded registration reads the piece the old one drew with its own shape: one it can't read draws its start,
	// with no correction of the address (the address is the next page's now; the page corrects its own when it is).
	const read = parsePiece(app.route, last.piece);
	return { ...last, app, apps, piece: read.malformed ?? last.piece };
}

/** A page an app draws. */
type AppPage = Extract<PageShown, { readonly kind: "app" }>;

/**
 * Whether `route` is the address `page` was drawn at: its target at its path, drawn by its app as the address named it,
 * with its piece.
 */
function drawsAt(page: AppPage, route: Route): boolean {
	if (route.kind !== "target" || page.target === undefined || !sameTarget(page.target, route.target)) return false;
	if (appNamed(route.face)?.app !== page.app.app) return false;
	return (
		page.path.length === route.path.length &&
		page.path.every(({ workspace }, at) => workspace === route.path[at]) &&
		page.piece.length === route.piece.length &&
		page.piece.every((segment, at) => segment === route.piece[at])
	);
}

/** What the page decided for its address (see the file's head). */
function useDecided(): Decided {
	const route = useRoute();
	const target = route.kind === "target" ? route.target : undefined;
	const rows = usePathRows(target);
	const apps = useRegistry(Apps);
	const installDefault = useInstallDefault(route.kind === "home");
	const real = route.kind === "target" && rows.kind === "ready" && isPathOf(rows.rows, route.path);
	// An address naming a path the page showed its target at, whose rows now differ: the target moved.
	const follows = route.kind === "target" && rows.kind === "ready" && !real && wasShownAt(route.target, route.path);
	// Denied at a path the page showed it at: gone while shown, so the page goes up.
	const gone = route.kind === "target" && rows.kind === "denied" && wasShownAt(route.target, route.path);
	const up = useWayUp(gone ? route : undefined);
	// A Settings face asks which app the path picks: one that declares a Settings piece shows it.
	const pathRows = rows.kind === "ready" ? rows.rows : undefined;
	const app = useMemo(
		(): AppPick =>
			route.kind === "home"
				? pickHomeApp(route.app?.app, installDefault, apps)
				: route.kind === "target" && real && pathRows !== undefined
					? pickApp(route.face.kind === "settings" ? NONE : route.face, pathRows, apps)
					: LOADING,
		[route, installDefault, apps, real, pathRows],
	);
	// The order is asked only where no app draws (or for the Settings face, gated on the same facts as a view).
	const ordered = route.kind === "target" && real && (route.face.kind === "settings" || app.kind === "none");
	const asked = route.kind === "target" && route.face.kind === "view" ? route.face.view : undefined;
	const pick = useViewOrder(ordered ? target : undefined, { where: "page", asked });
	// The address's own objects, held beside `Locate` until it rejects the path (denied, or another path than the
	// target's real one: Not available, so they linger or go).
	const rejected = rows.kind === "denied" || (rows.kind === "ready" && !real);
	// A workspace's own object, which the order reads (its kind, its Opens with) and every face of it shows: held from
	// the first render, with the order's params, so the order finds it held; an app's face reads it never.
	const own =
		target?.kind === "workspace" && route.kind === "target" && appNamed(route.face) === undefined && !rejected;
	useHeld(Workspace, own ? { workspace: target.workspace } : undefined);
	useHoldAskedView(rejected ? undefined : target, asked, pick);
	return useMemo(
		() => up ?? decide(route, rows, real, follows, apps, app, pick),
		[up, route, rows, real, follows, apps, app, pick],
	);
}

/**
 * Where the page goes from `route`'s target, gone while shown (see the file's head): the nearest place above it the
 * reader still sees, tried from its parent (its own workspace for a thing, person or group) up to Pi, one at a time, the
 * address's app kept, in place; waiting while one loads; `undefined` with no such route, or where none is readable
 * (still "Not available").
 */
function useWayUp(route: Extract<Route, { readonly kind: "target" }> | undefined): Decided | undefined {
	const start =
		route === undefined ? -1 : route.target.kind === "workspace" ? route.path.length - 2 : route.path.length - 1;
	// The place tried now, for this route (`useRoute`'s, one object per address): a denied one moves it a place up.
	const [walk, setWalk] = useState<{ readonly route: typeof route; readonly at: number }>({ route, at: start });
	const at = walk.route === route ? walk.at : start;
	const rows = useWorkspaceRows(route !== undefined && at >= 0 ? route.path[at] : undefined);
	if (route === undefined || at < 0) return undefined;
	if (rows.kind === "ready") {
		const ids = rows.rows.map(({ workspace }) => workspace);
		const workspace = ids.at(-1)!;
		return { kind: "replace", path: targetPath(ids, { kind: "workspace", workspace }, appNamed(route.face) ?? NONE) };
	}
	if (rows.kind === "denied" && at > 0) {
		setWalk({ route, at: at - 1 });
		return WAIT;
	}
	return rows.kind === "loading" ? WAIT : undefined;
}

/** `workspace`'s path rows (none asked: loading). */
function useWorkspaceRows(workspace: WorkspaceId | undefined): ReturnType<typeof usePathRows> {
	return usePathRows(workspace === undefined ? undefined : { kind: "workspace", workspace });
}

/**
 * Holds the kind's view a thing's address names (an opener that knew the row wrote it) while the order decides: the
 * view's object with its follow set, its hold leaving with `Locate`'s; nothing renders, and the confirmed view finds it
 * held.
 */
function useHoldAskedView(target: Target | undefined, asked: string | undefined, pick: ViewPick): void {
	const early = useAskedThingHold(target?.kind === "thing" ? asked : undefined);
	const thing = target?.kind === "thing" && pick.kind === "loading" && early !== undefined ? target : undefined;
	// No early hold: no params, nothing held (the contract is a placeholder then). Every kind's contract takes a thing's
	// params (`defineThing`).
	const params =
		thing === undefined ? undefined : ({ workspace: thing.workspace, thing: thing.thing } as ParamsOf<Contract>);
	useHeld<Contract>(early?.contract ?? Workspace, params, { follow: early?.follow });
}

/** What `decided` shows: its page, or loading while the address is replaced or the page waits. */
function shownOf(decided: Decided): PageShown {
	return decided.kind === "shown" ? decided.shown : LOADING;
}

const LOADING = { kind: "loading" } as const;

/** The install's default app, read only at home (`null`: none set or not held; `undefined` while it loads). */
function useInstallDefault(home: boolean): string | null | undefined {
	const held = useThingHold(DefaultApp, home ? {} : undefined);
	const app = useWatch(held.kind === "ready" ? held.ref.app : undefined);
	// A hold denied or refused gives no default: the first app draws.
	return held.kind === "ready" ? app : held.kind === "loading" ? undefined : null;
}

/** What the page decided: show it, replace the address, or wait. */
type Decided =
	| { readonly kind: "shown"; readonly shown: PageShown }
	| { readonly kind: "replace"; readonly path: string }
	| { readonly kind: "wait" };

const WAIT = { kind: "wait" } as const;

const DENIED = { kind: "denied", refused: false } as const;

const REFUSED = { kind: "denied", refused: true } as const;

const SETTINGS = { kind: "settings" } as const;

/** The page's decision for `route` (see the file's head). */
function decide(
	route: Route,
	rows: ReturnType<typeof usePathRows>,
	real: boolean,
	follows: boolean,
	apps: RegisteredApps | undefined,
	app: AppPick,
	pick: ViewPick,
): Decided {
	switch (route.kind) {
		case "me":
		case "unknown":
			return shown(route);
		case "home":
			return fromHome(route, app);
		case "target":
			if (rows.kind === "loading") return WAIT;
			if (rows.kind === "denied") return shown(DENIED);
			if (!real) return follows ? followed(route, rows.rows, apps) : shown(DENIED);
			if (route.face.kind === "settings") {
				if (app.kind === "loading") return WAIT;
				// The app the path picks shows the face in its own piece, where it has one.
				if (app.kind === "app" && app.app.settings !== undefined) {
					const choice = { kind: "app", app: app.app.app } as const;
					return { kind: "replace", path: targetPath(route.path, route.target, choice, app.app.settings) };
				}
				return settingsFace(route, rows.rows, rows.end, pick);
			}
			switch (app.kind) {
				case "loading":
					return WAIT;
				case "app":
					return fromApp(route, rows.rows, rows.end, app);
				case "none":
					return fromPick(route, rows.rows, rows.end, pick);
			}
	}
}

/** Home's page: the picked app, the address replaced unless its `?app=` names it; none: nothing, as it is. */
function fromHome(route: Extract<Route, { readonly kind: "home" }>, app: AppPick): Decided {
	switch (app.kind) {
		case "loading":
			return WAIT;
		case "none":
			return shown({ kind: "nothing" });
		case "app": {
			const choice = route.app;
			if (choice?.app !== app.app.app)
				return { kind: "replace", path: homePath(route.piece, { kind: "app", app: app.app.app }) };
			return shown({
				kind: "app",
				app: app.app,
				choice,
				root: null,
				apps: app.apps,
				target: undefined,
				path: [],
				end: undefined,
				focus: null,
				piece: route.piece,
			});
		}
	}
}

/** A target's page with the picked app: the address replaced unless its `?app=` names it, the piece kept. */
function fromApp(
	route: Extract<Route, { readonly kind: "target" }>,
	path: readonly PathRow[],
	end: string | undefined,
	app: Extract<AppPick, { readonly kind: "app" }>,
): Decided {
	const { target, piece } = route;
	const choice = appNamed(route.face);
	if (choice?.app !== app.app.app) {
		return { kind: "replace", path: targetPath(route.path, target, { kind: "app", app: app.app.app }, piece) };
	}
	const start = target.kind === "workspace" && target.workspace === app.root;
	const focus = start ? null : target;
	return shown({ kind: "app", app: app.app, choice, root: app.root, apps: app.apps, target, path, end, focus, piece });
}

/**
 * The Settings face of the target (its `/settings` address, any piece or choice after it replaced away), shown where
 * the order lets this reader see the target at all: denied where it denies (a bare row's face only for a Move, Hide
 * or Share holder there).
 */
function settingsFace(
	route: Extract<Route, { readonly kind: "target" }>,
	path: readonly PathRow[],
	end: string | undefined,
	pick: ViewPick,
): Decided {
	const { target } = route;
	// The face carries no choice and no piece: one the address names anyway is replaced away.
	if (route.piece.length > 0 || route.stray)
		return { kind: "replace", path: targetPath(route.path, target, SETTINGS) };
	switch (pick.kind) {
		case "loading":
			return WAIT;
		case "denied":
			return shown(DENIED);
		// The reader may see the target, whatever view the order would pick: its Settings face.
		case "settings":
		case "none":
		case "view":
			return shown({
				kind: "target",
				target,
				path,
				end,
				face: SETTINGS,
				area: "main",
				content: { kind: "settings" },
			});
	}
}

/** A target's page with no app: the order's pick, the address replaced unless its `?view=` names it. */
function fromPick(
	route: Extract<Route, { readonly kind: "target" }>,
	path: readonly PathRow[],
	end: string | undefined,
	pick: ViewPick,
): Decided {
	const { target, face, piece } = route;
	switch (pick.kind) {
		case "loading":
			return WAIT;
		case "denied":
			return shown(DENIED);
		case "settings":
			return { kind: "replace", path: targetPath(route.path, target, SETTINGS) };
		case "none":
			return shown({ kind: "target", target, path, end, face: NONE, area: "main", content: { kind: "none" } });
		case "view": {
			const { entry } = pick.shown;
			if (!namesView(face, entry.view)) {
				return { kind: "replace", path: targetPath(route.path, target, { kind: "view", view: entry.view }, piece) };
			}
			return shown({
				kind: "target",
				target,
				path,
				end,
				face: { kind: "view", view: entry.view },
				area: entry.area,
				content: { kind: "view", shown: pick.shown, piece },
			});
		}
	}
}

const NONE = { kind: "none" } as const;

/** Whether `face` names view `view`. */
function namesView(face: Face, view: ViewId): boolean {
	return face.kind === "view" && face.view === view;
}

/**
 * The new address of a target the page follows to `rows` (see the file's head): `?view=` or `?app=` and the piece
 * kept, as nobody moved the page; an app no longer registered: no choice, which the page host resolves on the new
 * path.
 */
function followed(
	route: Extract<Route, { readonly kind: "target" }>,
	rows: readonly PathRow[],
	apps: RegisteredApps | undefined,
): Decided {
	if (apps === undefined) return WAIT;
	const ids = rows.map(({ workspace }) => workspace);
	const { target, face, piece } = route;
	const app = appNamed(face);
	// An app no longer registered: no choice, resolved on the new path.
	if (app !== undefined && apps.byId.get(app.app) === undefined)
		return { kind: "replace", path: targetPath(ids, target, NONE) };
	return { kind: "replace", path: targetPath(ids, target, face, piece) };
}

/** A shown page. */
function shown(page: PageShown): Decided {
	return { kind: "shown", shown: page };
}
