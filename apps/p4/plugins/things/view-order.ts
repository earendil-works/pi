// Which view opens for a target (target §21, "Which view opens"): the order, first match wins, as a pure function of
// what the hooks gathered (`use-view-order.ts`), so each rule is one test. A workspace at the page level: the address's
// view, Opens with, the inherited app (only when its app shows this workspace kind and every one between), its own
// view, Settings. Inside a host that resolves by the order (a Super Admin tab): the same without the inherited app,
// and a view registered `nests: false` is skipped at every step. A thing: the asked view, Opens with, its kind's first
// view, its interface's first view, Settings. A person or a group: the asked view, its first view (no Settings face).
// Home: the asked view, the install's default, the first home view by plugin name, else none.
// The asked view counts only where it is offered to this reader: an id not installed, not offered here or, inside a
// host, one that never nests is resolved by the order. Data only.

import type { HostedThingProps } from "./thing-page.ts";
import type { GroupEntry, HomeEntry, HostedEntry, PersonEntry, WorkspaceEntry } from "./views.ts";

/** Where a view opens: the page itself, or a host resolving by the order (a Super Admin tab). */
export type Where = "page" | "tab";

/** The app a workspace inherits, as the order reads it (`useInheritedApp`'s answer, with its view's entry). */
export type InheritedApp =
	| { readonly kind: "loading" }
	| { readonly kind: "none" }
	| { readonly kind: "app"; readonly entry: WorkspaceEntry; readonly shown: boolean };

/** What the order picks for a workspace from. */
export type WorkspaceFacts = {
	/** The view the address (or a tab's face) names, if any. */
	readonly asked: string | undefined;
	/** The workspace's Opens with (`setView`), if any. */
	readonly opensWith: string | null;
	/** The all-workspace views, in plugin order. */
	readonly wide: readonly WorkspaceEntry[];
	/** Its workspace kind's own views, in order (names of all-workspace views resolved; none while it registers none). */
	readonly own: readonly WorkspaceEntry[];
	readonly app: InheritedApp;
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

/**
 * What the order picks a home view from: the address's view, the install's default (`HomeDefault`'s; `null`: none set,
 * `undefined` while it loads) and the home views by id, in plugin order (the registry's composed value).
 */
export type HomeFacts = {
	readonly asked: string | undefined;
	readonly installDefault: string | null | undefined;
	readonly views: ReadonlyMap<string, { readonly value: HomeEntry }>;
};

/**
 * Which home view `/` shows: loading (the home views or, without a valid asked view, the install's default not known
 * yet), the one it shows, or none (no home view is registered).
 */
export type HomeShowing =
	| { readonly kind: "loading" }
	| { readonly kind: "shown"; readonly entry: HomeEntry }
	| { readonly kind: "none" };

/**
 * What opens: loading (something the choice depends on isn't known yet), a view (`app`: the inherited app, run
 * through the base's app route), the Settings face, or nothing (a person or group no view is registered for).
 */
export type Ordered<E> =
	| { readonly kind: "loading" }
	| { readonly kind: "view"; readonly entry: E; readonly app: boolean }
	| { readonly kind: "settings" }
	| { readonly kind: "none" };

/** The view a workspace opens in, `where` (see the file's head). */
export function orderWorkspace(facts: WorkspaceFacts, where: Where): Ordered<WorkspaceEntry> {
	const offered = workspaceChoices(facts, where);
	if (offered === undefined) return LOADING;
	const pick = (id: string | null | undefined) => offered.find(({ entry }) => entry.view === id);
	const asked = pick(facts.asked) ?? pick(facts.opensWith);
	if (asked !== undefined) return { kind: "view", entry: asked.entry, app: asked.app };
	if (where === "page" && facts.app.kind === "app" && facts.app.shown) {
		return { kind: "view", entry: facts.app.entry, app: true };
	}
	const own = facts.own.find((entry) => nests(entry, where));
	return own === undefined ? SETTINGS : { kind: "view", entry: own, app: false };
}

/**
 * The views a workspace offers `where`, each id once, in the View menu's order: the all-workspace views, its workspace
 * kind's own, the inherited app view where its app shows the workspace; `undefined` while the inherited app is loading.
 */
export function workspaceChoices(
	facts: WorkspaceFacts,
	where: Where,
): readonly { readonly entry: WorkspaceEntry; readonly app: boolean }[] | undefined {
	if (facts.app.kind === "loading") return undefined;
	const app = facts.app.kind === "app" && facts.app.shown ? [facts.app.entry] : [];
	const seen = new Set<string>();
	const offered: { readonly entry: WorkspaceEntry; readonly app: boolean }[] = [];
	for (const [entries, isApp] of [
		[facts.wide, false],
		[facts.own, false],
		[app, true],
	] as const) {
		for (const entry of entries) {
			if (seen.has(entry.view) || !nests(entry, where)) continue;
			seen.add(entry.view);
			offered.push({ entry, app: isApp });
		}
	}
	return offered;
}

/** The view a thing opens in (see the file's head). */
export function orderThing(facts: ThingFacts): Ordered<HostedEntry<HostedThingProps>> {
	const offered = thingChoices(facts);
	const pick = (id: string | null | undefined) => offered.find((entry) => entry.view === id);
	const entry = pick(facts.asked) ?? pick(facts.opensWith) ?? facts.own[0] ?? facts.shared[0];
	return entry === undefined ? SETTINGS : { kind: "view", entry, app: false };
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
	return entry === undefined ? NONE : { kind: "view", entry, app: false };
}

/**
 * The home view `/` shows (see the file's head), each step one keyed read of the home views; only an address without
 * a valid view waits for the default.
 */
export function orderHome(facts: HomeFacts): HomeShowing {
	const byId = (id: string | null | undefined) =>
		id === null || id === undefined ? undefined : facts.views.get(id)?.value;
	const asked = byId(facts.asked);
	if (asked !== undefined) return { kind: "shown", entry: asked };
	if (facts.installDefault === undefined) return LOADING;
	const entry = byId(facts.installDefault) ?? facts.views.values().next().value?.value;
	return entry === undefined ? NONE : { kind: "shown", entry };
}

const LOADING = { kind: "loading" } as const;

const SETTINGS = { kind: "settings" } as const;

const NONE = { kind: "none" } as const;

/** Whether `entry` may open `where`: anywhere on the page, inside a host only when it nests. */
function nests(entry: WorkspaceEntry, where: Where): boolean {
	return where === "page" || entry.nests;
}
