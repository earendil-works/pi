// The view order on the page (target §21): `useViewOrder(target, { where, asked })` gathers what decides which view a
// target opens in when no app draws it (its workspace's `info`, or `Locate`'s row for a thing, person or group; the
// registries of views) and answers the order's pick (`view-order.ts`); `useViewChoices(target, where)` answers the View
// menu's list from the same facts, Settings last for a workspace or a thing. Every input is followed live, so a view
// registered or gone, an Opens with changed or a revoke re-decides at once. From a thing's row the same order picks the
// view its opener names (`useOpenThing`), and the page host holds the view an address names while `Locate` decides
// (`useAskedThingHold`). Hooks only, in the base's page code (`/v1/web`).

import type { Contract, KindName, MessageData, TableItem, ThingId, ViewId, WorkspaceId } from "@earendil-works/p4/v1";
import { type Hold, type Target, useRegistry } from "@earendil-works/p4/v1/web";
import { useCallback, useMemo } from "react";
import { NO_READ } from "../api/v1/web/access.ts";
import { type NotReady, useLocate } from "./lists-page.ts";
import { locatedThing } from "./locate.ts";
import { locateOf } from "./path-rows.ts";
import {
	type HostedThingProps,
	type InterfaceViewSet,
	InterfaceViews,
	type OwnView,
	type ThingPage,
	ThingPages,
	useWorkspace,
	type WorkspacePage,
	WorkspacePages,
} from "./thing-page.ts";
import { useDrawingApp, useLinks } from "./view-host.ts";
import {
	openedView,
	orderParty,
	orderThing,
	orderWorkspace,
	type ThingFacts,
	thingChoices,
	type Where,
	type WorkspaceFacts,
	workspaceChoices,
} from "./view-order.ts";
import {
	type GroupEntry,
	GroupViews,
	type HostedEntry,
	type PersonEntry,
	PersonViews,
	type RegisteredWorkspaceViews,
	type WorkspaceEntry,
	WorkspaceViews,
} from "./views.ts";
import type { Workspace, WorkspaceInfo } from "./workspace.ts";

/** A view the order picked for a target, by what it shows: a workspace's, a thing's, a person's, a group's. */
export type Shown =
	| { readonly kind: "workspace"; readonly entry: WorkspaceEntry }
	| { readonly kind: "thing"; readonly entry: HostedEntry<HostedThingProps> }
	| { readonly kind: "person"; readonly entry: PersonEntry }
	| { readonly kind: "group"; readonly entry: GroupEntry };

/**
 * Which view a target opens in: in a hold's words while it can't tell (loading; unavailable: not present there, a thing
 * the reader isn't let in on; failed, its words), a view, the Settings face, or none (a person or group no view is
 * registered for).
 */
export type ViewPick =
	| NotReady
	| { readonly kind: "view"; readonly shown: Shown }
	| { readonly kind: "settings" }
	| { readonly kind: "none" };

/** Where a view order resolves, and the view asked for there (the address's, a tab's), if any. */
type ViewAsked = { readonly where: Where; readonly asked?: string | undefined };

/** One of a target's view choices (Opens with's list): a view by id and title, or the Settings face. */
export type ViewChoice =
	| { readonly kind: "view"; readonly view: ViewId; readonly title: MessageData }
	| { readonly kind: "settings" };

/** Which view `target` opens in `where`, `asked` (the address's or a tab's view) where it is offered (see the head). */
export function useViewOrder(target: Target | undefined, options: ViewAsked): ViewPick {
	const facts = useFacts(target, options.asked);
	const { where } = options;
	return useMemo(() => pickOf(facts, where), [facts, where]);
}

/** The order's pick from `facts` in `where`. */
function pickOf(facts: Facts, where: Where): ViewPick {
	switch (facts.kind) {
		case "loading":
		case "unavailable":
		case "failed":
			return facts;
		case "bare":
			return facts.manages ? SETTINGS : UNAVAILABLE;
		case "workspace": {
			const ordered = orderWorkspace(facts.facts, where);
			return ordered.kind === "view"
				? { kind: "view", shown: { kind: "workspace", entry: ordered.entry } }
				: ordered;
		}
		case "thing": {
			const ordered = orderThing(facts.facts);
			return ordered.kind === "view" ? { kind: "view", shown: { kind: "thing", entry: ordered.entry } } : ordered;
		}
		case "person": {
			const ordered = orderParty(facts.facts);
			return ordered.kind === "view" ? { kind: "view", shown: { kind: "person", entry: ordered.entry } } : ordered;
		}
		case "group": {
			const ordered = orderParty(facts.facts);
			return ordered.kind === "view" ? { kind: "view", shown: { kind: "group", entry: ordered.entry } } : ordered;
		}
	}
}

/**
 * The view choices of `target` in `where` (Opens with's list): the views it offers, each once (a workspace: its kind's
 * own, the all-workspace views offered on its kind, those offered on every kind; a thing: its kind's, its interface's;
 * a person or group: theirs), then Settings for a workspace or a thing (a bare row's only choice, for one who manages
 * it there: Move, Hide or Share); `undefined` while loading, unavailable or failed. One list per facts and place.
 */
export function useViewChoices(target: Target | undefined, where: Where): readonly ViewChoice[] | undefined {
	const facts = useFacts(target, undefined);
	return useMemo(() => choicesOf(facts, where), [facts, where]);
}

/** The view choices from `facts` in `where`. */
function choicesOf(facts: Facts, where: Where): readonly ViewChoice[] | undefined {
	switch (facts.kind) {
		case "loading":
		case "unavailable":
		case "failed":
			return undefined;
		case "bare":
			return facts.manages ? [SETTINGS] : undefined;
		case "workspace":
			return [...workspaceChoices(facts.facts, where).map(choice), SETTINGS];
		case "thing":
			return [...thingChoices(facts.facts).map(choice), SETTINGS];
		case "person":
		case "group":
			return facts.facts.views.map(choice);
	}
}

/** What the order picks from, gathered for a target. */
type Facts =
	| NotReady
	/** A thing's bare row (not let in): its Settings face for one who manages it there (Move, Hide, Share), else unavailable. */
	| { readonly kind: "bare"; readonly manages: boolean }
	| { readonly kind: "workspace"; readonly facts: WorkspaceFacts }
	| { readonly kind: "thing"; readonly facts: ThingFacts }
	| {
			readonly kind: "person";
			readonly facts: { readonly asked: string | undefined; readonly views: readonly PersonEntry[] };
	  }
	| {
			readonly kind: "group";
			readonly facts: { readonly asked: string | undefined; readonly views: readonly GroupEntry[] };
	  };

const LOADING = { kind: "loading" } as const;

/** What the order reads of a workspace. */
const INFO = ["info"] as const;

/** What it reads of a bare row's workspace: nothing, its hold's ticks alone. */
const TICKS_ONLY = [] as const;

const UNAVAILABLE = { kind: "unavailable", why: undefined } as const;

const SETTINGS = { kind: "settings" } as const;

/**
 * The facts of `owner` (none: loading, nothing held): every hook is called for every target (a target's kind may
 * change between renders), each holding only what it needs. One object while what they are made of stays: the target
 * counts by its kind (its ids reach them through the holds), so an inline target named again each render changes
 * nothing.
 */
function useFacts(owner: Target | undefined, asked: string | undefined): Facts {
	const located = useLocate(owner === undefined || owner.kind === "workspace" ? undefined : locateOf(owner));
	const bare = owner?.kind === "thing" && locatedThing(located)?.letIn === false;
	// A workspace owner's own workspace, read for its info; a bare row's, whose workspace ticks there decide its
	// Settings face, read for nothing.
	const ownHold = useWorkspace(owner?.kind === "workspace" ? owner.workspace : undefined, INFO);
	const bareHold = useWorkspace(bare ? owner.workspace : undefined, TICKS_ONLY);
	const held = (owner?.kind === "workspace" ? ownHold : bareHold).kind;
	// The own workspace's hold, where it can't be had: what the order answers for it, word for word.
	const refused = ownHold.kind === "unavailable" || ownHold.kind === "failed" ? ownHold : undefined;
	const info = ownHold.kind === "ready" ? ownHold.held.data.info : undefined;
	const workspacePages = useRegistry(WorkspacePages);
	const wide = useRegistry(WorkspaceViews);
	const thingPages = useRegistry(ThingPages);
	const shared = useRegistry(InterfaceViews);
	const persons = useRegistry(PersonViews);
	const groups = useRegistry(GroupViews);
	const kind = owner?.kind;
	return useMemo(
		() =>
			factsOf(kind, asked, located, held, refused, info, {
				workspacePages,
				wide,
				thingPages,
				shared,
				persons,
				groups,
			}),
		[kind, asked, located, held, refused, info, workspacePages, wide, thingPages, shared, persons, groups],
	);
}

/** The registries the order reads (each `undefined` while it loads). */
type OrderRegistries = {
	readonly workspacePages: ReadonlyMap<string, TableItem<WorkspacePage>> | undefined;
	readonly wide: RegisteredWorkspaceViews | undefined;
	readonly thingPages: ReadonlyMap<string, TableItem<ThingPage>> | undefined;
	readonly shared: ReadonlyMap<string, readonly TableItem<InterfaceViewSet>[]> | undefined;
	readonly persons: ReadonlyMap<string, TableItem<PersonEntry>> | undefined;
	readonly groups: ReadonlyMap<string, TableItem<GroupEntry>> | undefined;
};

/** The facts of a target of kind `kind` from what `useFacts` gathered. */
function factsOf(
	kind: Target["kind"] | undefined,
	asked: string | undefined,
	located: ReturnType<typeof useLocate>,
	held: Hold<typeof Workspace>["kind"],
	refused: NotReady | undefined,
	info: WorkspaceInfo | undefined,
	{ workspacePages, wide, thingPages, shared, persons, groups }: OrderRegistries,
): Facts {
	switch (kind) {
		case undefined:
			return LOADING;
		case "workspace": {
			if (refused !== undefined) return refused;
			if (info === undefined || workspacePages === undefined || wide === undefined) return LOADING;
			const own = ownViews(workspacePages.get(info.kind)?.value.views ?? [], wide.byId);
			return {
				kind: "workspace",
				facts: {
					asked,
					// An app Opens with draws the page (the app order's), not one of the workspace's views.
					opensWith: openedView(info.opensWith),
					kind: info.kind,
					wide,
					own,
				},
			};
		}
		case "thing": {
			if (located.kind !== "ready") return located;
			const row = locatedThing(located);
			if (row === undefined) return UNAVAILABLE;
			if (!row.letIn) {
				if (held === "loading") return LOADING;
				// A bare row is only a manager's (Move, Hide or Share on it there: the management listing).
				return { kind: "bare", manages: held === "ready" };
			}
			if (thingPages === undefined || shared === undefined) return LOADING;
			return { kind: "thing", facts: thingFactsOf(row, asked, thingPages, shared) };
		}
		case "person":
			if (located.kind !== "ready") return located;
			if (persons === undefined) return LOADING;
			return { kind: "person", facts: { asked, views: [...persons.values()].map(({ value }) => value) } };
		case "group":
			if (located.kind !== "ready") return located;
			if (groups === undefined) return LOADING;
			return { kind: "group", facts: { asked, views: [...groups.values()].map(({ value }) => value) } };
	}
}

/** What a thing's row tells the order: its kind, the interface it implements (`""`: none) and its Opens with. */
export type ThingRowFacts = {
	readonly kind: KindName;
	readonly implements: string;
	readonly view: ViewId | null;
	/** `false`: a management row (the reader isn't let in on it): it opens its Settings face. */
	readonly letIn?: boolean;
};

/** The order's facts for a thing of `row`'s facts, `asked` the address's view: its kind's views and its interface's. */
function thingFactsOf(
	row: ThingRowFacts,
	asked: string | undefined,
	thingPages: ReadonlyMap<string, TableItem<ThingPage>>,
	shared: ReadonlyMap<string, readonly TableItem<InterfaceViewSet>[]>,
): ThingFacts {
	const own = thingPages.get(row.kind)?.value.views ?? [];
	const sets = row.implements === "" ? [] : (shared.get(row.implements) ?? []);
	return { asked, opensWith: row.view, own, shared: sets.flatMap(({ value }) => value.views) };
}

/**
 * Opens a thing from its row (`workspace` the row's list's) through the nearest view host (`useLinks().open`): in the
 * app drawing the page, which shows it as it chooses; with no app drawing, in the view the order picks from the row's
 * facts, so the address names it (`?view=`) and the page host holds that view's object at once, `Locate` still
 * deciding; the Settings face where the order picks it, and for a management row (not let in: every row a reader sees
 * opens for them, its Settings with the actions they have). While the registries load, the target's defaults.
 */
export function useOpenThing(): (workspace: WorkspaceId, thing: ThingId, row: ThingRowFacts) => void {
	const links = useLinks();
	const drawing = useDrawingApp();
	const thingPages = useRegistry(ThingPages);
	const shared = useRegistry(InterfaceViews);
	return useCallback(
		(workspace: WorkspaceId, thing: ThingId, row: ThingRowFacts) => {
			const target: Target = { kind: "thing", workspace, thing };
			if (row.letIn === false) {
				links.open(target, SETTINGS);
				return;
			}
			if (drawing !== undefined || thingPages === undefined || shared === undefined) {
				links.open(target);
				return;
			}
			const ordered = orderThing(thingFactsOf(row, undefined, thingPages, shared));
			links.open(target, ordered.kind === "view" ? { kind: "view", view: ordered.entry.id } : SETTINGS);
		},
		[links, drawing, thingPages, shared],
	);
}

/**
 * What the page host holds for an address's thing view while `Locate` decides: the view's kind's contract, what the
 * view reads.
 */
export type AskedThingHold = { readonly contract: Contract; readonly read: readonly string[] };

/**
 * The hold of the kind's view `asked` names (an address's `?view=`), found among every kind's views (view ids carry
 * their plugin's name), indexed once per registry value: what the page host holds while the thing is not located yet,
 * so the view's hold leaves with `Locate` and the confirmed view finds it held; `undefined` for none (an interface's
 * view holds through its interface), or while the registry loads.
 */
export function useAskedThingHold(asked: string | undefined): AskedThingHold | undefined {
	const thingPages = useRegistry(ThingPages);
	const byView = useMemo(() => {
		const index = new Map<string, AskedThingHold>();
		for (const { value } of thingPages?.values() ?? []) {
			for (const { id } of value.views) {
				if (!index.has(id)) index.set(id, { contract: value.contract, read: value.reads.get(id) ?? NO_READ });
			}
		}
		return index;
	}, [thingPages]);
	return asked === undefined ? undefined : byView.get(asked);
}

/** A workspace kind's own views as entries: its own, and each all-workspace view it names that is registered. */
function ownViews(
	views: readonly OwnView[],
	wide: ReadonlyMap<string, { readonly value: WorkspaceEntry }>,
): readonly WorkspaceEntry[] {
	return views.flatMap((view) => {
		if (view.kind === "own") return [view.entry];
		const named = wide.get(view.id)?.value;
		return named === undefined ? [] : [named];
	});
}

/** A view entry as a view choice. */
function choice(entry: { readonly id: ViewId; readonly title: MessageData }): ViewChoice {
	return { kind: "view", view: entry.id, title: entry.title };
}
