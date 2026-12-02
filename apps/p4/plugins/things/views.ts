// The views of workspaces, persons and groups (target §8, §19, §21): all-workspace views (`workspaceView`, on every
// workspace of every workspace kind, Super Admin among them), home views (`homeView`, of which `/` shows one by the
// view order: Super Admin, an app switcher), and the views of persons and groups (`personView`, `groupView`). A workspace kind's own views come with its `workspacePage`
// (`thing-page.ts`), a thing kind's with its `thingPage`. Every view gets its piece of the address through its host as a
// `ViewRoute` over the `RouteShape` it registered (none: no segments of its own). An entry is kept with its route
// erased (`HostedEntry`): the host parses the piece with the entry's own shape and hands the view that shape's value.
// Tokens and data: the base bundle carries this file through `/v1/web`.

import {
	defineRegistry,
	type FacetHost,
	type FacetSelf,
	type MessageData,
	type P4Principal,
	type TableItem,
} from "@earendil-works/p4/v1";
import type { RouteShape, ViewRoute } from "@earendil-works/p4/v1/web";
import type { ComponentType } from "react";
import type { AppShows } from "./app-entries.ts";
import { collect, collectedByKey } from "./collect.ts";

/** What a workspace's view gets: the workspace it shows and its piece of the address. */
export type WorkspaceViewProps<R = undefined> = { readonly workspace: string; readonly route: ViewRoute<R> };

/** What a person's view gets: where the person is seen from, the person, and its piece of the address. */
export type PersonViewProps<R = undefined> = {
	readonly workspace: string;
	readonly person: string;
	readonly route: ViewRoute<R>;
};

/** What a group's view gets: where the group is seen from, the group, and its piece of the address. */
export type GroupViewProps<R = undefined> = {
	readonly workspace: string;
	readonly group: string;
	readonly route: ViewRoute<R>;
};

/** What the home view gets: its piece of the address (home shows no one workspace). */
export type HomeViewProps<R = undefined> = { readonly route: ViewRoute<R> };

/**
 * One view as a plugin registers it, of props `P` and piece `R`: its id (`^[a-z0-9][a-z0-9._-]{0,63}$`, the plugin's
 * short name first, unique among one target's views), its title in the View menu, its component, the shape of its
 * piece (none: no segments), where it sits (`main`, the default, or `page`, the whole page) and whether it may run
 * inside another view (`nests: false`: never, as Super Admin).
 */
export type ViewOf<P, R> = {
	readonly view: string;
	readonly title: MessageData;
	readonly View: ComponentType<P>;
	readonly route?: RouteShape<R>;
	readonly area?: "main" | "page";
	readonly nests?: boolean;
};

/** An all-workspace view (see `ViewOf`). */
export type WorkspaceView<R = undefined> = ViewOf<WorkspaceViewProps<R>, R>;

/** A view as its host keeps it, its piece's type erased: what the view order picks and `HostedView` renders. */
export type HostedEntry<P> = {
	readonly view: string;
	readonly title: MessageData;
	readonly View: ComponentType<P>;
	readonly route: RouteShape<unknown> | undefined;
	readonly area: "main" | "page";
	readonly nests: boolean;
	/** An app view's registry of the workspace kinds it shows (target §20); none for any other view. */
	readonly shows: AppShows | undefined;
};

/** A workspace view as hosts keep it: it gets the workspace and its route (its value of its own shape). */
export type WorkspaceEntry = HostedEntry<WorkspaceViewProps<unknown>>;

/** A person view as hosts keep it. */
export type PersonEntry = HostedEntry<PersonViewProps<unknown>>;

/** A group view as hosts keep it. */
export type GroupEntry = HostedEntry<GroupViewProps<unknown>>;

/** A home view as plugins register it (see `ViewOf`; home is the page's main area and no host's). */
export type HomeView<R = undefined> = {
	readonly view: string;
	readonly title: MessageData;
	readonly View: ComponentType<HomeViewProps<R>>;
	readonly route?: RouteShape<R>;
};

/** A home view as the page keeps it: its id, its title, its component and the shape of its piece. */
export type HomeEntry = {
	readonly view: string;
	readonly title: MessageData;
	readonly View: ComponentType<HomeViewProps<unknown>>;
	readonly route: RouteShape<unknown> | undefined;
};

/** Every all-workspace view by id (the first by plugin name wins an id; a second is reported). */
export const WorkspaceViews = defineRegistry<readonly WorkspaceEntry[], ReadonlyMap<string, TableItem<WorkspaceEntry>>>(
	"things.workspace-views",
	{ version: 1 },
);

/** Every home view by id, in plugin order (the first by plugin name wins an id; a second is reported). */
export const HomeViews = defineRegistry<readonly HomeEntry[], ReadonlyMap<string, TableItem<HomeEntry>>>(
	"things.home-views",
	{ version: 1 },
);

/** Every person view by id, in plugin order (the first by plugin name wins an id; a second is reported). */
export const PersonViews = defineRegistry<readonly PersonEntry[], ReadonlyMap<string, TableItem<PersonEntry>>>(
	"things.person-views",
	{ version: 1 },
);

/** Every group view by id, in plugin order (the first by plugin name wins an id; a second is reported). */
export const GroupViews = defineRegistry<readonly GroupEntry[], ReadonlyMap<string, TableItem<GroupEntry>>>(
	"things.group-views",
	{ version: 1 },
);

/** Registers an all-workspace view: offered on every workspace of every workspace kind, kinds installed later too. */
export function workspaceView<R = undefined>(self: FacetSelf, view: WorkspaceView<R>): void {
	collect(self, WorkspaceViews, [hostedEntry(view, undefined)]);
}

/** Registers a home view: one of the views `/` shows over the person's topmost workspaces, by the view order. */
export function homeView<R = undefined>(self: FacetSelf, home: HomeView<R>): void {
	collect(self, HomeViews, [
		{
			view: home.view,
			title: home.title,
			// The host hands the view only values of its own shape's parse.
			View: home.View as HomeEntry["View"],
			route: home.route as RouteShape<unknown> | undefined,
		},
	]);
}

/** Registers a view of persons (the first is a person's default view). */
export function personView<R = undefined>(self: FacetSelf, view: ViewOf<PersonViewProps<R>, R>): void {
	collect(self, PersonViews, [hostedEntry(view, undefined)]);
}

/** Registers a view of groups (the first is a group's default view). */
export function groupView<R = undefined>(self: FacetSelf, view: ViewOf<GroupViewProps<R>, R>): void {
	collect(self, GroupViews, [hostedEntry(view, undefined)]);
}

/**
 * `view` as hosts keep it: its route's type erased, its defaults filled (`main`, nesting allowed), with the app
 * registry `shows` of an app view.
 */
export function hostedEntry<P extends { readonly route: ViewRoute<R> }, R>(
	view: ViewOf<P, R>,
	shows: AppShows | undefined,
): HostedEntry<WithRoute<P>> {
	return {
		view: view.view,
		title: view.title,
		// The host parses the piece with this entry's own shape, so the view only ever gets values of `R`.
		View: view.View as unknown as ComponentType<WithRoute<P>>,
		route: view.route as RouteShape<unknown> | undefined,
		area: view.area ?? "main",
		nests: view.nests ?? true,
		shows,
	};
}

/** Props `P` with their route's value erased (what a host hands every view of one registry). */
export type WithRoute<P> = Omit<P, "route"> & { readonly route: ViewRoute<unknown> };

/** Serves the view registries of this file on the page (the things plugin's web facet). */
export function serveViewRegistries(host: FacetHost<P4Principal>): void {
	host.serve(WorkspaceViews, { compose: (table, { report }) => collectedByKey(table, (entry) => entry.view, report) });
	host.serve(PersonViews, { compose: (table, { report }) => collectedByKey(table, (entry) => entry.view, report) });
	host.serve(GroupViews, { compose: (table, { report }) => collectedByKey(table, (entry) => entry.view, report) });
	host.serve(HomeViews, { compose: (table, { report }) => collectedByKey(table, (entry) => entry.view, report) });
}
