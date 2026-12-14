// The page host (target §21): what the page shows for the address, decided once, by the chrome's frame
// (`usePageView()`), and rendered by `PageView` (`page-view.tsx`). Home (`/`) shows the app `pickHomeApp` picks
// (`?app=`, the install's default, the first app) with its piece. A target first needs its address to name its real
// path: the path rows (`useLocate`'s) from Pi down to its workspace, id by id; any other path is "Not available", as a
// denied target, never rewritten. Its Settings face is the generic Settings view with no app, whatever app the path
// picks (an arrival naming the app it came `from` reaches that app's Settings piece instead: `arrivalOf`); otherwise
// the app `pickApp` picks (`?view=` meaning none, `?app=`, an app Opens with on the path) or, with none, the view the
// order picks (`useViewOrder`). A workspace's address holds its `Workspace` (what the order reads) from the first
// render, beside `Locate`; a thing's address that names a kind's view holds that view's object (with its follow set)
// while `Locate` loads, rendering nothing, so its hold leaves with Locate's and the view the order confirms finds it
// held; denied, Not available; another view, the address replaced. An address that doesn't name what draws it (no
// `?app=` or `?view=`, one not valid for this reader, a stray piece on the Settings face) is replaced in place (no
// history step) with the address it resolves to, and nothing shows until it has: every history entry and every copied
// link names its screen. The Settings face (`/settings`) is the generic one, whatever the path's app. An arrival
// address (`/at/…`, a target by its ids alone) is resolved by the same `Locate`, held with the target's ids: once its
// rows are in, the rule of arrivals (`arrivalOf`) gives the full address's route, the page decides on it as on any
// address, and the arrival address is replaced in place, once, with the full address it decided (a link's click is one
// history step); denied, "Not available" shows at the arrival address. A correction is written only while the address
// is still the one it was decided for, so a late answer never rewrites the entry Back or a move went to. What shows, on
// every page (the chrome's own too), is what the page's view host moves from, bound by one owner (`PageHostBinding`,
// the things layer's page hold). A target the page already showed at the address's path follows its live path when that
// differs (it moved; `shown-targets.ts`, ERNDL-1343): the address is replaced with its new path, `?view=`, a registered
// app's `?app=` and the piece kept (nobody moved the page). That holds for the open page and for a Back or Forward to
// an entry from before the move. A target the page showed at the address's path that is gone for the reader (deleted,
// archived, access lost: `Locate` denies it now) is left for the nearest place above it the reader still sees, in place
// (no history step, so Back never returns to it): tried from its own workspace for a thing, person or group, the parent
// for a workspace, up to Pi, the address's app kept; a cold link to it stays "Not available". Hooks only, in the base's
// page code (`/v1/web`).

import type { Contract, ParamsOf, PathRow, ViewId, WorkspaceId } from "@earendil-works/p4/v1";
import {
	type AppChoice,
	homePath,
	navigate,
	type OnPiece,
	redirect,
	type Target,
	useHeld,
	useRegistry,
} from "@earendil-works/p4/v1/web";
import { type Route, useRoute } from "@earendil-works/p4/v1/web/kit";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { NO_READ } from "../api/v1/web/access.ts";
import { answerCache } from "../api/v1/web/answer-cache.ts";
import { type Face, targetPath, useAddress } from "../api/v1/web/route.ts";
import { type AppPick, appNamed, arrivalOf, pickApp, pickHomeApp } from "./app-order.ts";
import { Apps, type RegisteredApp, type RegisteredApps } from "./apps.ts";
import { DefaultApp } from "./default-app.ts";
import { type NotReady, useLocate } from "./lists-page.ts";
import { showedAt, wasShownAt } from "./shown-targets.ts";
import { sameTarget } from "./target-key.ts";
import { type Shown, useAskedThingHold, useViewOrder, type ViewPick } from "./use-view-order.ts";
import { useBindPageHost } from "./view-host.ts";
import { Workspace } from "./workspace.ts";

/**
 * What the page shows: `/me` and an unknown path (the chrome draws those), loading, unavailable ("Not available": a
 * target denied to this reader, at its full address or its arrival address, or an address naming another path than its
 * real one), failed (where the target is couldn't be read: its words), home with no app registered, an app drawing
 * the main area, or a target in its face. An app and a target carry the address's target (none at home), its path
 * rows and its own name (`end`: a thing's, person's or group's).
 */
export type PageShown =
	| { readonly kind: "me" }
	| { readonly kind: "unknown" }
	| NotReady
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
 * What the page shows for its address, the address replaced in place where it doesn't name its screen. A reading: any
 * number of callers (the frame, the switcher an app places) answer the same.
 */
export function usePageView(): PageShown {
	const route = useRoute();
	const address = useAddress();
	const decided = useDecided();
	const to = decided.kind === "replace" ? decided.path : undefined;
	// What this page showed a target at: an address naming one of those paths follows the target when it moves.
	const showing =
		decided.kind === "shown" &&
		decided.shown.kind !== "unavailable" &&
		decided.shown.kind !== "failed" &&
		route.kind === "target"
			? route
			: undefined;
	useEffect(() => {
		if (showing !== undefined) showedAt(showing.target, showing.path);
	}, [showing]);
	useEffect(() => {
		// Only while the address is still the one decided for: a move since (Back during an arrival's read) is decided
		// anew, never rewritten with this one's answer.
		if (to !== undefined && to !== address && location.pathname + location.search === address) redirect(to);
	}, [to, address]);
	return shownOf(decided);
}

/**
 * The page's view host bound to what the page shows, on every page (the chrome's own too): the things layer's page
 * hold, so one owner binds it however many components read the page (the base's page code: the one copy of the host).
 */
export function PageHostBinding() {
	useBindPageHost(useDrawnPage(shownOf(useDecided())));
	return null;
}

/** A page an app draws, or a target's with no app: a page with a piece. */
type PiecePage = Extract<PageShown, { readonly kind: "app" | "target" }>;

/**
 * For a `PageView` implementation only: how `page`'s piece changes become the page's history, always at its path with
 * the app (`?app=`) or the view pinned, as its address names it (home for an app with no target): a push is a new entry
 * (`navigate`); a replace corrects the current entry (`redirect`) only while the page is the one decided for the
 * address (`current`), so one only still drawn while the next address loads never rewrites the next address's entry.
 * One function while the page's path, target and choice and `current` stay.
 */
export function usePageStep(page: PiecePage, current: boolean): OnPiece {
	const ids = useMemo(() => page.path.map(({ workspace }) => workspace), [page.path]);
	const { target } = page;
	const app = page.kind === "app" ? page.choice.app : undefined;
	const view = page.kind === "target" && page.face.kind === "view" ? page.face.view : undefined;
	return useCallback<OnPiece>(
		(piece, how) => {
			const choice: AppChoice | undefined = app === undefined ? undefined : { kind: "app", app };
			const face: Face = choice ?? (view === undefined ? NONE : { kind: "view", view });
			const path = target === undefined ? homePath(piece, choice) : targetPath(ids, target, face, piece);
			if (how === "push") navigate(path);
			else if (current) redirect(path);
		},
		[ids, target, app, view, current],
	);
}

/**
 * What the page still draws for `page`, the page decided now (keeping its identity while that doesn't change; the
 * answer is `page` itself exactly when `page` draws, so `drawn === page` tells a page only still drawn): the one rule
 * (`drawnPage`) the page's frame (for its bar and its `PageView`) and the page's view host's binding follow, each from
 * its own last answer, so what draws, what links name and what opens move from agree.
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
 * What the page still draws (target §21, "While the next address loads"): `page` decided now, `last` what was drawn
 * before (`loading` at first), at `route`, among the apps registered now
 * (`undefined` while they load: what was drawn stays as it was).
 * - `page` loading: `last`, but an app page only while `apps` registers its app (by id: the live registration, with the
 *   live registry, so what draws and what it moves and links by are never an older copy); gone, nothing.
 * - `page` unavailable at the address an app page `last` was drawn at: `last` the same way (the app shows its
 *   target unreadable in place while the page goes up).
 * - else `page`.
 * `last` itself where nothing changed, so a reader keyed on the answer runs again only for a change.
 */
export function drawnPage(page: PageShown, last: PageShown, route: Route, apps: RegisteredApps | undefined): PageShown {
	const kept = page.kind === "loading" || (page.kind === "unavailable" && last.kind === "app" && drawsAt(last, route));
	if (!kept) return page;
	if (last.kind !== "app" || apps === undefined) return last;
	const app = apps.byId.get(last.app.id)?.value;
	if (app === undefined) return page;
	if (app === last.app) return apps === last.apps ? last : { ...last, apps };
	return { ...last, app, apps };
}

/** A page an app draws. */
type AppPage = Extract<PageShown, { readonly kind: "app" }>;

/**
 * Whether `route` is the address `page` was drawn at: its target at its path, drawn by its app as the address named it,
 * with its piece.
 */
function drawsAt(page: AppPage, route: Route): boolean {
	if (route.kind !== "target" || page.target === undefined || !sameTarget(page.target, route.target)) return false;
	if (appNamed(route.face)?.app !== page.app.id) return false;
	return (
		page.path.length === route.path.length &&
		page.path.every(({ workspace }, at) => workspace === route.path[at]) &&
		page.piece.length === route.piece.length &&
		page.piece.every((segment, at) => segment === route.piece[at])
	);
}

/** Whether `rows` are exactly the workspaces `path` names, id by id: an address names its target's real path. */
function isPathOf(rows: readonly PathRow[], path: readonly string[]): boolean {
	return rows.length === path.length && rows.every(({ workspace }, at) => workspace === path[at]);
}

/** What the page decided for its address (see the file's head). */
function useDecided(): Decided {
	const asked = useRoute();
	const target = asked.kind === "target" || asked.kind === "at" ? asked.target : undefined;
	const located = useLocate(target);
	const apps = useRegistry(Apps);
	// An arrival address, once its rows and the apps are in: the full address's route it resolves to, decided as any.
	const route = useMemo(
		(): Route =>
			asked.kind === "at" && located.kind === "ready" && apps !== undefined
				? arrivalOf(asked, located.path, apps)
				: asked,
		[asked, located, apps],
	);
	const installDefault = useInstallDefault(route.kind === "home");
	const real = route.kind === "target" && located.kind === "ready" && isPathOf(located.path, route.path);
	// An address naming a path the page showed its target at, whose rows now differ: the target moved.
	const follows = route.kind === "target" && located.kind === "ready" && !real && wasShownAt(route.target, route.path);
	// Denied at a path the page showed it at: gone while shown, so the page goes up.
	const gone = route.kind === "target" && located.kind === "unavailable" && wasShownAt(route.target, route.path);
	const up = useWayUp(gone ? route : undefined);
	const pathRows = located.kind === "ready" ? located.path : undefined;
	const app = useMemo(
		(): AppPick =>
			route.kind === "home"
				? pickHomeApp(route.app?.app, installDefault, apps)
				: route.kind === "target" && real && pathRows !== undefined
					? // The Settings face is the generic one: no app draws it.
						route.face.kind === "settings"
						? NONE
						: pickApp(route.face, pathRows, apps)
					: LOADING,
		[route, installDefault, apps, real, pathRows],
	);
	// The order is asked only where no app draws (or for the Settings face, gated on the same facts as a view).
	const ordered = route.kind === "target" && real && app.kind === "none";
	const face = route.kind === "target" || route.kind === "at" ? route.face : undefined;
	const view = face?.kind === "view" ? face.view : undefined;
	const pick = useViewOrder(ordered ? target : undefined, { where: "page", asked: view });
	// The address's own objects, held beside `Locate` until it rejects the path (unavailable or failed, or another path
	// than the target's real one: Not available, so they linger or go).
	const rejected =
		located.kind === "unavailable" ||
		located.kind === "failed" ||
		(route.kind === "target" && located.kind === "ready" && !real);
	// A workspace's own object, which the order reads (its kind, its Opens with) and every face of it shows: held from
	// the first render, with the order's params, so the order finds it held; never where an app will draw it.
	const own = target?.kind === "workspace" && !rejected && !appDraws(route);
	useHeld(Workspace, own ? { workspace: target.workspace } : undefined, NO_READ);
	useHoldAskedView(rejected ? undefined : target, view, pick);
	return useMemo(() => {
		const decided = up ?? decide(route, located, real, follows, apps, app, pick);
		// An arrival address decided: replaced, once, with the full address it resolved to.
		if (asked.kind !== "at" || route.kind !== "target" || decided.kind !== "shown") return decided;
		return { kind: "replace", path: targetPath(route.path, route.target, route.face, route.piece) };
	}, [up, asked, route, located, real, follows, apps, app, pick]);
}

/**
 * Whether an app draws `route` for sure: one its address names (`?app=`), or the app a link was made in (an arrival's
 * `?from=` with no face, which names it or the target's own app).
 */
function appDraws(route: Route): boolean {
	switch (route.kind) {
		case "target":
			return appNamed(route.face) !== undefined;
		case "at":
			return appNamed(route.face) !== undefined || (route.face.kind === "none" && route.from !== undefined);
		default:
			return false;
	}
}

/**
 * Where the page goes from `route`'s target, gone while shown (see the file's head): the nearest place above it the
 * reader still sees, tried from its parent (its own workspace for a thing, person or group) up to Pi, one at a time,
 * the address's app kept, in place; waiting while one loads; `undefined` with no such route, or where none is readable
 * (still "Not available").
 */
function useWayUp(route: Extract<Route, { readonly kind: "target" }> | undefined): Decided | undefined {
	const start =
		route === undefined ? -1 : route.target.kind === "workspace" ? route.path.length - 2 : route.path.length - 1;
	// The place tried now, for this route (`useRoute`'s, one object per address): an unavailable one moves it a place
	// up.
	const [walk, setWalk] = useState<{ readonly route: typeof route; readonly at: number }>({ route, at: start });
	const at = walk.route === route ? walk.at : start;
	const place = route !== undefined && at >= 0 ? route.path[at] : undefined;
	const located = useLocate(place === undefined ? undefined : { kind: "workspace", workspace: place });
	if (route === undefined || at < 0) return undefined;
	if (located.kind === "ready") {
		const ids = located.path.map(({ workspace }) => workspace);
		const workspace = ids.at(-1)!;
		return { kind: "replace", path: targetPath(ids, { kind: "workspace", workspace }, appNamed(route.face) ?? NONE) };
	}
	if (located.kind === "unavailable" && at > 0) {
		setWalk({ route, at: at - 1 });
		return WAIT;
	}
	return located.kind === "loading" ? WAIT : undefined;
}

/**
 * Holds the kind's view a thing's address names (an opener that knew the row wrote it) while the order decides: the
 * view's object with what it reads, its hold leaving with `Locate`'s; nothing renders, and the confirmed view finds it
 * held.
 */
function useHoldAskedView(target: Target | undefined, asked: string | undefined, pick: ViewPick): void {
	const early = useAskedThingHold(target?.kind === "thing" ? asked : undefined);
	const thing = target?.kind === "thing" && pick.kind === "loading" && early !== undefined ? target : undefined;
	// No early hold: no params, nothing held (the contract is a placeholder then). Every kind's contract takes a thing's
	// params (`defineThing`).
	const params =
		thing === undefined ? undefined : ({ workspace: thing.workspace, thing: thing.thing } as ParamsOf<Contract>);
	// The view's read set is its registration's, of its own contract.
	useHeld<Contract, readonly string[]>(early?.contract ?? Workspace, params, early?.read ?? NO_READ);
}

/** What `decided` shows: its page, or loading while the address is replaced or the page waits. */
function shownOf(decided: Decided): PageShown {
	return decided.kind === "shown" ? decided.shown : LOADING;
}

const LOADING = { kind: "loading" } as const;

/** What the page reads of the install's default. */
const APP = ["app"] as const;

/** The install's default app, read only at home (`null`: none set or not held; `undefined` while it loads). */
function useInstallDefault(home: boolean): string | null | undefined {
	const hold = useHeld(DefaultApp, home ? {} : undefined, APP);
	// A hold unavailable or failed gives no default: the first app draws.
	return hold.kind === "ready" ? hold.held.data.app : hold.kind === "loading" ? undefined : null;
}

/** What the page decided: show it, replace the address, or wait. */
type Decided =
	| { readonly kind: "shown"; readonly shown: PageShown }
	| { readonly kind: "replace"; readonly path: string }
	| { readonly kind: "wait" };

const WAIT = { kind: "wait" } as const;

const UNAVAILABLE = { kind: "unavailable", why: undefined } as const;

const SETTINGS = { kind: "settings" } as const;

/** The page's decision for `route` (see the file's head). */
function decide(
	route: Route,
	located: ReturnType<typeof useLocate>,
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
		case "at":
			// Resolved once its rows and the apps are in (`useDecided`); unavailable or failed: said here.
			return located.kind === "unavailable" || located.kind === "failed" ? shown(located) : WAIT;
		case "target": {
			if (located.kind === "loading") return WAIT;
			if (located.kind === "unavailable" || located.kind === "failed") return shown(located);
			if (!real) return follows ? followed(route, located.path, apps) : shown(UNAVAILABLE);
			// A thing's, person's or group's own name; none for a workspace (its path's last row names it).
			const end = located.placement === "workspace" ? undefined : located.row.name;
			if (route.face.kind === "settings") return settingsFace(route, located.path, end, pick);
			switch (app.kind) {
				case "loading":
					return WAIT;
				case "app":
					return fromApp(route, located.path, end, app);
				case "none":
					return fromPick(route, located.path, end, pick);
			}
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
			if (route.app?.app !== app.app.id)
				return { kind: "replace", path: homePath(route.piece, { kind: "app", app: app.app.id }) };
			return shown({
				kind: "app",
				app: app.app,
				choice: choiceOf(app.app),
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
	if (appNamed(route.face)?.app !== app.app.id) {
		return { kind: "replace", path: targetPath(route.path, target, { kind: "app", app: app.app.id }, piece) };
	}
	const start = target.kind === "workspace" && target.workspace === app.root;
	const focus = start ? null : target;
	const choice = choiceOf(app.app);
	return shown({ kind: "app", app: app.app, choice, root: app.root, apps: app.apps, target, path, end, focus, piece });
}

/**
 * How the address names `app` (`AppProps.choice`): one object per registration, so an app keyed on its choice runs
 * again only when the app does, never for a move inside it (the address's own `?app=` is a new object per address).
 */
const choiceOf = answerCache((app: RegisteredApp): AppChoice => ({ kind: "app", app: app.id }));

/**
 * The Settings face of the target (its `/settings` address, any piece or choice after it replaced away), shown where
 * the order lets this reader see the target at all: unavailable or failed where the order says so (a bare row's face
 * only for a Move, Hide or Share holder there).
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
		case "unavailable":
		case "failed":
			return shown(pick);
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
		case "unavailable":
		case "failed":
			return shown(pick);
		case "settings":
			return { kind: "replace", path: targetPath(route.path, target, SETTINGS) };
		case "none":
			return shown({ kind: "target", target, path, end, face: NONE, area: "main", content: { kind: "none" } });
		case "view": {
			const { entry } = pick.shown;
			if (!namesView(face, entry.id)) {
				return { kind: "replace", path: targetPath(route.path, target, { kind: "view", view: entry.id }, piece) };
			}
			return shown({
				kind: "target",
				target,
				path,
				end,
				face: { kind: "view", view: entry.id },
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
