// The view order on the page (target §21): `useViewOrder(owner, { where, asked })` gathers what decides which view a
// target or home opens in (its workspace's `info`, or `Locate`'s row for a thing, person or group; the registries of
// views; the inherited app; home's views and the install's default, `HomeDefault`) and answers the order's pick
// (`view-order.ts`); `useViewChoices(owner, where)` answers the View menu's list from the same facts, Settings last for
// a workspace or a thing. Every input is followed live, so a view registered or gone, an Opens with changed, a revoke,
// an app's registry or the install's default changing re-decides at once. Hooks only: the base bundle carries this
// file through `/v1/web`.

import { type MessageData, withTicks } from "@earendil-works/p4/v1";
import { type Target, useRegistry, useWatch } from "@earendil-works/p4/v1/web";
import { HomeDefault } from "./home-default.ts";
import { useInheritedAppEntry } from "./inherited-app.ts";
import { useLocate } from "./lists-page.ts";
import { locatedThing } from "./locate.ts";
import {
	type HostedThingProps,
	InterfaceViews,
	type OwnView,
	ThingPages,
	thingHoldOf,
	useThingHold,
	WorkspacePages,
} from "./thing-page.ts";
import {
	type HomeFacts,
	type HomeShowing,
	orderHome,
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
	HomeViews,
	type HostedEntry,
	type PersonEntry,
	PersonViews,
	type WorkspaceEntry,
	WorkspaceViews,
} from "./views.ts";
import { Workspace } from "./workspace.ts";

/** Home as the owner of a view order and a View menu: `/`, whose views are the home views. */
export type HomeOwner = { readonly kind: "home" };

/** What a view order and a View menu are of: a target, or home. */
export type ViewOwner = Target | HomeOwner;

/**
 * A view the order picked for a target, by what it shows: a workspace's (`app`: the inherited app), a thing's, a
 * person's, a group's.
 */
export type Shown =
	| { readonly of: "workspace"; readonly entry: WorkspaceEntry; readonly app: boolean }
	| { readonly of: "thing"; readonly entry: HostedEntry<HostedThingProps> }
	| { readonly of: "person"; readonly entry: PersonEntry }
	| { readonly of: "group"; readonly entry: GroupEntry };

/**
 * Which view a target opens in: loading, denied (not present there; a thing the reader isn't let in on), a view, the
 * Settings face, or none (a person or group no view is registered for).
 */
export type ViewPick =
	| { readonly kind: "loading" }
	| { readonly kind: "denied" }
	| { readonly kind: "view"; readonly shown: Shown }
	| { readonly kind: "settings" }
	| { readonly kind: "none" };

/** Where a view order resolves, and the view asked for there (the address's, a tab's), if any. */
type ViewAsked = { readonly where: Where; readonly asked?: string | undefined };

/** One entry of the View menu: a view by id and title, or the Settings face. */
export type ViewChoice =
	| { readonly kind: "view"; readonly view: string; readonly title: MessageData }
	| { readonly kind: "settings" };

/** Which view `target` opens in `where`, `asked` (the address's or a tab's view) where it is offered (see the head). */
export function useViewOrder(target: Target | undefined, options: ViewAsked): ViewPick;
/** Which home view `/` opens in, `asked` (the address's) where it is registered (see the head). */
export function useViewOrder(home: HomeOwner | undefined, options: ViewAsked): HomeShowing;
/** Which view `owner`, a target or home, opens in: a target's pick or home's, told apart by their tags. */
export function useViewOrder(owner: ViewOwner | undefined, options: ViewAsked): ViewPick | HomeShowing;
// One implementation: each fact's case answers its own owner's kind, a target's `ViewPick` or home's `HomeShowing`.
export function useViewOrder(owner: ViewOwner | undefined, options: ViewAsked): ViewPick | HomeShowing {
	const facts = useFacts(owner, options.asked);
	switch (facts.kind) {
		case "loading":
		case "denied":
			return facts;
		case "bare":
			return facts.manages ? SETTINGS : DENIED;
		case "workspace": {
			const ordered = orderWorkspace(facts.facts, options.where);
			return ordered.kind === "view"
				? { kind: "view", shown: { of: "workspace", entry: ordered.entry, app: ordered.app } }
				: ordered;
		}
		case "thing": {
			const ordered = orderThing(facts.facts);
			return ordered.kind === "view" ? { kind: "view", shown: { of: "thing", entry: ordered.entry } } : ordered;
		}
		case "person": {
			const ordered = orderParty(facts.facts);
			return ordered.kind === "view" ? { kind: "view", shown: { of: "person", entry: ordered.entry } } : ordered;
		}
		case "group": {
			const ordered = orderParty(facts.facts);
			return ordered.kind === "view" ? { kind: "view", shown: { of: "group", entry: ordered.entry } } : ordered;
		}
		case "home":
			return orderHome(facts.facts);
	}
}

/**
 * The View menu of `owner` in `where`: the views it offers, each once (a workspace: the all-workspace views, its
 * kind's own, the inherited app where its app shows it; a thing: its kind's, its interface's; a person or group:
 * theirs; home: the home views), then Settings for a workspace or a thing (a bare row's only choice, for a Manage ticks
 * holder); `undefined` while loading or denied.
 */
export function useViewChoices(owner: ViewOwner | undefined, where: Where): readonly ViewChoice[] | undefined {
	const facts = useFacts(owner, undefined);
	switch (facts.kind) {
		case "loading":
		case "denied":
			return undefined;
		case "bare":
			return facts.manages ? [SETTINGS] : undefined;
		case "workspace": {
			const offered = workspaceChoices(facts.facts, where);
			return offered === undefined ? undefined : [...offered.map(({ entry }) => choice(entry)), SETTINGS];
		}
		case "thing":
			return [...thingChoices(facts.facts).map(choice), SETTINGS];
		case "person":
		case "group":
			return facts.facts.views.map(choice);
		case "home":
			// The menu enumerates the home views; the order reads them by id.
			return [...facts.facts.views.values()].map(({ value }) => choice(value));
	}
}

/** What the order picks from, gathered for `owner`. */
type Facts =
	| { readonly kind: "loading" }
	| { readonly kind: "denied" }
	/** A thing's bare row (not let in): its Settings face (Who may only) for a Manage ticks holder there, else denied. */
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
	  }
	| { readonly kind: "home"; readonly facts: HomeFacts };

const LOADING = { kind: "loading" } as const;

const DENIED = { kind: "denied" } as const;

const SETTINGS = { kind: "settings" } as const;

/**
 * The facts of `owner` (none: loading, nothing held): every hook is called for every owner (an owner's kind may
 * change between renders), each holding only what it needs.
 */
function useFacts(owner: ViewOwner | undefined, asked: string | undefined): Facts {
	const located = useLocate(
		owner === undefined || owner.kind === "workspace" || owner.kind === "home" ? undefined : locateArgs(owner),
	);
	const bare = owner?.kind === "thing" && locatedThing(located)?.letIn === false;
	// A workspace owner's own workspace; a bare row's, whose Manage ticks decide its Settings face.
	const workspace = owner?.kind === "workspace" || bare ? owner.workspace : undefined;
	const hold = thingHoldOf(useThingHold(Workspace, workspace === undefined ? undefined : { workspace }));
	const info = useWatch(hold.kind === "ready" && owner?.kind === "workspace" ? hold.ref.info : undefined);
	const app = useInheritedAppEntry(owner?.kind === "workspace" ? owner.workspace : undefined);
	const workspacePages = useRegistry(WorkspacePages);
	const wide = useRegistry(WorkspaceViews);
	const thingPages = useRegistry(ThingPages);
	const shared = useRegistry(InterfaceViews);
	const persons = useRegistry(PersonViews);
	const groups = useRegistry(GroupViews);
	const homes = useRegistry(HomeViews);
	const homeDefault = useThingHold(HomeDefault, owner?.kind === "home" ? {} : undefined);
	const watched = useWatch(homeDefault.kind === "ready" ? homeDefault.ref.view : undefined);
	// A hold denied or refused gives no default: the first home view opens.
	const installDefault = homeDefault.kind === "ready" ? watched : homeDefault.kind === "loading" ? undefined : null;
	if (owner === undefined) return LOADING;
	switch (owner.kind) {
		case "workspace": {
			// An inert target (on the reader's path, not present there) shows no view: as denied.
			if (hold.kind === "denied" || info?.present === false) return DENIED;
			if (info === undefined || workspacePages === undefined || wide === undefined) return LOADING;
			const own = ownViews(workspacePages.get(info.kind)?.value.views ?? [], wide);
			return {
				kind: "workspace",
				facts: {
					asked,
					opensWith: info.view,
					wide: [...wide.values()].map(({ value }) => value),
					own,
					app,
				},
			};
		}
		case "thing": {
			if (located.kind !== "ready") return located;
			const row = locatedThing(located);
			if (row === undefined) return DENIED;
			if (!row.letIn) {
				if (hold.kind === "loading") return LOADING;
				return { kind: "bare", manages: hold.kind === "ready" && withTicks(hold.ref, "manageTicks") !== undefined };
			}
			if (thingPages === undefined || shared === undefined) return LOADING;
			const own = thingPages.get(row.kind)?.value.views ?? [];
			const sets = row.implements === "" ? [] : (shared.get(row.implements) ?? []);
			return {
				kind: "thing",
				facts: { asked, opensWith: row.view, own, shared: sets.flatMap(({ value }) => value.views) },
			};
		}
		case "person":
			if (located.kind !== "ready") return located;
			if (persons === undefined) return LOADING;
			return { kind: "person", facts: { asked, views: [...persons.values()].map(({ value }) => value) } };
		case "group":
			if (located.kind !== "ready") return located;
			if (groups === undefined) return LOADING;
			return { kind: "group", facts: { asked, views: [...groups.values()].map(({ value }) => value) } };
		case "home":
			if (homes === undefined) return LOADING;
			return { kind: "home", facts: { asked, installDefault, views: homes } };
	}
}

/** A workspace kind's own views as entries: its own, and each all-workspace view it names that is registered. */
function ownViews(
	views: readonly OwnView[],
	wide: ReadonlyMap<string, { readonly value: WorkspaceEntry }>,
): readonly WorkspaceEntry[] {
	return views.flatMap((view) => {
		if (view.kind === "own") return [view.entry];
		const named = wide.get(view.view)?.value;
		return named === undefined ? [] : [named];
	});
}

/** What `Locate` takes for a thing, person or group target. */
function locateArgs(target: Exclude<Target, { readonly kind: "workspace" }>) {
	switch (target.kind) {
		case "thing":
			return { workspace: target.workspace, thing: target.thing };
		case "person":
			return { workspace: target.workspace, person: target.person };
		case "group":
			return { workspace: target.workspace, group: target.group };
	}
}

/** A view entry as a View menu choice. */
function choice(entry: { readonly view: string; readonly title: MessageData }): ViewChoice {
	return { kind: "view", view: entry.view, title: entry.title };
}
