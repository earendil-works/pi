// The views of workspaces, persons and groups (target §8, §19, §21): all-workspace views (`workspaceView`, on every
// workspace of every workspace kind, kinds installed later too, or with `kinds` on those workspace kinds only: a view
// on other plugins' workspace kinds), and the views of persons and groups (`personView`, `groupView`). A workspace
// kind's own views come with its `workspacePage` (`thing-page.ts`), a thing kind's with its `thingPage`; apps, which
// draw the whole main area for a path, with `appView` (`apps.ts`).
// Every view gets its piece of the address through its host as a `ViewRoute` over the `RouteShape` it registered (none:
// no segments of its own). An entry is kept with its route erased (`HostedEntry`): the host parses the piece with the
// entry's own shape and hands the view that shape's value. Tokens and data: the base bundle carries this file through
// `/v1/web`.

import type {
	FacetHost,
	FacetSelf,
	GroupId,
	KindName,
	MessageData,
	P4Principal,
	PersonId,
	TableItem,
	ViewId,
	WorkspaceId,
} from "@earendil-works/p4/v1";
import type { RouteShape, ViewRoute } from "@earendil-works/p4/v1/web";
import type { ComponentType } from "react";
import { collect, collectedByKey } from "./collect.ts";
import { thingsPlugin } from "./plugin.ts";
import type { WorkspaceKind } from "./workspace.ts";

/** What a workspace's view gets: the workspace it shows and its piece of the address. */
export type WorkspaceViewProps<R = undefined> = { readonly workspace: WorkspaceId; readonly route: ViewRoute<R> };

/** What a person's view gets: where the person is seen from, the person, and its piece of the address. */
export type PersonViewProps<R = undefined> = {
	readonly workspace: WorkspaceId;
	readonly person: PersonId;
	readonly route: ViewRoute<R>;
};

/** What a group's view gets: where the group is seen from, the group, and its piece of the address. */
export type GroupViewProps<R = undefined> = {
	readonly workspace: WorkspaceId;
	readonly group: GroupId;
	readonly route: ViewRoute<R>;
};

/**
 * One view as a plugin registers it, of props `P` and piece `R`: its id (`<plugin>.<short>`, dot-separated kebab-case
 * parts, at most 256 characters: `VIEW_ID_PATTERN`; unique among one target's views), its title in the View menu, its
 * component, the shape of its piece (none: no segments), where it sits (`main`, the default, or `page`, the whole
 * page) and whether it may run inside another view (`nests: false`: never, as Super Admin).
 */
export type ViewOf<P, R> = {
	readonly view: string;
	readonly title: MessageData;
	readonly View: ComponentType<P>;
	readonly route?: RouteShape<R>;
	readonly area?: "main" | "page";
	readonly nests?: boolean;
};

/**
 * An all-workspace view (see `ViewOf`): on every workspace, or with `kinds` only on workspaces of those workspace kinds
 * (a view on other plugins' workspace kinds), where it comes after the kind's own views in the view order.
 */
export type WorkspaceView<R = undefined> = ViewOf<WorkspaceViewProps<R>, R> & {
	readonly kinds?: readonly Pick<WorkspaceKind, "name">[];
};

/** A view as its host keeps it, its piece's type erased: what the view order picks and `HostedView` renders. */
export type HostedEntry<P> = {
	readonly view: ViewId;
	readonly title: MessageData;
	readonly View: ComponentType<P>;
	readonly route: RouteShape<unknown> | undefined;
	readonly area: "main" | "page";
	readonly nests: boolean;
};

/**
 * A workspace view as hosts keep it: it gets the workspace and its route (its value of its own shape); `kinds`, the
 * workspace kinds an all-workspace view is offered on (`undefined`: every one; a workspace kind's own view has none).
 */
export type WorkspaceEntry = HostedEntry<WorkspaceViewProps<unknown>> & {
	readonly kinds: readonly KindName[] | undefined;
};

/** A person view as hosts keep it. */
export type PersonEntry = HostedEntry<PersonViewProps<unknown>>;

/** A group view as hosts keep it. */
export type GroupEntry = HostedEntry<GroupViewProps<unknown>>;

/**
 * The all-workspace views as hosts read them: by id (the first by plugin name wins an id; a second is reported), and,
 * in plugin order, those offered on each workspace kind (`kinds`) and those offered on every kind, so the view order
 * reads a workspace's by its kind instead of filtering every view.
 */
export type RegisteredWorkspaceViews = {
	readonly byId: ReadonlyMap<string, TableItem<WorkspaceEntry>>;
	readonly byKind: ReadonlyMap<string, readonly WorkspaceEntry[]>;
	readonly every: readonly WorkspaceEntry[];
};

/** Every all-workspace view (see `RegisteredWorkspaceViews`). */
export const WorkspaceViews = thingsPlugin.registry<readonly WorkspaceEntry[], RegisteredWorkspaceViews>(
	"workspace-views",
	{ version: 1 },
);

/** Every person view by id, in plugin order (the first by plugin name wins an id; a second is reported). */
export const PersonViews = thingsPlugin.registry<readonly PersonEntry[], ReadonlyMap<string, TableItem<PersonEntry>>>(
	"person-views",
	{ version: 1 },
);

/** Every group view by id, in plugin order (the first by plugin name wins an id; a second is reported). */
export const GroupViews = thingsPlugin.registry<readonly GroupEntry[], ReadonlyMap<string, TableItem<GroupEntry>>>(
	"group-views",
	{ version: 1 },
);

/**
 * Registers an all-workspace view: offered on every workspace of every workspace kind, kinds installed later too; with
 * `kinds`, on workspaces of those workspace kinds only.
 */
export function workspaceView<R = undefined>(self: FacetSelf, view: WorkspaceView<R>): void {
	collect(self, WorkspaceViews, [{ ...hostedEntry(view), kinds: view.kinds?.map(({ name }) => name) }]);
}

/** Registers a view of persons (the first is a person's default view). */
export function personView<R = undefined>(self: FacetSelf, view: ViewOf<PersonViewProps<R>, R>): void {
	collect(self, PersonViews, [hostedEntry(view)]);
}

/** Registers a view of groups (the first is a group's default view). */
export function groupView<R = undefined>(self: FacetSelf, view: ViewOf<GroupViewProps<R>, R>): void {
	collect(self, GroupViews, [hostedEntry(view)]);
}

/** `view` as hosts keep it: its route's type erased, its defaults filled (`main`, nesting allowed). */
export function hostedEntry<P extends { readonly route: ViewRoute<R> }, R>(
	view: ViewOf<P, R>,
): HostedEntry<WithRoute<P>> {
	return {
		// A view's id is made here, as it registers.
		view: view.view as ViewId,
		title: view.title,
		// The host parses the piece with this entry's own shape, so the view only ever gets values of `R`.
		View: view.View as unknown as ComponentType<WithRoute<P>>,
		route: view.route as RouteShape<unknown> | undefined,
		area: view.area ?? "main",
		nests: view.nests ?? true,
	};
}

/** Props `P` with their route's value erased (what a host hands every view of one registry). */
export type WithRoute<P> = Omit<P, "route"> & { readonly route: ViewRoute<unknown> };

/** Serves the view registries of this file on the page (the things plugin's web facet). */
export function serveViewRegistries(host: FacetHost<P4Principal>): void {
	host.serve(WorkspaceViews, {
		compose: (table, { report }) => registeredWorkspaceViews(collectedByKey(table, (entry) => entry.view, report)),
	});
	host.serve(PersonViews, { compose: (table, { report }) => collectedByKey(table, (entry) => entry.view, report) });
	host.serve(GroupViews, { compose: (table, { report }) => collectedByKey(table, (entry) => entry.view, report) });
}

/** The all-workspace views `byId` (in plugin order) with their lists by kind and for every kind. */
export function registeredWorkspaceViews(
	byId: ReadonlyMap<string, TableItem<WorkspaceEntry>>,
): RegisteredWorkspaceViews {
	const byKind = new Map<string, WorkspaceEntry[]>();
	const every: WorkspaceEntry[] = [];
	for (const { value } of byId.values()) {
		if (value.kinds === undefined) every.push(value);
		else
			for (const kind of value.kinds) {
				const listed = byKind.get(kind);
				if (listed === undefined) byKind.set(kind, [value]);
				else listed.push(value);
			}
	}
	return { byId, byKind, every };
}
