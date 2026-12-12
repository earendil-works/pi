// Which app draws the main area (target §21, "Which app draws"): a pure function of the address's face, the target's
// path rows and the registered apps, so each step is one test. A target, first match: `?view=`, which means no app;
// `?app=` naming a registered app; the path's app (the deepest path row, present or inert, whose Opens with names a
// registered app: an app Opens with holds below, a view Opens with is only its workspace's own); else no app (the view
// order decides). An app's root is the top of the run of rows naming it that reaches down to the target (rows naming
// nothing, a view or an unregistered app pass; a row naming another registered app ends it), so a place below that
// also names it keeps the root; an app named only by the address, with no such run, has none. An app no plugin
// registers, in the address or an Opens with, is passed over as if absent; the page host then writes what was picked
// into the address. A move or a link to a target from a page an app draws (`openTarget`, an app's links: `appOfLink`,
// the link's address `linkAddressOf`) goes to the app a workspace's own Opens with names, else stays in the app (a
// thing, a person, a group, a Settings face, and a link carrying the drawing app's piece, stay too); with no app
// drawing, it names none. Home: `?app=` naming a registered app, the install's default where registered, the first app
// by plugin name, else none. Data and addresses only.

import type { OpensWith, PathRow, WorkspaceId } from "@earendil-works/p4/v1";
import { type AppChoice, type Face, type Target, targetPath } from "@earendil-works/p4/v1/web";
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
	return app === undefined ? from : { kind: "app", app: app.app };
}

/**
 * A link from rows the caller holds: its target, the path from Pi down to `target.workspace`, the workspace's own Opens
 * with (`null`: none; `undefined`: not in yet, so no link: one given before could name the wrong app; not read for a
 * thing, a person or a group), and the drawing app's piece, if any.
 */
export type AppLinkTo = {
	readonly target: Target;
	readonly path: readonly WorkspaceId[];
	readonly opensWith: OpensWith | undefined;
	readonly piece?: readonly string[];
};

/**
 * The address of the link `to` from a page the app `from` draws (`undefined`: none), among `apps` (`undefined` while
 * the registry loads): a link carrying a piece stays in `from` (the piece is its own); else the app `appOfLink` names.
 * With no app drawing, the address names none: the page then resolves it (an app Opens with on the path, the target's
 * own first, or the view order). `undefined` while the apps, or a workspace's own Opens with, aren't in.
 */
export function linkAddressOf(
	to: AppLinkTo,
	from: AppChoice | undefined,
	apps: RegisteredApps | undefined,
): string | undefined {
	const { target, path, opensWith, piece = NO_PIECE } = to;
	if (piece.length > 0) return targetPath(path, target, from ?? NONE, piece);
	if (from === undefined) return targetPath(path, target, NONE);
	if (apps === undefined || (target.kind === "workspace" && opensWith === undefined)) return undefined;
	return targetPath(path, target, appOfLink(from, target, opensWith ?? null, apps));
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
