// Which app draws the main area (target §21, "Which app draws"): a pure function of the address's face, the target's
// path rows and the registered apps, so each step is one test. A target, first match: `?view=`, which means no app;
// `?app=` or `?pick=` naming a registered app; the path's app (the deepest path row, present or inert, whose Opens with
// names a registered app: an app Opens with holds below, a view Opens with is only its workspace's own); else no app
// (the view order decides). An app's root is the top of the run of rows naming it that reaches down to the target (rows
// naming nothing, a view or an unregistered app pass; a row naming another registered app ends it), so a place below
// that also names it keeps the root; an app named only by the address, with no such run, has none. An app no plugin
// registers, in the address or an Opens with, is passed over as if absent; the page host then writes what was picked
// into the address. A move from a page an app draws (a crumb, `openTarget`, an app's own links: `appOfMove`): an app
// picked from the switcher (`?pick=`) stays, every move keeping `?pick=` until another is picked; an app named by
// `?app=` (a place's Opens with, or a move) hands over to the app the target's path picks, else stays. Home: `?app=` or
// `?pick=` naming a registered app, the install's default where registered, the first app by plugin name, else none.
// Data only.

import type { PathRow, WorkspaceId } from "@earendil-works/p4/v1";
import type { AppChoice, Face } from "@earendil-works/p4/v1/web";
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

/** A path row as the pick reads it: its workspace and its Opens with (a `PathRow`, or a level an app holds). */
export type OpensWithRow = Pick<PathRow, "workspace" | "opensWith">;

/** What draws a target's main area: `face` (not its Settings face, which no app draws) over `path` (see the head). */
export function pickApp(
	face: Exclude<Face, { readonly kind: "settings" }>,
	path: readonly OpensWithRow[],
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

/** The app `face` names (`?app=` or `?pick=`), if it names one. */
export function appNamed(face: Face): AppChoice | undefined {
	return face.kind === "app" || face.kind === "pick" ? face : undefined;
}

/**
 * How the address names the app a move goes to, from a page whose app the address names as `from`, at a target whose
 * rows from Pi are `path`. An app picked from the switcher (`?pick=`) stays, the move keeping `?pick=`; an app named by
 * `?app=` (a place's Opens with, or a move) hands over to the app the target's path picks through Opens with, else
 * stays.
 */
export function appOfMove(from: AppChoice, path: readonly OpensWithRow[], apps: RegisteredApps): AppChoice {
	if (from.kind === "pick") return from;
	return { kind: "app", app: pathApp(path, apps)?.app.app ?? from.app };
}

/**
 * What draws home: `asked` (`?app=` or `?pick=`) where registered, the install's default (`null`: none set; `undefined`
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
	path: readonly OpensWithRow[],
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
function namedApp(row: OpensWithRow, apps: RegisteredApps): RegisteredApp | undefined {
	return row.opensWith?.kind === "app" ? apps.byId.get(row.opensWith.app)?.value : undefined;
}
