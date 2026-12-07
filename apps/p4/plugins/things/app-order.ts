// Which app draws the main area (target §21, "Which app draws"): a pure function of the address's face, the target's
// path rows and the registered apps, so each step is one test. A target, first match: `?app=` naming a registered app
// (its root the nearest path row of its root kind or naming it in Opens with, else none: the app draws its own empty
// state or roots itself); `?view=`, which means no app; the path's nearest app (the deepest path row, present or inert,
// whose Opens with names a registered app or whose workspace kind roots one; on one row an Opens with naming an app wins
// over its kind's anchoring; an app Opens with holds below, a view Opens with is only its workspace's own); else no app
// (the view order decides). An app picked by an Opens with is rooted at the highest row of the run naming it (rows
// naming nothing or a view pass, a row naming another app ends it), so a place below that also names it keeps the
// root. Home: `?app=` naming a registered app, the install's default where registered, the first global app by plugin
// name, else none. An unregistered app, in `?app=` or an Opens with, is passed over as if absent; the page host then
// writes what was picked into the address. Data only.

import type { PathRow, WorkspaceId } from "@earendil-works/p4/v1";
import type { Face } from "@earendil-works/p4/v1/web";
import type { RegisteredApp, RegisteredApps } from "./apps.ts";

/**
 * What draws: loading (the apps, or at home the install's default, not known yet), an app with its root on the path
 * (the row of its root kind, or the top of the run of rows naming it in Opens with; `null`: none of either on the
 * path, a global app named only by `?app=`), or no app.
 */
export type AppPick =
	| { readonly kind: "loading" }
	| { readonly kind: "app"; readonly app: RegisteredApp; readonly root: WorkspaceId | null }
	| { readonly kind: "none" };

/** What draws a target's main area: `face` (not its Settings face, which no app draws) over `path` (see the head). */
export function pickApp(
	face: Exclude<Face, { readonly kind: "settings" }>,
	path: readonly PathRow[],
	apps: RegisteredApps | undefined,
): AppPick {
	if (apps === undefined) return LOADING;
	if (face.kind === "view") return NONE;
	const asked = face.kind === "app" ? apps.byId.get(face.app)?.value : undefined;
	if (asked !== undefined) return { kind: "app", app: asked, root: rootOf(asked, path) };
	for (let at = path.length - 1; at >= 0; at--) {
		const row = path[at]!;
		const named = namedApp(row, apps);
		if (named !== undefined) return { kind: "app", app: named, root: runTop(path, at, named) };
		const anchored = apps.byRoot.get(row.kind);
		if (anchored !== undefined) return { kind: "app", app: anchored, root: row.workspace };
	}
	return NONE;
}

/**
 * What draws home: `asked` (`?app=`) where registered, the install's default (`null`: none set; `undefined` while it
 * loads) where registered, the first global app by plugin name, else none. Home has no path: every app's root is none.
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
	const app = byId(installDefault) ?? apps.firstGlobal;
	return app === undefined ? NONE : { kind: "app", app, root: null };
}

/**
 * Whether a move inside `app` to a target at `path` (its rows from Pi down to its workspace) stays in the app (keeps
 * `?app=`): a global app draws everywhere; an anchored one only where the path has a workspace of its root kind (at or
 * below a root of it), or a row whose Opens with names it (it holds below). Above it the move names no choice, so the
 * page host picks what draws there: the same rule for a crumb, `openTarget` and a followed move.
 */
export function keepsApp(app: RegisteredApp, path: readonly Pick<PathRow, "kind" | "opensWith">[]): boolean {
	return app.root === undefined || path.some((row) => row.kind === app.root || names(row, app));
}

const LOADING = { kind: "loading" } as const;

const NONE = { kind: "none" } as const;

/** The registered app `row`'s Opens with names, if any. */
function namedApp(row: PathRow, apps: RegisteredApps): RegisteredApp | undefined {
	return row.opensWith?.kind === "app" ? apps.byId.get(row.opensWith.app)?.value : undefined;
}

/** Whether `row`'s Opens with names `app`. */
function names(row: Pick<PathRow, "opensWith">, app: RegisteredApp): boolean {
	return row.opensWith?.kind === "app" && row.opensWith.app === app.app;
}

/**
 * The root of `app` picked by the Opens with at `path[at]`: the highest row of the run naming it, going up from `at`
 * (rows naming nothing or a view pass; a row naming another app, registered or not, ends the run).
 */
function runTop(path: readonly PathRow[], at: number, app: RegisteredApp): WorkspaceId {
	let top = at;
	for (let above = at - 1; above >= 0; above--) {
		const { opensWith } = path[above]!;
		if (opensWith?.kind !== "app") continue;
		if (opensWith.app !== app.app) break;
		top = above;
	}
	return path[top]!.workspace;
}

/**
 * `?app=`'s root: the nearest row of `path` of its root kind, or the top of the nearest run naming it in Opens with,
 * whichever is deeper; `null` with neither (a global app named only by the address, or nothing of it on the path).
 */
function rootOf(app: RegisteredApp, path: readonly PathRow[]): WorkspaceId | null {
	for (let at = path.length - 1; at >= 0; at--) {
		const row = path[at]!;
		if (names(row, app)) return runTop(path, at, app);
		if (app.root !== undefined && row.kind === app.root) return row.workspace;
	}
	return null;
}
