// Which app draws the main area (target §21, "Which app draws"): a pure function of the address's face, the target's
// path rows and the registered apps, so each step is one test. A target, first match: `?app=` naming a registered app
// (its root the nearest path row of its root kind, else none: the app draws its own empty state); `?view=`, which
// means no app; the path's nearest anchored app (the deepest path row, present or inert, whose workspace kind roots an
// app, the first such app by plugin name); else no app (the view order decides). Home: `?app=` naming a registered app,
// the install's default where registered, the first global app by plugin name, else none. An unregistered `?app=` is
// passed over as if absent; the page host then writes what was picked into the address. Data only.

import type { PathRow, WorkspaceId } from "@earendil-works/p4/v1";
import type { Face } from "@earendil-works/p4/v1/web";
import type { RegisteredApp, RegisteredApps } from "./apps.ts";

/**
 * What draws: loading (the apps, or at home the install's default, not known yet), an app with its root on the path
 * (`null`: global, or its root kind isn't on the path), or no app.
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
 * below a root of it). Above it the move names no choice, so the page host picks what draws there: the same rule for a
 * crumb, `openTarget` and a followed move.
 */
export function keepsApp(app: RegisteredApp, path: readonly Pick<PathRow, "kind">[]): boolean {
	return app.root === undefined || path.some(({ kind }) => kind === app.root);
}

const LOADING = { kind: "loading" } as const;

const NONE = { kind: "none" } as const;

/** The nearest row of `path` of `app`'s root kind (the deepest), `null` for a global app or none on the path. */
function rootOf(app: RegisteredApp, path: readonly PathRow[]): WorkspaceId | null {
	if (app.root === undefined) return null;
	for (let at = path.length - 1; at >= 0; at--) if (path[at]!.kind === app.root) return path[at]!.workspace;
	return null;
}
