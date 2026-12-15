// The view order on the page (target §21): the hooks gathering what decides which view a target opens in.
// Every input is followed live, so a view registered or gone, an Opens with changed or a revoke re-decides at once.

import type { Contract, KindName, MessageData, TableItem, ThingId, ViewId, WorkspaceId } from "@earendil-works/p4/v1";
import { type Read, type Target, useRegistry } from "@earendil-works/p4/v1/web";
import { useCallback, useMemo } from "react";
import { NO_READ } from "../api/v1/web/access.ts";
import { LOADING, UNAVAILABLE } from "../api/v1/web/held.ts";
import { type NotReady, useLocate } from "./lists-page.ts";
import { locatedThing } from "./locate.ts";
import {
	type HostedThingProps,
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

/**
 * A view the order picked for a target, by what it shows: a workspace's, a thing's (each with the kind `of` the target
 * it was offered for: view ids are one target's choices, not unique across kinds), a person's, a group's.
 */
export type Shown =
	| { readonly kind: "workspace"; readonly of: KindName; readonly entry: WorkspaceEntry }
	| { readonly kind: "thing"; readonly of: KindName; readonly entry: HostedEntry<HostedThingProps> }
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
			return SETTINGS;
		case "workspace": {
			const ordered = orderWorkspace(facts.facts, where);
			return ordered.kind === "view"
				? { kind: "view", shown: { kind: "workspace", of: facts.facts.kind, entry: ordered.entry } }
				: ordered;
		}
		case "thing": {
			const ordered = orderThing(facts.facts);
			return ordered.kind === "view"
				? { kind: "view", shown: { kind: "thing", of: facts.of, entry: ordered.entry } }
				: ordered;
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
			return [SETTINGS];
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
	/** A thing's bare row (not let in), the reader managing it there (Move, Hide, Share): its Settings face. */
	| { readonly kind: "bare" }
	| { readonly kind: "workspace"; readonly facts: WorkspaceFacts }
	| { readonly kind: "thing"; readonly of: KindName; readonly facts: ThingFacts }
	| {
			readonly kind: "person";
			readonly facts: { readonly asked: string | undefined; readonly views: readonly PersonEntry[] };
	  }
	| {
			readonly kind: "group";
			readonly facts: { readonly asked: string | undefined; readonly views: readonly GroupEntry[] };
	  };

/** What the order reads of a workspace. */
const INFO = ["info"] as const;

const SETTINGS = { kind: "settings" } as const;

const BARE = { kind: "bare" } as const;

/**
 * The facts of `owner` (none: loading, nothing held): every hook is called for every target (a target's kind may
 * change between renders), each holding only what it needs. One object while what they are made of stays: the target
 * counts by its kind (its ids reach them through the holds), so an inline target named again each render changes
 * nothing.
 */
function useFacts(owner: Target | undefined, asked: string | undefined): Facts {
	const located = useLocate(owner === undefined || owner.kind === "workspace" ? undefined : owner);
	const bare = owner?.kind === "thing" && locatedThing(located)?.letIn === false;
	// A workspace owner's own workspace, read for its info; a bare row's, whose workspace ticks there decide its
	// Settings face, read for nothing.
	const ownHold = useWorkspace(owner?.kind === "workspace" ? owner.workspace : undefined, INFO);
	const bareHold = useWorkspace(bare ? owner.workspace : undefined, NO_READ);
	// The bare row's workspace hold where it can't be had (loading, unavailable, failed): what the order answers then.
	const bareRefused = bareHold.kind === "ready" ? undefined : bareHold;
	// The own workspace's hold, where it can't be had: what the order answers for it, word for word.
	const refused = ownHold.kind === "unavailable" || ownHold.kind === "failed" ? ownHold : undefined;
	const info = ownHold.kind === "ready" ? ownHold.held.data.info : undefined;
	const views = useViewRegistries();
	const kind = owner?.kind;
	return useMemo(
		() => factsOf(kind, asked, located, bareRefused, refused, info, views),
		[kind, asked, located, bareRefused, refused, info, views],
	);
}

/** The view registries the order reads (each `undefined` while it loads). */
export type ViewRegistries = {
	readonly workspacePages: ReadonlyMap<string, TableItem<WorkspacePage>> | undefined;
	readonly wide: RegisteredWorkspaceViews | undefined;
	readonly thingPages: ReadonlyMap<string, TableItem<ThingPage>> | undefined;
	readonly persons: ReadonlyMap<string, TableItem<PersonEntry>> | undefined;
	readonly groups: ReadonlyMap<string, TableItem<GroupEntry>> | undefined;
};

/** The facts of a target of kind `kind` from what `useFacts` gathered. */
function factsOf(
	kind: Target["kind"] | undefined,
	asked: string | undefined,
	located: ReturnType<typeof useLocate>,
	bareRefused: NotReady | undefined,
	refused: NotReady | undefined,
	info: WorkspaceInfo | undefined,
	{ workspacePages, wide, thingPages, persons, groups }: ViewRegistries,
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
			// A bare row is only a manager's (Move, Hide or Share on it there: the management listing).
			if (!row.letIn) return bareRefused ?? BARE;
			if (thingPages === undefined) return LOADING;
			return { kind: "thing", of: row.kind, facts: thingFactsOf(row, asked, thingPages) };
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

/** The view registries, followed live: one object while none changes. */
export function useViewRegistries(): ViewRegistries {
	const workspacePages = useRegistry(WorkspacePages);
	const wide = useRegistry(WorkspaceViews);
	const thingPages = useRegistry(ThingPages);
	const persons = useRegistry(PersonViews);
	const groups = useRegistry(GroupViews);
	return useMemo(
		() => ({ workspacePages, wide, thingPages, persons, groups }),
		[workspacePages, wide, thingPages, persons, groups],
	);
}

/**
 * `shown`, a view the page drew, as `views` offer it now to a target like the one it was picked for (its kind's
 * choices on the page, `workspaceChoices` and `thingChoices`; a person's or group's views): itself while its entry is
 * still offered, the entry offered for its id now where it was replaced, `undefined` where its id is offered no more
 * (another kind's view of the same id never stands in), `"loading"` while a registry it needs loads.
 */
export function liveShown(shown: Shown, views: ViewRegistries): Shown | undefined | "loading" {
	const id = shown.entry.id;
	switch (shown.kind) {
		case "workspace": {
			const { workspacePages, wide } = views;
			if (workspacePages === undefined || wide === undefined) return "loading";
			const own = ownViews(workspacePages.get(shown.of)?.value.views ?? [], wide.byId);
			const facts = { asked: undefined, opensWith: null, kind: shown.of, wide, own };
			const entry = workspaceChoices(facts, "page").find((each) => each.id === id);
			return entry === shown.entry ? shown : entry && { kind: "workspace", of: shown.of, entry };
		}
		case "thing": {
			if (views.thingPages === undefined) return "loading";
			const own = views.thingPages.get(shown.of)?.value.views ?? [];
			const entry = thingChoices({ asked: undefined, opensWith: null, own }).find((each) => each.id === id);
			return entry === shown.entry ? shown : entry && { kind: "thing", of: shown.of, entry };
		}
		case "person": {
			if (views.persons === undefined) return "loading";
			const entry = views.persons.get(id)?.value;
			return entry === shown.entry ? shown : entry && { kind: "person", entry };
		}
		case "group": {
			if (views.groups === undefined) return "loading";
			const entry = views.groups.get(id)?.value;
			return entry === shown.entry ? shown : entry && { kind: "group", entry };
		}
	}
}

/** What a thing's row tells the order: its kind and its Opens with. */
export type ThingRowFacts = {
	readonly kind: KindName;
	readonly view: ViewId | null;
	/** `false`: a management row (the reader isn't let in on it): it opens its Settings face. */
	readonly letIn?: boolean;
};

/** The order's facts for a thing of `row`'s facts, `asked` the address's view: its kind's views. */
function thingFactsOf(
	row: ThingRowFacts,
	asked: string | undefined,
	thingPages: ReadonlyMap<string, TableItem<ThingPage>>,
): ThingFacts {
	return { asked, opensWith: row.view, own: thingPages.get(row.kind)?.value.views ?? [] };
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
	return useCallback(
		(workspace: WorkspaceId, thing: ThingId, row: ThingRowFacts) => {
			const target: Target = { kind: "thing", workspace, thing };
			if (row.letIn === false) {
				links.open(target, SETTINGS);
				return;
			}
			if (drawing !== undefined || thingPages === undefined) {
				links.open(target);
				return;
			}
			const ordered = orderThing(thingFactsOf(row, undefined, thingPages));
			links.open(target, ordered.kind === "view" ? { kind: "view", view: ordered.entry.id } : SETTINGS);
		},
		[links, drawing, thingPages],
	);
}

/**
 * What the workspace view `asked` names (an address's `?view=`) reads, found among every workspace kind's own views and
 * the all-workspace views (view ids carry their plugin's name), indexed once per registry value: what the page host's
 * first hold of the address's workspace reads, so the view's members come with its first answer; `undefined` for none,
 * or while the registries load.
 */
export function useAskedWorkspaceRead(asked: string | undefined): Read<typeof Workspace> | undefined {
	const workspacePages = useRegistry(WorkspacePages);
	const wide = useRegistry(WorkspaceViews);
	const byView = useMemo(() => {
		const index = new Map<string, Read<typeof Workspace>>();
		for (const { value } of workspacePages?.values() ?? []) {
			for (const own of value.views)
				if (own.kind === "own" && !index.has(own.entry.id)) index.set(own.entry.id, own.entry.read);
		}
		for (const { value } of wide?.byId.values() ?? []) if (!index.has(value.id)) index.set(value.id, value.read);
		return index;
	}, [workspacePages, wide]);
	return asked === undefined ? undefined : byView.get(asked);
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
