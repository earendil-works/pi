// The page host (target §21): what the page shows for the address, decided once, by the chrome's frame
// (`usePageView()`), and rendered by `PageView` (`page-view.tsx`). Home (`/`) shows the home view the order picks
// (`?view=`, the install's default, the first by plugin name) with its piece; a target's Settings face shows the
// generic Settings view; otherwise the view the order picks (`useViewOrder`), or an app view's address read by the
// base's app route (`useAppReading`). An address that lacks its view, names one not valid for this reader, or is an app
// link in a form other than the canonical one is replaced in place (no history step) with the address it resolves to,
// and nothing shows until it has: every history entry and every copied link names its screen. The View menu's and the
// breadcrumb's owner is the top view's `opens` of its value (an app's opened workspace), else the page's target. Hooks
// only: the base bundle carries this file through `/v1/web`.

import {
	type Face,
	homePath,
	type Route,
	redirect,
	type Target,
	targetPath,
	useRegistry,
	useRoute,
} from "@earendil-works/p4/v1/web";
import { useEffect } from "react";
import type { AppReading } from "./app-address.ts";
import { isAppView, useAppReading } from "./app-reading.ts";
import { parsePiece } from "./hosted-route.ts";
import { WorkspacePages } from "./thing-page.ts";
import { type HomeShown, type Shown, useViewOrder, type ViewPick } from "./use-view-order.ts";
import type { HomeEntry, WorkspaceEntry } from "./views.ts";

/**
 * What the page shows: home (with the home view the order picked, none while no home view is registered), `/me` and
 * an unknown path (the chrome draws those), a target loading or denied, or a target in its face with its owner, its
 * area and what renders it.
 */
export type PageShown =
	| { readonly kind: "home"; readonly area: "main"; readonly home: HomeShowing; readonly piece: readonly string[] }
	| { readonly kind: "me" }
	| { readonly kind: "unknown" }
	| { readonly kind: "loading"; readonly target: Target }
	| { readonly kind: "denied"; readonly target: Target }
	| {
			readonly kind: "target";
			readonly target: Target;
			/** Its view, its Settings face, or none (no view of it is offered to this reader). */
			readonly face:
				| { readonly kind: "view"; readonly view: string }
				| { readonly kind: "settings" }
				| { readonly kind: "none" };
			/** The View menu's and the breadcrumb's workspace or thing: the top view's `opens`, else `target`. */
			readonly owner: Target;
			readonly area: "main" | "page";
			readonly content: PageContent;
	  };

/**
 * Home's view: loading (the home views or the install's default not known yet, or the address being replaced), the
 * one it shows, or none (no home view is registered).
 */
export type HomeShowing =
	| { readonly kind: "loading" }
	| { readonly kind: "view"; readonly entry: HomeEntry }
	| { readonly kind: "none" };

/** What renders a target: a view with its piece, an app view run by the base's app route, the Settings face, or none. */
export type PageContent =
	| { readonly of: "view"; readonly shown: Shown; readonly piece: readonly string[] }
	| { readonly of: "app"; readonly entry: WorkspaceEntry; readonly run: Extract<AppReading, { readonly kind: "run" }> }
	| { readonly of: "settings" }
	| { readonly of: "none" };

/** What the page shows for its address, the address replaced in place where it doesn't name its screen. */
export function usePageView(): PageShown {
	const route = useRoute();
	const pages = useRegistry(WorkspacePages);
	const target = route.kind === "target" ? route.target : undefined;
	const asked = route.kind === "target" && route.face.kind === "view" ? route.face.view : undefined;
	const piece = route.kind === "target" ? route.piece : [];
	const isApp = target?.kind === "workspace" && isAppView(pages, asked);
	const app = useAppReading(
		isApp ? asked : undefined,
		isApp ? { kind: "page", workspace: target.workspace } : undefined,
		piece,
	);
	// The Settings face is gated on the order's facts as a view is (a target denied to this reader is denied in either
	// face). Until the workspace kinds' pages are known, whether `asked` is an app view isn't: nothing is held meanwhile
	// (a guest of an app's opened workspace never holds the app's workspace).
	const ordered =
		route.kind === "target" && (route.face.kind === "settings" || (pages !== undefined && !isApp))
			? target
			: undefined;
	const pick = useViewOrder(ordered, { where: "page", asked });
	const homePick = useViewOrder(route.kind === "home" ? HOME : undefined, {
		where: "page",
		asked: route.kind === "home" ? route.view : undefined,
	});
	const decided =
		route.kind === "home"
			? fromHome(route, homePick)
			: decide(route, pages === undefined, isApp, app.reading, app.entry, pick);
	const to = decided.kind === "replace" ? decided.path : undefined;
	useEffect(() => {
		if (to !== undefined && to !== location.pathname + location.search) redirect(to);
	}, [to]);
	if (decided.kind === "shown") return decided.shown;
	if (route.kind === "home") return { kind: "home", area: "main", home: HOME_LOADING, piece: route.piece };
	return target === undefined ? UNKNOWN : { kind: "loading", target };
}

const HOME_LOADING = { kind: "loading" } as const;

const HOME = { kind: "home" } as const;

const UNKNOWN = { kind: "unknown" } as const;

/** What the page decided: show it, replace the address, or wait. */
type Decided =
	| { readonly kind: "shown"; readonly shown: PageShown }
	| { readonly kind: "replace"; readonly path: string }
	| { readonly kind: "wait" };

const NO_HOME_VIEW = { kind: "none" } as const;

/**
 * Home's page: the home view the order picked, the address replaced unless its `?view=` names it (the piece kept: the
 * view's own parse falls back from one it can't read); none registered, home with none and the address as it is.
 */
function fromHome(route: Extract<Route, { readonly kind: "home" }>, pick: ViewPick<HomeShown>): Decided {
	switch (pick.kind) {
		case "loading":
			return WAIT;
		case "view": {
			const { entry } = pick.shown;
			if (route.view !== entry.view) return { kind: "replace", path: homePath(route.piece, entry.view) };
			return shown({ kind: "home", area: "main", home: { kind: "view", entry }, piece: route.piece });
		}
		// Home has no Settings face and denies no one: no home view to show.
		case "settings":
		case "denied":
		case "none":
			return shown({ kind: "home", area: "main", home: NO_HOME_VIEW, piece: route.piece });
	}
}

/** The page's decision for a target's `route` from the app reading and the order's pick (see the file's head). */
function decide(
	route: Exclude<Route, { readonly kind: "home" }>,
	pagesLoading: boolean,
	isApp: boolean,
	reading: AppReading,
	entry: WorkspaceEntry | undefined,
	pick: ViewPick,
): Decided {
	if (route.kind === "me" || route.kind === "unknown") return { kind: "shown", shown: route };
	const { target, face, piece } = route;
	// A person's or group's Settings face is no face of theirs: the order decides their view.
	if (face.kind === "settings" && (target.kind === "workspace" || target.kind === "thing")) {
		return settingsFace(target, piece, pick);
	}
	if (pagesLoading) return WAIT;
	if (isApp) return fromApp(target, face, reading, entry);
	return fromPick(target, face, piece, pick);
}

const WAIT = { kind: "wait" } as const;

const SETTINGS = { kind: "settings" } as const;

const NO_FACE = { kind: "none" } as const;

/** A shown page. */
function shown(page: PageShown): Decided {
	return { kind: "shown", shown: page };
}

/**
 * The Settings face of `target` (its `/settings` address, any piece after it replaced away), shown where the order lets
 * this reader see the target at all: denied where it denies (a bare row's face only for a Manage ticks holder).
 */
function settingsFace(target: Target, piece: readonly string[], pick: ViewPick): Decided {
	if (piece.length > 0) return { kind: "replace", path: targetPath(target, SETTINGS) };
	switch (pick.kind) {
		case "loading":
			return WAIT;
		case "denied":
			return shown({ kind: "denied", target });
		// The reader may see the target, whatever view the order would pick: its Settings face.
		case "settings":
		case "none":
		case "view":
			return shown({
				kind: "target",
				target,
				face: SETTINGS,
				owner: target,
				area: "main",
				content: { of: "settings" },
			});
	}
}

/** The page of an app view's address (`target` a workspace, `face` the app view). */
function fromApp(target: Target, face: Face, reading: AppReading, entry: WorkspaceEntry | undefined): Decided {
	switch (reading.kind) {
		case "loading":
		case "hold":
			return WAIT;
		case "denied":
			return shown({ kind: "denied", target });
		case "piece":
			return { kind: "replace", path: targetPath(target, face, reading.piece) };
		case "address":
			return { kind: "replace", path: targetPath(reading.target, reading.face, reading.piece) };
		case "own":
			// A tab's answer: the page reads its own address (an app view's host is the page here).
			return WAIT;
		case "run": {
			if (entry === undefined || face.kind !== "view" || face.view === undefined) return WAIT;
			const owner: Target = reading.open === undefined ? target : { kind: "workspace", workspace: reading.open };
			return shown({
				kind: "target",
				target,
				face: { kind: "view", view: face.view },
				owner,
				area: entry.area,
				content: { of: "app", entry, run: reading },
			});
		}
	}
}

/** The page of the order's pick for `target` with `face` and `piece`: the address replaced unless it names the pick. */
function fromPick(target: Target, face: Face, piece: readonly string[], pick: ViewPick): Decided {
	switch (pick.kind) {
		case "loading":
			return WAIT;
		case "denied":
			return shown({ kind: "denied", target });
		case "settings":
			return { kind: "replace", path: targetPath(target, SETTINGS) };
		case "none":
			return shown({
				kind: "target",
				target,
				face: NO_FACE,
				owner: target,
				area: "main",
				content: { of: "none" },
			});
		case "view": {
			const { entry } = pick.shown;
			if (face.kind !== "view" || face.view !== entry.view) {
				return { kind: "replace", path: targetPath(target, { kind: "view", view: entry.view }, piece) };
			}
			const value = parsePiece(entry.route, piece).value;
			const owner = entry.route?.opens?.(value) ?? target;
			return shown({
				kind: "target",
				target,
				face: { kind: "view", view: entry.view },
				owner,
				area: entry.area,
				content: { of: "view", shown: pick.shown, piece },
			});
		}
	}
}
