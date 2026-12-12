// The things layer's lists on the page (target §14, §18): one hook per list object of `lists.ts`, `useSelection` for a
// registered Selection (one generic hook, `SelectionList`), and `useLocate`. A workspace's children are its hold's
// (`useWorkspace(id).ref.children`). Each holds its object through `useHeld` (the page's one reference per params) and
// answers loading, failed (the hold itself refused), denied (not present there; for the pickers, no Share there), or
// ready with its rows: a whole list (`WholeHold`: things, the management listing, people, the people and groups
// picker) with every row, one object for every component and screen asking it; a
// paged one (`PagedHold`: the agents picker's read-now pages; a Selection and the archive list, one object per screen,
// `useScreenId` or the `screen` a page-wide caller names) with the rows loaded so far, whether more follow and `more`
// (a window told with no row while more follow asks its next page itself). The page sorts and filters whole lists
// itself (`compareNames`, `matchesWords`). Filters take tokens and the hook sends their names. Hooks only, in the
// base's page code (`/v1/web`).

import {
	BACKGROUND_CONTEXT,
	type Context,
	type GroupId,
	type KindName,
	type ParamsOf,
	type PersonId,
	type Reference,
	reportError,
	type ThingId,
	type WorkspaceId,
	withAbortSignal,
} from "@earendil-works/p4/v1";
import { useScreenId, useWatch } from "@earendil-works/p4/v1/web";
import { useEffect, useMemo, useState } from "react";
import { answerCache } from "./answer-cache.ts";
import { NO_KIND } from "./contract.ts";
import type { ThingInterface } from "./interface.ts";
import type { AnyKind } from "./kind.ts";
import {
	type AgentsAfter,
	AgentsPicker,
	AllGroups,
	AllInviteLinks,
	AllPeople,
	ArchivedList,
	type ArchivedRow,
	InviteLinks,
	type LinkRow,
	type ManagedRow,
	ManagedThingsList,
	PickerList,
	type PickerRow,
	type PiGroupRow,
	type PiLinkRow,
	type PiPersonRow,
	type RolePlaceRow,
	RolePlaces,
	SelectionList,
	ShareList,
	type ShareRow,
	type ThingListRow,
	ThingsList,
} from "./lists.ts";
import { Locate, type LocateAnswer, NOT_ASKED } from "./locate.ts";
import type { Selection, SelectionRow } from "./selection-spec.ts";
import { type HoldAnswer, thingHoldOf, useThingHold } from "./thing-page.ts";
import type { WorkspaceKind } from "./workspace.ts";

/** A whole list as a hook answers it: loading, denied, failed (the host refused the hold), or ready with every row. */
export type WholeHold<R> =
	| { readonly kind: "loading" }
	| { readonly kind: "denied" }
	/** The host refused to hold the list (its params refused): `error` says why; the page goes on. */
	| { readonly kind: "failed"; readonly error: unknown }
	| { readonly kind: "ready"; readonly rows: readonly R[] };

/**
 * A paged list as a hook answers it: a whole list's states, but ready with its rows so far, whether more follow, and
 * `more`.
 */
export type PagedHold<R> =
	| Exclude<WholeHold<R>, { readonly kind: "ready" }>
	| {
			readonly kind: "ready";
			readonly rows: readonly R[];
			readonly moreAfter: boolean;
			/** Loads the next page; `null` when it is in (nothing when nothing follows). */
			readonly more: (context: Context) => Promise<null>;
	  };

/**
 * What a list filter's `kind` takes: a thing kind, a workspace kind or an interface (one name space); its name is
 * sent.
 */
export type ListKind =
	| Pick<AnyKind, "kind" | "name">
	| Pick<ThingInterface, "kind" | "name">
	| Pick<WorkspaceKind, "name" | "info">;

/** Where the things of a list come from: here, above, or both (left out). */
export type ListFrom = "here" | "above";

/**
 * Which screen a paged list belongs to (its list object's `screen`): the history entry's by default (`useScreenId`); a
 * page-wide caller names a fixed one (`"pi.page"`), so its list is the page's and one hold serves it across
 * navigations.
 */
export type ListScreen = { readonly screen?: string };

/**
 * Things linked in `workspace` or coming down to it, that the caller is let in on (`ThingsList`), whole, nearest last
 * (the farthest above first, down the path, those linked here last, ties by key; a page sorts them by name to show
 * them).
 */
export function useThings(
	workspace: WorkspaceId,
	filter: { readonly kind?: ListKind; readonly from?: ListFrom } = {},
): WholeHold<ThingListRow> {
	return useWhole<ThingListRow, typeof ThingsList>(ThingsList, {
		workspace,
		kind: filter.kind?.name ?? NO_KIND,
		from: filter.from ?? "",
	});
}

/**
 * The management listing of `workspace` (`ManagedThingsList`), whole: bare rows too for a Move, Hide or Share holder
 * there; anyone else present gets `useThings`' rows.
 */
export function useManagedThings(
	workspace: WorkspaceId,
	filter: { readonly kind?: ListKind; readonly from?: ListFrom } = {},
): WholeHold<ManagedRow> {
	return useWhole<ManagedRow, typeof ManagedThingsList>(ManagedThingsList, {
		workspace,
		kind: filter.kind?.name ?? NO_KIND,
		from: filter.from ?? "",
	});
}

/**
 * The parties with a role at `workspace`, and on `thing` there when given (`ShareList`, target §11, §14): the people
 * list and Share's, whole.
 */
export function usePeople(workspace: WorkspaceId, options: { readonly thing?: ThingId } = {}): WholeHold<ShareRow> {
	return useWhole<ShareRow, typeof ShareList>(ShareList, { workspace, thing: options.thing ?? ("" as ThingId) });
}

/** Every open invite link in the Pi (`AllInviteLinks`), whole, for its owners: This Pi's All invite links. */
export function useAllInviteLinks(): WholeHold<PiLinkRow> {
	return useWhole<PiLinkRow, typeof AllInviteLinks>(AllInviteLinks, {});
}

/** Every person in the Pi (`AllPeople`), whole, for its owners: This Pi's All people. */
export function useAllPeople(): WholeHold<PiPersonRow> {
	return useWhole<PiPersonRow, typeof AllPeople>(AllPeople, {});
}

/** Every group in the Pi (`AllGroups`), whole, for its owners: This Pi's All groups. */
export function useAllGroups(): WholeHold<PiGroupRow> {
	return useWhole<PiGroupRow, typeof AllGroups>(AllGroups, {});
}

/** The open invite links of `workspace` (`InviteLinks`), whole, for its Admins: Share's links list. */
export function useInviteLinks(workspace: WorkspaceId): WholeHold<LinkRow> {
	return useWhole<LinkRow, typeof InviteLinks>(InviteLinks, { workspace });
}

/**
 * The live workspaces at or below `under` where the caller has a role (`RolePlaces`), of `kinds` (none: any), and with
 * `makes` only where they may make that kind (its make rule over their role there, inherited or their own), whole, by
 * key (a page sorts them by path): the start screen's Where, the places a session can be made in.
 */
export function useRolePlaces(
	under: WorkspaceId,
	filter: { readonly kinds?: readonly Pick<WorkspaceKind, "name">[]; readonly makes?: { readonly name: KindName } },
): WholeHold<RolePlaceRow> {
	// One text for the set, joined by `,` (no kind's name holds one), made again only when the set changes (a source's
	// identity, never a comparison).
	const kinds = useMemo(
		() =>
			(filter.kinds ?? [])
				.map(({ name }) => name)
				.sort()
				.join(","),
		[filter.kinds],
	);
	return useWhole<RolePlaceRow, typeof RolePlaces>(RolePlaces, { under, kinds, makes: filter.makes?.name ?? "" });
}

/**
 * The picker of persons and groups in `workspace` (`PickerList`), whole and live: those the caller may put in or give
 * ticks (`people`) or the groups an invite from here may join (`inviteGroup`); the page filters them by words.
 */
export function usePicker(
	workspace: WorkspaceId,
	filter: { readonly purpose: "people" | "inviteGroup" },
): WholeHold<PickerRow> {
	return useWhole<PickerRow, typeof PickerList>(PickerList, { workspace, purpose: filter.purpose });
}

/**
 * The sessions' agents the picker offers in `workspace` (`AgentsPicker`), never a whole list: the newest first, or by
 * name from `query` (the page debounces it), read a page at a time by its `agents` (its first page at each query and
 * at each hold that goes live, the next at `more`; a repeated key dropped).
 */
export function useAgentsPicker(workspace: WorkspaceId, filter: { readonly query: string }): PagedHold<PickerRow> {
	const hold = useThingHold<typeof AgentsPicker>(AgentsPicker, { workspace });
	return useAgentPages(hold, filter.query);
}

/**
 * The archive list of `workspace` (`ArchivedList`): the archived workspaces anywhere below it that a restore brings
 * back, those the caller would be present in and whose parent they stand at, for a caller present or inert there, the
 * newest archived first, a page at a time.
 */
export function useArchived(workspace: WorkspaceId, options: ListScreen = {}): PagedHold<ArchivedRow> {
	const screen = useView(options);
	const hold = useThingHold<typeof ArchivedList>(ArchivedList, { workspace, screen }, LIST);
	return usePagedHold<ArchivedRow>(hold, useWatch(hold.kind === "ready" ? hold.ref.list : undefined));
}

/**
 * A registered Selection's rows as the caller sees them under `workspace` (`SelectionList`, sending its name), paged;
 * the hold names its list, so its first answer carries the rows. The page merges the rows it keeps open (its open
 * sessions) with these itself.
 */
export function useSelection(
	selection: Pick<Selection, "name">,
	options: { readonly workspace: WorkspaceId } & ListScreen,
): PagedHold<SelectionRow> {
	const screen = useView(options);
	const hold = useThingHold<typeof SelectionList>(
		SelectionList,
		{ screen, selection: selection.name, workspace: options.workspace },
		LIST,
	);
	return usePagedHold<SelectionRow>(hold, useWatch(hold.kind === "ready" ? hold.ref.list : undefined));
}

/**
 * Where one target sits, by id (`Locate`): `thing`, `person` or `group` (at most one) as seen from `workspace`, or the
 * workspace itself; under `under` when it is given. Loading, or the answer: one `denied` for every case no list would
 * show. No target: nothing held, loading (for a component that locates only some of what it shows).
 */
export function useLocate(
	target:
		| {
				readonly workspace: WorkspaceId;
				readonly thing?: ThingId;
				readonly person?: PersonId;
				readonly group?: GroupId;
				readonly under?: WorkspaceId;
		  }
		| undefined,
): { readonly kind: "loading" } | LocateAnswer {
	const params =
		target === undefined
			? undefined
			: {
					workspace: target.workspace,
					thing: target.thing ?? NOT_ASKED.thing,
					person: target.person ?? NOT_ASKED.person,
					group: target.group ?? NOT_ASKED.group,
					under: target.under ?? NOT_ASKED.under,
				};
	const hold = thingHoldOf(useThingHold(Locate, params));
	const located = useWatch(hold.kind === "ready" ? hold.ref.located : undefined);
	if (hold.kind === "denied") return DENIED;
	return located ?? LOADING;
}

/** A paged list's screen: the caller's `screen`, else the history entry's (`useScreenId`, asked either way: a hook). */
export function useView({ screen }: ListScreen): string {
	const entry = useScreenId();
	return screen ?? entry;
}

const LOADING = { kind: "loading" } as const;

const DENIED = { kind: "denied" } as const;

/** Every list object's hold names its rows: the first answer carries them (one round trip, not hold then follow). */
const LIST = { follow: ["list"] } as const;

/** The whole list objects of `lists.ts`: each has a `list` member of all its rows, given by no tick. */
type WholeContract =
	| typeof ThingsList
	| typeof ManagedThingsList
	| typeof ShareList
	| typeof InviteLinks
	| typeof AllInviteLinks
	| typeof AllGroups
	| typeof AllPeople
	| typeof PickerList
	| typeof RolePlaces;

/** `Type(params)` held as a whole list of `R`, its own row (see `WholeHold`). */
function useWhole<R, C extends WholeContract = WholeContract>(Type: C, params: ParamsOf<C>): WholeHold<R> {
	const hold = useThingHold<WholeContract>(Type, params, LIST);
	const list = useWatch(hold.kind === "ready" ? hold.ref.list : undefined);
	if (hold.kind === "refused") return failedOf(hold);
	if (hold.kind === "denied") return DENIED;
	if (hold.kind !== "ready" || list === undefined) return LOADING;
	// Each caller names `Type`'s own row as `R` (`lists.ts`); the union of the list objects can't carry which.
	return wholeOf(list) as WholeHold<R>;
}

/** A whole list's value ready: one answer per value the list tells, shared by every reader. */
const wholeOf = answerCache(
	(list: { readonly rows: readonly unknown[] }): WholeHold<unknown> => ({
		kind: "ready",
		rows: list.rows,
	}),
);

/** A refusal (a hold's, a `more`'s) as a list answers it: one answer per refusal. */
const failedOf = answerCache(
	(refusal: { readonly error: unknown }) => ({ kind: "failed", error: refusal.error }) as const,
);

/** The paged list objects with a list member and `more`, given by no tick. */
type PagedContract = typeof ArchivedList | typeof SelectionList;

/** A paged list's value as its hold's `list` member tells it. */
type PagedValue = { readonly rows: readonly unknown[]; readonly moreAfter: boolean };

/**
 * A paged list object's hold and its list now as a `PagedHold` of its own row `R`. A window told with no row while
 * more follow asks its next page itself, once per such value, and answers `loading` meanwhile, so no empty state is
 * drawn before the rows come: a window's end is a position, and rows sorted past it leave the window (Chord's window,
 * as designed), as every row of a list ordered by place does when a container above them is renamed or moved. A
 * refused `more` answers `failed` until the list tells its next value.
 */
function usePagedHold<R>(hold: HoldAnswer<PagedContract>, list: PagedValue | undefined): PagedHold<R> {
	const ref = hold.kind === "ready" ? hold.ref : undefined;
	const empty = list !== undefined && list.rows.length === 0 && list.moreAfter;
	const [refused, setRefused] = useState<{ readonly list: PagedValue; readonly error: unknown } | undefined>();
	useEffect(() => {
		if (ref === undefined || list === undefined || !empty) return;
		// Never cancelled: a page asked is the list's next whatever the page does meanwhile; its value is told.
		ref.more(BACKGROUND_CONTEXT).catch((error: unknown) => setRefused({ list, error }));
	}, [ref, list, empty]);
	if (hold.kind === "refused") return failedOf(hold);
	if (hold.kind === "denied") return DENIED;
	if (ref === undefined || list === undefined) return LOADING;
	if (refused?.list === list) return failedOf(refused);
	if (empty) return LOADING;
	// Each caller names `Type`'s own row as `R` (`lists.ts`); the union of the list objects can't carry which.
	return pagedOf(list, moreOf(ref)) as PagedHold<R>;
}

/** A paged list's value ready with its reference's `more`: one answer per value, shared by every reader. */
const pagedOf = answerCache(
	(list: PagedValue, more: (context: Context) => Promise<null>): PagedHold<unknown> => ({
		kind: "ready",
		rows: list.rows,
		moreAfter: list.moreAfter,
		more,
	}),
);

/** A paged list reference's `more`: one function per reference. */
const moreOf = answerCache(
	(ref: Reference<PagedContract>) =>
		(context: Context): Promise<null> =>
			ref.more(context),
);

/** The agents' pages read so far for one query: their rows (each key once) and where the next page reads on. */
type AgentPages = { readonly query: string; readonly rows: readonly PickerRow[]; readonly next: AgentsAfter | null };

/**
 * The agents the picker offers for `query`, a page at a time through the held object's `agents`: its first page at
 * each query and at each hold that goes live (a reconnect, a rebind), the next at `more`, rows appended with a
 * repeated key dropped (a session moved across the cursor between pages). The rows of the last query stay shown until
 * the new query's first page is in.
 */
function useAgentPages(hold: HoldAnswer<typeof AgentsPicker>, query: string): PagedHold<PickerRow> {
	const ref = hold.kind === "ready" ? hold.ref : undefined;
	const state = hold.kind === "ready" ? hold.state : undefined;
	const [pages, setPages] = useState<AgentPages | undefined>(undefined);
	useEffect(() => {
		if (ref === undefined || state?.kind !== "live") return;
		const abort = new AbortController();
		ref.agents({ query }, withAbortSignal(abort.signal, BACKGROUND_CONTEXT)).then(
			(page) => {
				if (!abort.signal.aborted) setPages({ query, rows: page.rows, next: page.next });
			},
			(error: unknown) => {
				if (!abort.signal.aborted) reportError("things: the agents' page failed", error, BACKGROUND_CONTEXT);
			},
		);
		return () => abort.abort();
	}, [ref, state, query]);
	if (hold.kind === "refused") return failedOf(hold);
	if (hold.kind === "denied") return DENIED;
	if (ref === undefined || pages === undefined) return LOADING;
	return agentPagesOf(pages, ref, setPages);
}

/**
 * The agents' pages read for a query as the picker answers them: one answer per pages read (a new query's, a page
 * more), its `more` reading the next page into them through `setPages`.
 */
const agentPagesOf = answerCache(
	(
		pages: AgentPages,
		ref: Reference<typeof AgentsPicker>,
		setPages: (update: (now: AgentPages | undefined) => AgentPages | undefined) => void,
	): PagedHold<PickerRow> => ({
		kind: "ready",
		rows: pages.rows,
		moreAfter: pages.next !== null,
		more: async (ctx) => {
			if (pages.next === null) return null;
			const page = await ref.agents({ query: pages.query, after: pages.next }, ctx);
			setPages((now) =>
				now === pages ? { ...pages, rows: appended(pages.rows, page.rows), next: page.next } : now,
			);
			return null;
		},
	}),
);

/** `rows` with `more` after them, a key already shown dropped. */
function appended(rows: readonly PickerRow[], more: readonly PickerRow[]): PickerRow[] {
	const shown = new Set(rows.map(({ partyKey }) => partyKey));
	return [...rows, ...more.filter(({ partyKey }) => !shown.has(partyKey))];
}
