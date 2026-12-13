// Which app draws the main area (target §21, "Which app draws"): a pure function of the address's face, the target's
// path rows and the registered apps, so each step is one test. A target, first match: `?view=`, which means no app;
// `?app=` naming a registered app; the path's app (the deepest path row, present or inert, whose Opens with names a
// registered app: an app Opens with holds below, a view Opens with is only its workspace's own); else no app (the view
// order decides). An app's root is the top of the run of rows naming it that reaches down to the target (rows naming
// nothing, a view or an unregistered app pass; a row naming another registered app ends it), so a place below that
// also names it keeps the root; an app named only by the address, with no such run, has none. An app no plugin
// registers, in the address or an Opens with, is passed over as if absent; the page host then writes what was picked
// into the address. A link or a move to a target from a page an app draws goes, on arrival (`arrivalOf`), to the app a
// workspace's own Opens with names, else stays in the app (`appOfLink`: a thing, a person, a group stay too; a Settings
// face stays where the app declares its Settings piece; a piece is the app's own); with no app drawing, it names none.
// Home: `?app=` naming a registered app, the install's default where registered, the first app by plugin name, else
// none. Data only.

import type { OpensWith, PathRow, WorkspaceId } from "@earendil-works/p4/v1";
import type { AppChoice, Face, RouteOf, Target } from "../api/v1/web/route.ts";
import type { RegisteredApp, RegisteredApps } from "./apps.ts";

/**
 * What draws: loading (the apps, or at home the install's default, not known yet), an app with its root on the path
 * (the top of the run of rows naming it in Opens with; `null`: no such run reaches the target) and the registered apps
 * it was picked from, or no app.
 */
export type AppPick =
	| { readonly kind: "loading" }
	| {
			readonly kind: "app";
			readonly app: RegisteredApp;
			readonly root: WorkspaceId | null;
			readonly apps: RegisteredApps;
	  }
	| { readonly kind: "none" };

/** What draws a target's main area: `face` (not its Settings face, which no app draws) over `path` (see the head). */
export function pickApp(
	face: Exclude<Face, { readonly kind: "settings" }>,
	path: readonly PathRow[],
	apps: RegisteredApps | undefined,
): AppPick {
	if (apps === undefined) return LOADING;
	if (face.kind === "view") return NONE;
	const onPath = pathApp(path, apps);
	const named = appNamed(face);
	const asked = named === undefined ? undefined : apps.byId.get(named.app)?.value;
	if (asked !== undefined) return { kind: "app", app: asked, root: onPath?.app === asked ? onPath.root : null, apps };
	return onPath === undefined ? NONE : { kind: "app", ...onPath, apps };
}

/** The app `face` names (`?app=`), if it names one. */
export function appNamed(face: Face): AppChoice | undefined {
	return face.kind === "app" ? face : undefined;
}

/**
 * How the address names the app a move or a link to `target` goes to from a page the app `from` draws: a workspace
 * whose own Opens with (`own`) names a registered app opens in that app; anything else (a workspace without one, a
 * thing, a person, a group: only workspaces open with an app) stays in `from`, which shows it as it chooses.
 */
export function appOfLink(from: AppChoice, target: Target, own: OpensWith, apps: RegisteredApps): AppChoice {
	if (target.kind !== "workspace") return from;
	const app = own?.kind === "app" ? apps.byId.get(own.app)?.value : undefined;
	return app === undefined ? from : { kind: "app", app: app.id };
}

/**
 * The full address's route an arrival address `at` resolves to (target §21, "The address"), once its target's path
 * rows `rows` are in (Pi down to the target's workspace, as `Locate` answers them for this reader), among `apps`:
 * - `?from=` with no face: the app `appOfLink` names from it (a workspace's own Opens with's app, else `from`); a
 *   `from` no plugin registers names none, so the page resolves it by the target's defaults;
 * - `?from=` with the Settings face: `from`'s declared Settings piece, in `from`; else the generic Settings face;
 * - `?app=` naming a registered app: that app with the piece; one no plugin registers: none, its piece dropped (an
 *   app's piece is no other's);
 * - `?view=`, the Settings face alone, or nothing named: as named, with the piece.
 */
export function arrivalOf(at: RouteOf<"at">, rows: readonly PathRow[], apps: RegisteredApps): RouteOf<"target"> {
	const { target, face, from, piece } = at;
	const path = rows.map(({ workspace }) => workspace);
	const resolved = (face: Face, piece: readonly string[]): RouteOf<"target"> => ({
		kind: "target",
		path,
		target,
		face,
		piece,
		stray: false,
	});
	const fromApp = from === undefined ? undefined : apps.byId.get(from)?.value;
	switch (face.kind) {
		case "settings":
			return fromApp?.settingsPiece === undefined
				? resolved(face, NO_PIECE)
				: resolved({ kind: "app", app: fromApp.id }, fromApp.settingsPiece);
		case "app":
			return apps.byId.get(face.app) === undefined ? resolved(NONE, NO_PIECE) : resolved(face, piece);
		case "view":
			return resolved(face, piece);
		case "none":
			if (fromApp === undefined) return resolved(face, piece);
			// The path's last row is the target's workspace's own (read for a workspace only).
			return resolved(appOfLink({ kind: "app", app: fromApp.id }, target, rows.at(-1)!.opensWith, apps), piece);
	}
}

const NO_PIECE: readonly string[] = [];

/**
 * What draws home: `asked` (`?app=`) where registered, the install's default (`null`: none set; `undefined`
 * while it loads) where registered, the first app by plugin name, else none. Home has no path: every app's root is
 * none.
 */
export function pickHomeApp(
	asked: string | undefined,
	installDefault: string | null | undefined,
	apps: RegisteredApps | undefined,
): AppPick {
	if (apps === undefined) return LOADING;
	const byId = (id: string | null | undefined) =>
		id === null || id === undefined ? undefined : apps.byId.get(id)?.value;
	const named = byId(asked);
	if (named !== undefined) return { kind: "app", app: named, root: null, apps };
	if (installDefault === undefined) return LOADING;
	const app = byId(installDefault) ?? apps.first;
	return app === undefined ? NONE : { kind: "app", app, root: null, apps };
}

const LOADING = { kind: "loading" } as const;

const NONE = { kind: "none" } as const;

/**
 * The path's app: the deepest row whose Opens with names a registered app, with its root, the top of the run of rows
 * naming it going up from there (rows naming nothing, a view or an unregistered app pass; a row naming another
 * registered app ends it); none where no row names one.
 */
function pathApp(
	path: readonly PathRow[],
	apps: RegisteredApps,
): { readonly app: RegisteredApp; readonly root: WorkspaceId } | undefined {
	let found: { app: RegisteredApp; root: WorkspaceId } | undefined;
	for (let at = path.length - 1; at >= 0; at--) {
		const named = namedApp(path[at]!, apps);
		if (named === undefined) continue;
		if (found !== undefined && named !== found.app) break;
		found = { app: named, root: path[at]!.workspace };
	}
	return found;
}

/** The registered app `row`'s Opens with names, if any. */
function namedApp(row: PathRow, apps: RegisteredApps): RegisteredApp | undefined {
	return row.opensWith?.kind === "app" ? apps.byId.get(row.opensWith.app)?.value : undefined;
}
