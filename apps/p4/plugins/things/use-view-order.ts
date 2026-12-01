// The view order on the page (target §21): `useViewOrder(target, { where, asked })` gathers what decides which view a
// target opens in (its workspace's `info`, or `Locate`'s row for a thing, person or group; the registries of views;
// the inherited app) and answers the order's pick (`view-order.ts`); `useViewChoices(target, where)` answers the View
// menu's list from the same facts, Settings last for a workspace or a thing. Every input is followed live, so a view
// registered or gone, an Opens with changed, a revoke, or an app's registry changing re-decides at once. Hooks only:
// the base bundle carries this file through `/v1/web`.

import { type MessageData, withTicks } from "@earendil-works/p4/v1";
import { type Target, useRegistry, useWatch } from "@earendil-works/p4/v1/web";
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
	type WorkspaceEntry,
	WorkspaceViews,
} from "./views.ts";
import { Workspace } from "./workspace.ts";

/**
 * A view the order picked, by what it shows: a workspace's (`app`: the inherited app), a thing's, a person's, a
 * group's.
 */
export type Shown =
	| { readonly of: "workspace"; readonly entry: WorkspaceEntry; readonly app: boolean }
	| { readonly of: "thing"; readonly entry: HostedEntry<HostedThingProps> }
	| { readonly of: "person"; readonly entry: PersonEntry }
	| { readonly of: "group"; readonly entry: GroupEntry };

/**
 * Which view `target` opens in: loading, denied (not present there; a thing the reader isn't let in on), a view, the
 * Settings face, or none (a person or group no view is registered for).
 */
export type ViewPick =
	| { readonly kind: "loading" }
	| { readonly kind: "denied" }
	| { readonly kind: "view"; readonly shown: Shown }
	| { readonly kind: "settings" }
	| { readonly kind: "none" };

/** One entry of the View menu: a view by id and title, or the Settings face. */
export type ViewChoice =
	| { readonly kind: "view"; readonly view: string; readonly title: MessageData }
	| { readonly kind: "settings" };

/** Which view `target` opens in `where`, `asked` (the address's or a tab's view) where it is offered (see the head). */
export function useViewOrder(
	target: Target | undefined,
	options: { readonly where: Where; readonly asked?: string | undefined },
): ViewPick {
	const facts = useFacts(target, options.asked);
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
	}
}

/**
 * The View menu of `target` in `where`: the views it offers, each once (a workspace: the all-workspace views, its
 * kind's own, the inherited app where its app shows it; a thing: its kind's, its interface's; a person or group:
 * theirs), then Settings for a workspace or a thing (a bare row's only choice, for a Manage ticks holder); `undefined`
 * while loading or denied.
 */
export function useViewChoices(target: Target | undefined, where: Where): readonly ViewChoice[] | undefined {
	const facts = useFacts(target, undefined);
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
	}
}

/** What the order picks from, gathered for `target`. */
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
	  };

const LOADING = { kind: "loading" } as const;

const DENIED = { kind: "denied" } as const;

const SETTINGS = { kind: "settings" } as const;

/**
 * The facts of `target` (none: loading, nothing held): every hook is called for every target (a target's kind may
 * change between renders), each holding only what this target needs.
 */
function useFacts(target: Target | undefined, asked: string | undefined): Facts {
	const located = useLocate(target === undefined || target.kind === "workspace" ? undefined : locateArgs(target));
	const bare = target?.kind === "thing" && locatedThing(located)?.letIn === false;
	// A workspace target's own workspace; a bare row's, whose Manage ticks decide its Settings face.
	const workspace = target?.kind === "workspace" || bare ? target.workspace : undefined;
	const hold = thingHoldOf(useThingHold(Workspace, workspace === undefined ? undefined : { workspace }));
	const info = useWatch(hold.kind === "ready" && target?.kind === "workspace" ? hold.ref.info : undefined);
	const app = useInheritedAppEntry(target?.kind === "workspace" ? target.workspace : undefined);
	const workspacePages = useRegistry(WorkspacePages);
	const wide = useRegistry(WorkspaceViews);
	const thingPages = useRegistry(ThingPages);
	const shared = useRegistry(InterfaceViews);
	const persons = useRegistry(PersonViews);
	const groups = useRegistry(GroupViews);
	if (target === undefined) return LOADING;
	switch (target.kind) {
		case "workspace": {
			if (hold.kind === "denied") return DENIED;
			if (info === undefined || workspacePages === undefined || wide === undefined) return LOADING;
			const own = ownViews(workspacePages.get(info.kind)?.value.views ?? [], wide);
			return {
				kind: "workspace",
				facts: { asked, opensWith: info.view, wide: [...wide.values()].map(({ value }) => value), own, app },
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
