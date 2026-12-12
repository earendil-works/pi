// Apps (target §20, §21): an app draws the whole main area under the chrome for a path and a focus, its own way.
// `appView(self, { app, title, Icon, View, route?, settings?, listed?, frame? })` registers one; every app is global:
// it draws wherever the address names it (`?app=`) or a place on the path opens with it (its Opens with, holding
// below), and at home as the install's default or the first app (`app-order.ts`); the page
// host hands it `AppProps` (`page-view.tsx`). An app shows what it handles and says so for anything else
// (`AppCannotShow`). Page data only: the server never reads the apps (a page reads `Apps` with `useRegistry`). Tokens
// and data, in the base's page code (`/v1/web`).

import type {
	FacetHost,
	FacetSelf,
	MessageData,
	P4Principal,
	PathRow,
	TableItem,
	ViewId,
	WorkspaceId,
} from "@earendil-works/p4/v1";
import type { AppChoice, RouteShape, Target, ViewRoute } from "@earendil-works/p4/v1/web";
import { type ComponentType, createContext, createElement } from "react";
import { collect, collectedByKey } from "./collect.ts";
import { thingsPlugin } from "./plugin.ts";

/**
 * What an app gets: how the address names it (`choice`: `?app=`; its moves and links to other places name the app
 * `appOfLink` answers from it), its root on the path (the
 * highest workspace of the run of path rows naming it in Opens with that reaches down to the address's workspace;
 * `null` with none, as at home or where only the address names it), the path rows from Pi down to the address's
 * workspace, the focus (`null` at home and at the app's start: the path ending at its root with no thing, person or
 * group), and its own piece of the address (after `-`), as views get theirs.
 */
export type AppProps<R = undefined> = {
	readonly choice: AppChoice;
	readonly root: WorkspaceId | null;
	readonly path: readonly PathRow[];
	readonly focus: Target | null;
	readonly route: ViewRoute<R>;
};

/**
 * An app as a plugin registers it: its id (a view id's characters, the plugin's short name first), its title and icon
 * (the switcher's), its component, its piece's shape (none: no segments of its own), and whether the switcher, the app
 * tiles and Opens with offer it (`listed`, default true; `false`: an app reached another way, which still draws
 * wherever the address or an Opens with already set names it, and is never home's first app).
 */
export type AppView<R = undefined> = {
	readonly app: ViewId;
	readonly title: MessageData;
	readonly Icon: ComponentType;
	readonly View: ComponentType<AppProps<R>>;
	readonly route?: RouteShape<R>;
	/**
	 * The value of its piece that shows the focus's Settings face (a place's or a thing's) in the app. With it, a
	 * Settings face opened while the app draws the page (`openTarget(target, { kind: "settings" })`) shows there, and a
	 * `/settings` address of a target whose path picks the app is replaced by it in place; without it, the base's
	 * Settings face shows with no app.
	 */
	readonly settings?: R;
	readonly listed?: boolean;
	/**
	 * How the page's frame (the top bar with the app switcher and the account, on a phone its bar) goes with the app:
	 * `"own"`, the app draws the page's top bar and the account itself at both widths, and the frame draws none over it
	 * (while the app's view has failed, the frame draws its own in its place); `"app"`, the app decides whether the
	 * frame shows, with `useChrome(visible)` (`/v1/web/chrome`) while it renders, and until its first call the frame
	 * stays hidden (a reader the app keeps in never sees it flash). Without it the frame shows above the app as always.
	 */
	readonly frame?: "own" | "app";
};

/** An app as the page keeps it: its piece's type erased. */
export type RegisteredApp = {
	readonly app: ViewId;
	readonly title: MessageData;
	readonly Icon: ComponentType;
	readonly View: ComponentType<AppProps<unknown>>;
	readonly route: RouteShape<unknown> | undefined;
	/** Its piece showing the focus's Settings face (`AppView.settings` formatted), if it has one. */
	readonly settings: readonly string[] | undefined;
	readonly listed: boolean;
	readonly frame: "own" | "app" | undefined;
};

/**
 * The registered apps, composed once per change of the registry: by id in plugin order (the first by plugin name wins
 * an id; a second is reported), and the first listed one (home's when no default is registered), so the page host's
 * pick is keyed reads.
 */
export type RegisteredApps = {
	readonly byId: ReadonlyMap<string, TableItem<RegisteredApp>>;
	readonly first: RegisteredApp | undefined;
};

/** Every app (see `RegisteredApps`). */
export const Apps = thingsPlugin.registry<readonly RegisteredApp[], RegisteredApps>("apps", { version: 1 });

/** Registers an app. */
export function appView<R = undefined>(self: FacetSelf, app: AppView<R>): void {
	collect(self, Apps, [
		{
			app: app.app,
			title: app.title,
			Icon: app.Icon,
			// The host parses the piece with this entry's own shape, so the app only ever gets values of `R`.
			View: drawnBy(app.View as unknown as ComponentType<AppProps<unknown>>),
			route: app.route as RouteShape<unknown> | undefined,
			settings: app.settings === undefined ? undefined : app.route?.format(app.settings),
			listed: app.listed ?? true,
			frame: app.frame,
		},
	]);
}

/**
 * The app drawing the subtree, its id given to it in the same render it draws (`useDrawingApp` reads it first): the page
 * host's binding comes a commit later. An id, so a move inside the app keeps the value. `undefined` outside an app.
 */
export const DrawingApp = createContext<ViewId | undefined>(undefined);

/** `View`, its subtree told the app drawing it (`DrawingApp`); made once per registration, so it never remounts. */
function drawnBy(View: ComponentType<AppProps<unknown>>): ComponentType<AppProps<unknown>> {
	return function Drawn(props: AppProps<unknown>) {
		return createElement(DrawingApp.Provider, { value: props.choice.app }, createElement(View, props));
	};
}

/** Serves `Apps` on the page (the things layer's web facet). */
export function serveApps(host: FacetHost<P4Principal>): void {
	host.serve(Apps, {
		compose: (table, { report }) => {
			const byId = collectedByKey(table, (entry) => entry.app, report);
			return { byId, first: [...byId.values()].find(({ value }) => value.listed)?.value };
		},
	});
}
