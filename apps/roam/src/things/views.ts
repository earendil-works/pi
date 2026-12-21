// The views of workspaces, persons and groups (target §8, §19, §21): `workspaceView`, `personView`, `groupView`.
// Its host draws loading, unavailable and failed, so a view renders only once what it gets is ready. A person's or a
// group's view gets them as the reader sees them where `Locate` placed them, never their own object, which most readers
// may not hold. An entry is kept with its route erased (`HostedEntry`): the host parses the piece with the entry's own
// shape and hands the view that shape's value.

import type {
	FacetHost,
	FacetSelf,
	GroupId,
	KindName,
	LocateAnswer,
	MessageData,
	PersonId,
	PiRoamPrincipal,
	TableItem,
	ViewId,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import {
	ErrorLine,
	type Held,
	NotAvailable,
	type Read,
	type RouteShape,
	type Target,
	type ViewRoute,
} from "@earendil-works/pi-roam/v1/web";
import { type ComponentType, createElement, type ReactNode } from "react";
import { NO_READ } from "../api/v1/web/access.ts";
import { UNAVAILABLE, useNamedHeld } from "../api/v1/web/held.ts";
import type { AnyRouteShape, ErasedRoute } from "../api/v1/web/route.ts";
import { collect, collectedByKey } from "./collect.ts";
import { type NotReady, useLocate } from "./lists-page.ts";
import { thingsPlugin } from "./plugin.ts";
import { Workspace, type WorkspaceKind } from "./workspace.ts";

/** What a workspace's view gets. */
export type WorkspaceViewProps<R extends Read<typeof Workspace> = readonly [], P = undefined> = {
	/** The workspace it shows. */
	readonly workspace: WorkspaceId;
	/** The workspace as the person reads it: the values of the members `R` names, what each granted tick allows. */
	readonly held: Held<typeof Workspace, R>;
	/** Its piece of the address (of value `P`). */
	readonly route: ViewRoute<P>;
};

/** A person as the reader sees them at a place: their row in Share's list there (`Locate`'s `people` placement). */
export type LocatedPerson = Extract<LocateAnswer, { readonly kind: "ready"; readonly placement: "people" }>;

/** A group as the reader sees it at a place: its row in Share's list there, or the group itself at its home. */
export type LocatedGroup = Extract<LocateAnswer, { readonly kind: "ready"; readonly placement: "people" | "group" }>;

/** What a person's view gets. */
export type PersonViewProps<P = undefined> = {
	/** Where the person is seen from. */
	readonly workspace: WorkspaceId;
	readonly person: PersonId;
	/** Where `Locate` placed them: their row, `through` and the path. */
	readonly located: LocatedPerson;
	/** Its piece of the address. */
	readonly route: ViewRoute<P>;
};

/** What a group's view gets. */
export type GroupViewProps<P = undefined> = {
	/** Where the group is seen from. */
	readonly workspace: WorkspaceId;
	readonly group: GroupId;
	/** Where `Locate` placed it: its row, or the group at its home, and the path. */
	readonly located: LocatedGroup;
	/** Its piece of the address. */
	readonly route: ViewRoute<P>;
};

/**
 * One view as a plugin registers it, of props `V` and piece `P`: its id (`<plugin>.<short>`, dot-separated kebab-case
 * parts, at most 256 characters: `VIEW_ID_PATTERN`; unique among one target's views), its title in Opens with's list,
 * its component, the shape of its piece (none: no segments, and then a component claiming a piece's value is refused:
 * `route` is required where `P` holds no `undefined`), where it sits (`main`, the default, or `page`, the whole
 * page) and whether it may run inside another view (`nests: false`: never).
 */
export type ViewOf<V, P> = {
	readonly id: ViewId;
	readonly title: MessageData;
	readonly component: ComponentType<V>;
	readonly area?: "main" | "page";
	readonly nests?: boolean;
} & (undefined extends P ? { readonly route?: RouteShape<P> } : { readonly route: RouteShape<P> });

/**
 * A workspace's view (see `ViewOf`), reading `R` of the workspace (`read`: its hold follows the followed ones from its
 * first answer, `held.data` has their values; none, `held.data` is empty). `R` comes from `read` alone, never from the
 * component, and `read` is required where `R` names members: a view reading a member it doesn't name is refused.
 */
export type WorkspaceViewOf<R extends Read<typeof Workspace>, P> = ViewOf<WorkspaceViewProps<NoInfer<R>, P>, P> &
	(R extends readonly [] ? { readonly read?: R } : { readonly read: R });

/** A workspace's view as the registration holds it, its read rule checked where it was registered. */
type HeldWorkspaceView<R extends Read<typeof Workspace>, P> = ViewOf<WorkspaceViewProps<R, P>, P> & {
	readonly read?: R;
};

/**
 * An all-workspace view (see `ViewOf`): on every workspace, or with `kinds` only on workspaces of those workspace kinds
 * (a view on other plugins' workspace kinds), where it comes after the kind's own views in the view order.
 */
export type WorkspaceView<R extends Read<typeof Workspace> = readonly [], P = undefined> = WorkspaceViewOf<R, P> & {
	readonly kinds?: readonly Pick<WorkspaceKind, "name">[];
};

/** A view as its host keeps it, its piece's type erased: what the view order picks and `HostedView` renders. */
export type HostedEntry<P> = {
	readonly id: ViewId;
	readonly title: MessageData;
	readonly component: ComponentType<P>;
	readonly route: AnyRouteShape | undefined;
	readonly area: "main" | "page";
	readonly nests: boolean;
	/** Whether a pane grid keeps it mounted, hidden, while another pane shows (a thing's view's `keepMounted`). */
	readonly keepMounted: boolean;
};

/** What a host hands a workspace's view: the workspace and its route (its value of the view's own shape). */
export type HostedWorkspaceProps = { readonly workspace: WorkspaceId; readonly route: ErasedRoute };

/** What a host hands a person's view: where the person is seen from, the person and its route. */
export type HostedPersonProps = {
	readonly workspace: WorkspaceId;
	readonly person: PersonId;
	readonly route: ErasedRoute;
};

/** What a host hands a group's view: where the group is seen from, the group and its route. */
export type HostedGroupProps = {
	readonly workspace: WorkspaceId;
	readonly group: GroupId;
	readonly route: ErasedRoute;
};

/** A workspace view as hosts keep it, holding the workspace itself. */
export type WorkspaceEntry = HostedEntry<HostedWorkspaceProps> & {
	/**
	 * The workspace kinds an all-workspace view is offered on (`undefined`: every one; a workspace kind's own view has
	 * none).
	 */
	readonly kinds: readonly KindName[] | undefined;
	/** What it reads of the workspace (the page host holds an address's asked view's with its first hold). */
	readonly read: Read<typeof Workspace>;
};

/** A person view as hosts keep it, locating the person itself. */
export type PersonEntry = HostedEntry<HostedPersonProps>;

/** A group view as hosts keep it, locating the group itself. */
export type GroupEntry = HostedEntry<HostedGroupProps>;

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
 * `kinds`, on workspaces of those workspace kinds only. It gets the workspace held with what it reads.
 */
export function workspaceView<const R extends Read<typeof Workspace> = readonly [], P = undefined>(
	self: FacetSelf,
	view: WorkspaceView<R, P>,
): void {
	// `WorkspaceView`'s read rule (`read` required where `R` names members) is checked here; TypeScript can't resolve
	// it for a generic `R`, so the entry takes the view as the same object without it.
	collect(self, WorkspaceViews, [
		workspaceEntry(
			view as HeldWorkspaceView<R, P>,
			view.kinds?.map(({ name }) => name),
		),
	]);
}

/**
 * Registers a view of persons (the first is a person's default view). It gets the person where `Locate` placed them.
 */
export function personView<P = undefined>(self: FacetSelf, view: ViewOf<PersonViewProps<P>, P>): void {
	collect(self, PersonViews, [entryOf(view, locatingPerson(view.component))]);
}

/** Registers a view of groups (the first is a group's default view). It gets the group where `Locate` placed it. */
export function groupView<P = undefined>(self: FacetSelf, view: ViewOf<GroupViewProps<P>, P>): void {
	collect(self, GroupViews, [entryOf(view, locatingGroup(view.component))]);
}

/**
 * Workspace view `view` as hosts keep it (`kinds`: see `WorkspaceEntry`), holding the workspace with what it reads; a
 * member read and never used is reported as the view's.
 */
export function workspaceEntry<R extends Read<typeof Workspace>, P>(
	view: HeldWorkspaceView<R, P>,
	kinds: readonly KindName[] | undefined,
): WorkspaceEntry {
	// No read set: the view's `held.data` is empty, as its type (the default `readonly []`) says.
	const read = view.read ?? (NO_READ as Read<typeof Workspace> as R);
	return { ...entryOf(view, holdingWorkspace(view.component, read, `the workspace view ${view.id}`)), kinds, read };
}

/**
 * `view` as hosts keep it, drawn by `component`: its route's type erased, its defaults filled (`main`, nesting allowed,
 * not kept mounted).
 */
export function entryOf<V>(
	view: Omit<HostedEntry<V>, "component" | "route" | "area" | "nests" | "keepMounted"> & {
		readonly route?: AnyRouteShape;
		readonly area?: "main" | "page";
		readonly nests?: boolean;
		readonly keepMounted?: boolean;
	},
	component: ComponentType<V>,
): HostedEntry<V> {
	return {
		id: view.id,
		title: view.title,
		component,
		route: view.route,
		area: view.area ?? "main",
		nests: view.nests ?? true,
		keepMounted: view.keepMounted ?? false,
	};
}

/** `View`, holding workspace `workspace` with what it reads (`read`), its states drawn by `drawn`. */
function holdingWorkspace<R extends Read<typeof Workspace>, P>(
	View: ComponentType<WorkspaceViewProps<R, P>>,
	read: R,
	name: string,
): ComponentType<HostedWorkspaceProps> {
	return function HeldWorkspaceView({ workspace, route }: HostedWorkspaceProps) {
		// The host parses the piece with this view's own shape, so the route only ever holds values of `P`.
		const own = route as ViewRoute<P>;
		return drawn(useNamedHeld(name, Workspace, { workspace }, read), ({ held }) =>
			createElement(View, { workspace, held, route: own }),
		);
	};
}

/** `View`, getting the person where `Locate` places them among the place's people; anywhere else, Not available. */
function locatingPerson<P>(View: ComponentType<PersonViewProps<P>>): ComponentType<HostedPersonProps> {
	return function LocatedPersonView({ workspace, person, route }: HostedPersonProps) {
		const shown = useLocatedAt<LocatedPerson>({ kind: "person", workspace, person }, PERSON_PLACES);
		// The host parses the piece with this view's own shape, so the route only ever holds values of `P`.
		return drawn(shown, (ready) =>
			createElement(View, { workspace, person, located: ready, route: route as ViewRoute<P> }),
		);
	};
}

/**
 * `View`, getting the group where `Locate` places it (among the place's people, or at its home); else, Not available.
 */
function locatingGroup<P>(View: ComponentType<GroupViewProps<P>>): ComponentType<HostedGroupProps> {
	return function LocatedGroupView({ workspace, group, route }: HostedGroupProps) {
		const shown = useLocatedAt<LocatedGroup>({ kind: "group", workspace, group }, GROUP_PLACES);
		// The host parses the piece with this view's own shape, so the route only ever holds values of `P`.
		return drawn(shown, (ready) =>
			createElement(View, { workspace, group, located: ready, route: route as ViewRoute<P> }),
		);
	};
}

/** Where a person's view shows them: among the place's people. */
const PERSON_PLACES: readonly LocatedPerson["placement"][] = ["people"];

/** Where a group's view shows it: among the place's people, or at its home. */
const GROUP_PLACES: readonly LocatedGroup["placement"][] = ["people", "group"];

/** `target`'s `Locate` answer where it places it at one of `placements`; placed anywhere else, unavailable. */
function useLocatedAt<L extends LocatedPerson | LocatedGroup>(
	target: Target,
	placements: readonly L["placement"][],
): NotReady | L {
	const located = useLocate(target);
	if (located.kind !== "ready") return located;
	// A ready answer whose placement is one of `L`'s is an `L`: the narrowing TypeScript can't make over a list.
	return placements.includes(located.placement as L["placement"]) ? (located as L) : UNAVAILABLE;
}

/**
 * What a host draws for `answer`, a hold's or a lookup's: nothing while it loads, "Not available" when unavailable, the
 * failure's words when failed, else `draw` with the ready answer.
 */
export function drawn<T extends { readonly kind: "ready" }>(
	answer: NotReady | T,
	draw: (ready: T) => ReactNode,
): ReactNode {
	switch (answer.kind) {
		case "loading":
			return null;
		case "unavailable":
			return createElement(NotAvailable);
		case "failed":
			return createElement(ErrorLine, { text: answer.error });
		default:
			return draw(answer);
	}
}

/** Serves the view registries of this file on the page (the things layer's web facet). */
export function serveViewRegistries(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(WorkspaceViews, {
		compose: (table, { report }) => registeredWorkspaceViews(collectedByKey(table, (entry) => entry.id, report)),
	});
	host.serve(PersonViews, { compose: (table, { report }) => collectedByKey(table, (entry) => entry.id, report) });
	host.serve(GroupViews, { compose: (table, { report }) => collectedByKey(table, (entry) => entry.id, report) });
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
