// Which view opens for a target when no app draws it (target §21, "Which view opens"): the order, first match wins, as
// a pure function of what the hooks gathered (`use-view-order.ts`), so each rule is one test. A workspace: the asked
// view, Opens with, its kind's own views, the all-workspace views offered on its kind (`workspaceView`'s `kinds`), the
// all-workspace views offered on every kind, Settings. Inside a host that resolves by the order (a Super Admin tab,
// which never applies an app) the same, a view registered `nests: false` skipped at every step. A thing: the asked
// view, Opens with, its kind's first view, its interface's first view, Settings. A person or a group: the asked view,
// its first view (no Settings face). The asked view counts only where it is offered to this reader: an id not
// installed, not offered here or, inside a host, one that never nests is resolved by the order. Data only.

import type { KindName, OpensWith, ViewId } from "@earendil-works/p4/v1";
import type { HostedThingProps } from "./thing-page.ts";
import type { GroupEntry, HostedEntry, PersonEntry, RegisteredWorkspaceViews, WorkspaceEntry } from "./views.ts";

/** Where a view opens: the page itself, or a host resolving by the order (a Super Admin tab). */
export type Where = "page" | "tab";

/** What the order picks for a workspace from. */
export type WorkspaceFacts = {
	/** The view the address (or a tab's face) names, if any. */
	readonly asked: string | undefined;
	/** The workspace's Opens with (`setWorkspaceView`), if any. */
	readonly opensWith: string | null;
	/** Its workspace kind's name: which all-workspace views with `kinds` it is offered. */
	readonly kind: KindName;
	/** The all-workspace views, by kind and for every kind. */
	readonly wide: RegisteredWorkspaceViews;
	/** Its workspace kind's own views, in order (names of all-workspace views resolved; none while it registers none). */
	readonly own: readonly WorkspaceEntry[];
};

/** What the order picks for a thing from: its kind's views and its interface's, in order. */
export type ThingFacts = {
	readonly asked: string | undefined;
	readonly opensWith: string | null;
	readonly own: readonly HostedEntry<HostedThingProps>[];
	readonly shared: readonly HostedEntry<HostedThingProps>[];
};

/** What the order picks for a person or a group from: the views registered for them, in plugin order. */
export type PartyFacts<E> = { readonly asked: string | undefined; readonly views: readonly E[] };

/** What opens: a view, the Settings face, or nothing (a person or group no view is registered for). */
export type Ordered<E> =
	| { readonly kind: "view"; readonly entry: E }
	| { readonly kind: "settings" }
	| { readonly kind: "none" };

/**
 * The view a workspace's Opens with names for the view order: its view, or none for an app (an app draws the page,
 * the app order's; here the order falls back as with none chosen) or nothing chosen.
 */
export function openedView(opensWith: OpensWith): ViewId | null {
	return opensWith?.kind === "view" ? opensWith.view : null;
}

/** The view a workspace opens in, `where` (see the file's head). */
export function orderWorkspace(facts: WorkspaceFacts, where: Where): Ordered<WorkspaceEntry> {
	const offered = workspaceChoices(facts, where);
	const pick = (id: string | null | undefined) => offered.find((entry) => entry.view === id);
	const entry = pick(facts.asked) ?? pick(facts.opensWith) ?? offered[0];
	return entry === undefined ? SETTINGS : { kind: "view", entry };
}

/**
 * The views a workspace offers `where`, each id once, in the order's own order (the View menu's): its workspace kind's
 * own, the all-workspace views offered on its kind, those offered on every kind.
 */
export function workspaceChoices(facts: WorkspaceFacts, where: Where): readonly WorkspaceEntry[] {
	const forKind = facts.wide.byKind.get(facts.kind) ?? NO_ENTRIES;
	const seen = new Set<string>();
	const offered: WorkspaceEntry[] = [];
	for (const entry of [...facts.own, ...forKind, ...facts.wide.every]) {
		if (seen.has(entry.view) || !nests(entry, where)) continue;
		seen.add(entry.view);
		offered.push(entry);
	}
	return offered;
}

const NO_ENTRIES: readonly WorkspaceEntry[] = [];

/** The view a thing opens in (see the file's head). */
export function orderThing(facts: ThingFacts): Ordered<HostedEntry<HostedThingProps>> {
	const offered = thingChoices(facts);
	const pick = (id: string | null | undefined) => offered.find((entry) => entry.view === id);
	const entry = pick(facts.asked) ?? pick(facts.opensWith) ?? facts.own[0] ?? facts.shared[0];
	return entry === undefined ? SETTINGS : { kind: "view", entry };
}

/** The views a thing offers, each id once: its kind's own, then its interface's. */
export function thingChoices(facts: ThingFacts): readonly HostedEntry<HostedThingProps>[] {
	const byId = new Map<string, HostedEntry<HostedThingProps>>();
	for (const entry of [...facts.own, ...facts.shared]) if (!byId.has(entry.view)) byId.set(entry.view, entry);
	return [...byId.values()];
}

/** The view a person or a group opens in: the asked one where it is registered, else the first, else none. */
export function orderParty<E extends PersonEntry | GroupEntry>(facts: PartyFacts<E>): Ordered<E> {
	const entry = facts.views.find(({ view }) => view === facts.asked) ?? facts.views[0];
	return entry === undefined ? NONE : { kind: "view", entry };
}

const SETTINGS = { kind: "settings" } as const;

const NONE = { kind: "none" } as const;

/** Whether `entry` may open `where`: anywhere on the page, inside a host only when it nests. */
function nests(entry: WorkspaceEntry, where: Where): boolean {
	return where === "page" || entry.nests;
}
