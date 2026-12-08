// Which app draws the main area (target §21, "Which app draws"): a pure function of the address's face, the target's
// path rows and the registered apps, so each step is one test. A target, first match: `?view=`, which means no app;
// `?app=` naming a registered app; the path's app (the deepest path row, present or inert, whose Opens with names a
// registered app: an app Opens with holds below, a view Opens with is only its workspace's own); else no app (the view
// order decides). An app's root is the top of the run of rows naming it that reaches down to the target (rows naming
// nothing, a view or an unregistered app pass; a row naming another registered app ends it), so a place below that also
// names it keeps the root; an app named only by `?app=`, with no such run, has none. An app no plugin registers, in
// `?app=` or an Opens with, is passed over as if absent; the page host then writes what was picked into the address. A
// move from a page an app draws (a crumb, `openTarget`, an app's own links: `appOfMove`): an app picked from the
// switcher (no root) stays until another is picked; an app a place opens with hands over to the app the target's path
// picks, else stays. Home: `?app=` naming a registered app, the install's default where registered, the first app by
// plugin name, else none. Data only.

import type { PathRow, WorkspaceId } from "@earendil-works/p4/v1";
import type { Face } from "@earendil-works/p4/v1/web";
import type { RegisteredApp, RegisteredApps } from "./apps.ts";

/**
 * What draws: loading (the apps, or at home the install's default, not known yet), an app with its root on the path
 * (the top of the run of rows naming it in Opens with; `null`: no such run reaches the target), or no app.
 */
export type AppPick =
	| { readonly kind: "loading" }
	| { readonly kind: "app"; readonly app: RegisteredApp; readonly root: WorkspaceId | null }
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
	const asked = face.kind === "app" ? apps.byId.get(face.app)?.value : undefined;
	if (asked !== undefined) return { kind: "app", app: asked, root: onPath?.app === asked ? onPath.root : null };
	return onPath === undefined ? NONE : { kind: "app", ...onPath };
}

/**
 * The app a move from a page `from` draws, rooted at `root` (its `AppProps.root`), goes to, at a target whose rows from
 * Pi are `path`. An app picked from the switcher (no root: no run on the path names it) stays until another is picked;
 * an app a place opens with (a root) hands over to the app the target's path picks through Opens with, else stays.
 */
export function appOfMove(
	from: RegisteredApp,
	root: WorkspaceId | null,
	path: readonly OpensWithRow[],
	apps: RegisteredApps,
): RegisteredApp {
	if (root === null) return from;
	return pathApp(path, apps)?.app ?? from;
}

/**
 * What draws home: `asked` (`?app=`) where registered, the install's default (`null`: none set; `undefined` while it
 * loads) where registered, the first app by plugin name, else none. Home has no path: every app's root is none.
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
	if (named !== undefined) return { kind: "app", app: named, root: null };
	if (installDefault === undefined) return LOADING;
	const app = byId(installDefault) ?? apps.first;
	return app === undefined ? NONE : { kind: "app", app, root: null };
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
	let found: RegisteredApp | undefined;
	let top: WorkspaceId | undefined;
	for (let at = path.length - 1; at >= 0; at--) {
		const named = namedApp(path[at]!, apps);
		if (named === undefined) continue;
		if (found === undefined) found = named;
		else if (named !== found) break;
		top = path[at]!.workspace;
	}
	return found === undefined || top === undefined ? undefined : { app: found, root: top };
}

/** The registered app `row`'s Opens with names, if any. */
function namedApp(row: OpensWithRow, apps: RegisteredApps): RegisteredApp | undefined {
	return row.opensWith?.kind === "app" ? apps.byId.get(row.opensWith.app)?.value : undefined;
}
