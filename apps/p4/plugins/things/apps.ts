// Apps (target §20, §21): an app draws the whole main area under the chrome for a path and a focus, its own way.
// `appView(self, { app, title, Icon, View, root?, route? })` registers one: anchored to a workspace kind (`root:
// Coding`: it applies wherever a workspace of that kind is on the address's path) or global (no root: Super Admin,
// home). Which app draws is the address's (`?app=`, else the path's nearest app: a workspace whose Opens with names it,
// holding below, or whose kind roots it; else at home the install's default or the first global app: `app-order.ts`); the page host hands it `AppProps` (`page-view.tsx`). Page data
// only: the server never reads which kind roots which app (a page reads `Apps` with `useRegistry`). Tokens and data:
// the base bundle carries this file through `/v1/web`.

import type {
	FacetHost,
	FacetSelf,
	KindName,
	MessageData,
	P4Principal,
	PathRow,
	TableItem,
	ViewId,
	WorkspaceId,
} from "@earendil-works/p4/v1";
import type { RouteShape, Target, ViewRoute } from "@earendil-works/p4/v1/web";
import type { ComponentType } from "react";
import { collect, collectedByKey } from "./collect.ts";
import { thingsPlugin } from "./plugin.ts";
import type { WorkspaceKind } from "./workspace.ts";

/**
 * What an app gets: its root on the path (the nearest workspace of its root kind, or for an app picked by an Opens with
 * the highest workspace of the run naming it; `null` with neither, a global app named only by `?app=` or an anchored
 * app whose root isn't on the path, which draws its own empty state), the path rows from Pi down to the
 * address's workspace, the focus (`null` at home and at the app's start: the path ending at its root with no thing,
 * person or group), and its own piece of the address (after `-`), as views get theirs.
 */
export type AppProps<R = undefined> = {
	readonly root: WorkspaceId | null;
	readonly path: readonly PathRow[];
	readonly focus: Target | null;
	readonly route: ViewRoute<R>;
};

/**
 * An app as a plugin registers it: its id (a view id's characters, the plugin's short name first), its title and icon
 * (the switcher's), its component, the workspace kind that anchors it (none: a global app), and its piece's shape
 * (none: no segments of its own).
 */
export type AppView<R = undefined> = {
	readonly app: ViewId;
	readonly title: MessageData;
	readonly Icon: ComponentType;
	readonly View: ComponentType<AppProps<R>>;
	readonly root?: Pick<WorkspaceKind, "name">;
	readonly route?: RouteShape<R>;
	/**
	 * `"own"`: on a phone the app draws the one bar itself, with the chrome's `ChromeMenu` in it, and the chrome draws
	 * none; a desktop keeps the chrome's bar.
	 */
	readonly phoneBar?: "own";
};

/** An app as the page keeps it: its piece's type erased, its root as the workspace kind's name. */
export type RegisteredApp = {
	readonly app: ViewId;
	readonly title: MessageData;
	readonly Icon: ComponentType;
	readonly View: ComponentType<AppProps<unknown>>;
	readonly root: KindName | undefined;
	readonly route: RouteShape<unknown> | undefined;
	readonly phoneBar: "own" | undefined;
};

/**
 * The registered apps, composed once per change of the registry: by id in plugin order (the first by plugin name wins
 * an id; a second is reported), the first anchored app of each root kind, and the first global app, so the page host's
 * pick is keyed reads.
 */
export type RegisteredApps = {
	readonly byId: ReadonlyMap<string, TableItem<RegisteredApp>>;
	readonly byRoot: ReadonlyMap<KindName, RegisteredApp>;
	readonly firstGlobal: RegisteredApp | undefined;
};

/** Every app (see `RegisteredApps`). */
export const Apps = thingsPlugin.registry<readonly RegisteredApp[], RegisteredApps>("apps", { version: 1 });

/** Registers an app: anchored to `root`'s workspace kind, or global without it. */
export function appView<R = undefined>(self: FacetSelf, app: AppView<R>): void {
	collect(self, Apps, [
		{
			app: app.app,
			title: app.title,
			Icon: app.Icon,
			// The host parses the piece with this entry's own shape, so the app only ever gets values of `R`.
			View: app.View as unknown as ComponentType<AppProps<unknown>>,
			root: app.root?.name,
			route: app.route as RouteShape<unknown> | undefined,
			phoneBar: app.phoneBar,
		},
	]);
}

/** Serves `Apps` on the page (the things plugin's web facet). */
export function serveApps(host: FacetHost<P4Principal>): void {
	host.serve(Apps, {
		compose: (table, { report }) => {
			const byId = collectedByKey(table, (entry) => entry.app, report);
			const byRoot = new Map<KindName, RegisteredApp>();
			let firstGlobal: RegisteredApp | undefined;
			for (const { value } of byId.values()) {
				if (value.root === undefined) firstGlobal ??= value;
				else if (!byRoot.has(value.root)) byRoot.set(value.root, value);
			}
			return { byId, byRoot, firstGlobal };
		},
	});
}
