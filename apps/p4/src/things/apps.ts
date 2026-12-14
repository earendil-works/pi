// Apps (target §20, §21): an app draws the whole main area under the chrome for a path and a focus, its own way.
// `appView(self, { id, title, icon, component, route?, settingsPiece?, listed?, frame? })` registers one; every app is global:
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
import type { RouteShape, Target, ViewRoute } from "@earendil-works/p4/v1/web";
import { type ComponentType, createContext, createElement } from "react";
import type { AnyRouteShape, ErasedRoute } from "../api/v1/web/route.ts";
import { collect, collectedByKey } from "./collect.ts";
import { thingsPlugin } from "./plugin.ts";

/**
 * What an app gets: its root on the path (the highest workspace of the run of path rows naming it in Opens with that
 * reaches down to the address's workspace; `null` with none, as at home or where only the address names it), the path
 * rows from Pi down to the address's workspace, the focus (`null` at home and at the app's start: the path ending at
 * its root with no thing, person or group), and its own piece of the address (after `-`), as views get theirs. Which
 * app it is, the app knows (its own id); its subtree reads it with `useDrawingApp`.
 */
export type AppProps<R = undefined> = {
	readonly root: WorkspaceId | null;
	readonly path: readonly PathRow[];
	readonly focus: Target | null;
	readonly route: ViewRoute<R>;
};

/**
 * An app as a plugin registers it: its id (a view id's characters, the plugin's short name first), its title and icon
 * (the switcher's), its component, its piece's shape (none: no segments of its own, and a component given no piece's
 * value: an app without `route` can't claim one), and whether the switcher, the app
 * tiles and Opens with offer it (`listed`, default true; `false`: an app reached another way, which still draws
 * wherever the address or an Opens with already set names it, and is never home's first app).
 */
export type AppView<R = undefined> = (
	| {
			readonly component: ComponentType<AppProps<undefined>>;
			readonly route?: undefined;
			readonly settingsPiece?: never;
	  }
	| {
			readonly component: ComponentType<AppProps<R>>;
			readonly route: RouteShape<R>;
			/**
			 * The value of its piece that shows the focus's Settings face (a place's or a thing's) in the app. With it, a
			 * Settings face a link or a move made in the app asks (`useLinks()`'s `{ kind: "settings" }`) shows there;
			 * without it, the base's Settings face shows with no app (as `/settings` always does).
			 */
			readonly settingsPiece?: R;
	  }
) & {
	readonly id: ViewId;
	readonly title: MessageData;
	readonly icon: ComponentType;
	readonly listed?: boolean;
	/**
	 * How the page's frame (the title bar with the app switcher and the account) goes with the app: `"own"`, the app
	 * places the switcher, the statuses and the account itself at both widths, and the chrome adds none of its own
	 * (while the app's view has failed, the chrome puts its own back); `"app"`, the app decides whether the
	 * frame shows, with `useChrome(visible)` (`/v1/web/chrome`) while it renders, and until its first call the frame
	 * stays hidden (a reader the app keeps in never sees it flash). Without it the frame shows above the app as always.
	 */
	readonly frame?: "own" | "app";
};

/** What the page hands a registered app: `AppProps` with its route erased (`ErasedRoute`), as its shape is. */
export type RegisteredAppProps = Omit<AppProps, "route"> & { readonly route: ErasedRoute };

/** An app as the page keeps it: its piece's type erased. */
export type RegisteredApp = {
	readonly id: ViewId;
	readonly title: MessageData;
	readonly icon: ComponentType;
	readonly component: ComponentType<RegisteredAppProps>;
	readonly route: AnyRouteShape | undefined;
	/** Its piece showing the focus's Settings face (`AppView.settingsPiece` formatted), if it has one. */
	readonly settingsPiece: readonly string[] | undefined;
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
			id: app.id,
			title: app.title,
			icon: app.icon,
			// The host parses the piece with this entry's own shape, so the app only ever gets values of `R`, and sends what
			// the same shape formats: its route is the erased one's `ViewRoute<R>`.
			component: drawnBy(app.id, app.component as ComponentType<AppProps<R>> as ComponentType<RegisteredAppProps>),
			route: app.route,
			settingsPiece: app.settingsPiece === undefined ? undefined : app.route?.format(app.settingsPiece),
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

/** `View`, its subtree told it is app `id` (`DrawingApp`); made once per registration, so it never remounts. */
function drawnBy(id: ViewId, View: ComponentType<RegisteredAppProps>): ComponentType<RegisteredAppProps> {
	return function Drawn(props: RegisteredAppProps) {
		return createElement(DrawingApp.Provider, { value: id }, createElement(View, props));
	};
}

/** Serves `Apps` on the page (the things layer's web facet). */
export function serveApps(host: FacetHost<P4Principal>): void {
	host.serve(Apps, {
		compose: (table, { report }) => {
			const byId = collectedByKey(table, (entry) => entry.id, report);
			return { byId, first: [...byId.values()].find(({ value }) => value.listed)?.value };
		},
	});
}
