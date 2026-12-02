// The things layer's lists on the page (target §14, §18): one hook per list object of `lists.ts`, `useWorldView` for a
// registered World view (one generic hook, `ViewList`), and `useLocate`.
// Each holds its object through `useHeld` (the page's one reference per params), for the screen it is on
// (`useScreenId`, or the `screen` a page-wide caller names), and answers loading, failed (the hold itself refused),
// denied (not present there; for the picker, neither Manage people nor Manage
// ticks), or ready with the rows loaded so far, whether more follow, and `more`. Filters take tokens and the hook
// sends their names. Hooks only: the base bundle carries this file through `/v1/web`.

import { BACKGROUND_CONTEXT, type Context, type ParamsOf, reportError, withAbortSignal } from "@earendil-works/p4/v1";
import { useScreenId, useWatch } from "@earendil-works/p4/v1/web";
import { useEffect, useMemo, useRef, useState } from "react";
import type { ThingInterface } from "./interface.ts";
import type { AnyKind } from "./kind.ts";
import {
	type AgentsAfter,
	type ChildRow,
	ChildrenList,
	LinkableList,
	type ManagedRow,
	ManagedThingsList,
	type PartyRow,
	PeopleList,
	PickerList,
	type PickerRow,
	RootsList,
	type ThingListRow,
	ThingsList,
	ViewList,
} from "./lists.ts";
import { Locate, type LocateAnswer } from "./locate.ts";
import { type HoldAnswer, thingHoldOf, useThingHold } from "./thing-page.ts";
import type { WorkspaceKind } from "./workspace.ts";
import type { ViewRow, WorldView } from "./world-view-spec.ts";

/**
 * A list as a hook answers it: loading, denied, failed (the host refused the hold), or ready with its rows so far,
 * whether more follow, and `more`.
 */
export type ListHold<R> =
	| { readonly kind: "loading" }
	| { readonly kind: "denied" }
	/** The host refused to hold the list (its params refused): `error` says why; the page goes on. */
	| { readonly kind: "failed"; readonly error: unknown }
	| {
			readonly kind: "ready";
			readonly rows: readonly R[];
			readonly moreAfter: boolean;
			/** Loads the next page; `null` when it is in (nothing when nothing follows). */
			readonly more: (context: Context) => Promise<null>;
	  };

/** What a list filter's `of` takes: a thing kind, a workspace kind or an interface (one name space); its name is sent. */
export type ListOf =
	| Pick<AnyKind, "of" | "name">
	| Pick<ThingInterface, "of" | "name">
	| Pick<WorkspaceKind, "name" | "info">;

/** Where the things of a list come from: here, above, or both (left out). */
export type ListFrom = "here" | "above";

/**
 * Which screen a list belongs to (its list object's `view`): the history entry's by default (`useScreenId`); a
 * page-wide caller names a fixed one (`"p4.page"`: the chrome's switcher), so its list is the page's and one hold
 * serves it across navigations.
 */
export type ListScreen = { readonly screen?: string };

/** Things linked in `workspace` or coming down to it, that the caller is let in on (`ThingsList`). */
export function useThings(
	workspace: string,
	filter: { readonly of?: ListOf; readonly from?: ListFrom } & ListScreen = {},
): ListHold<ThingListRow> {
	const view = useView(filter);
	return useList<ThingListRow, typeof ThingsList>(ThingsList, {
		workspace,
		view,
		of: filter.of?.name ?? "",
		from: filter.from ?? "",
	});
}

/**
 * The management listing of `workspace` (`ManagedThingsList`): bare rows too for a Hide, Link or Manage ticks holder
 * there; anyone else present gets `useThings`' rows.
 */
export function useManagedThings(
	workspace: string,
	filter: { readonly of?: ListOf; readonly from?: ListFrom } & ListScreen = {},
): ListHold<ManagedRow> {
	const view = useView(filter);
	return useList<ManagedRow, typeof ManagedThingsList>(ManagedThingsList, {
		workspace,
		view,
		of: filter.of?.name ?? "",
		from: filter.from ?? "",
	});
}

/**
 * Things the caller may link into `workspace`, whose name's words start with `query`'s (`LinkableList`): one list
 * object, `query` sent as its search.
 */
export function useLinkable(
	workspace: string,
	filter: { readonly of?: ListOf; readonly query?: string } & ListScreen = {},
): ListHold<ThingListRow> {
	const view = useView(filter);
	return useSearchedList<ThingListRow, typeof LinkableList>(
		LinkableList,
		{ workspace, view, of: filter.of?.name ?? "" },
		filter.query ?? "",
	);
}

/** The workspaces right below `workspace`, archived or not (the default), of `kinds` (all when left out). */
export function useChildren(
	workspace: string,
	filter: { readonly archived?: boolean; readonly kinds?: readonly Pick<WorkspaceKind, "name">[] } & ListScreen = {},
): ListHold<ChildRow> {
	const view = useView(filter);
	// One text for the set, made again only when the set changes (a source's identity, never a comparison).
	const kinds = useMemo(() => kindsParam(filter.kinds), [filter.kinds]);
	return useList<ChildRow, typeof ChildrenList>(ChildrenList, {
		workspace,
		view,
		archived: filter.archived ?? false,
		kinds,
	});
}

/** The caller's topmost workspaces, archived or not (the default). */
export function useRoots(filter: { readonly archived?: boolean } & ListScreen = {}): ListHold<ChildRow> {
	const view = useView(filter);
	return useList<ChildRow, typeof RootsList>(RootsList, { view, archived: filter.archived ?? false });
}

/** The parties present in `workspace`, under the people rules (`PeopleList`). */
export function useWorkspacePeople(workspace: string, options: ListScreen = {}): ListHold<PartyRow> {
	const view = useView(options);
	return useList<PartyRow, typeof PeopleList>(PeopleList, { workspace, view });
}

/**
 * The picker in `workspace` (`PickerList`): the persons and groups the caller may put in or give ticks (`people`) or
 * the groups an invite from here may join (`inviteGroup`), one list object with `query` sent as its search (as offered
 * then: not followed); or the sessions' agents (`agents`: the newest first, or by name from `query`), read a page at a
 * time by the list object's `agents` (at each query and `more`; a repeated key dropped), never a list. The page
 * debounces `query`.
 */
export function usePicker(
	workspace: string,
	filter: { readonly query: string; readonly purpose: "people" | "agents" | "inviteGroup" } & ListScreen,
): ListHold<PickerRow> {
	const view = useView(filter);
	const agents = filter.purpose === "agents";
	// The agents' pages are a method of the people's list object: its list is never read then.
	const purpose = filter.purpose === "agents" ? "people" : filter.purpose;
	const hold = useThingHold<typeof PickerList>(PickerList, { workspace, view, purpose });
	useSearch(hold, agents ? undefined : filter.query);
	const people = useWatch(agents || hold.kind !== "ready" ? undefined : hold.ref.list);
	const pages = useAgentPages(hold, agents ? filter.query : undefined);
	return agents ? pages : listHoldOf<PickerRow>(hold, people);
}

/**
 * A registered World view's rows as the caller sees them under `scope` (`ViewList`, sending the view's name): its
 * screen's `since` (0 when left out) and `keep` (none), sent as calls whenever they change and again whenever the hold
 * is live after it was not (its source keeps them, and a new one begins at none): only what differs from none.
 */
export function useWorldView(
	worldView: Pick<WorldView, "name">,
	scope: string,
	options: { readonly since?: number; readonly keep?: readonly string[] } & ListScreen = {},
): ListHold<ViewRow> {
	const view = useView(options);
	const hold = useThingHold<typeof ViewList>(ViewList, { view, worldView: worldView.name, scope });
	const ref = hold.kind === "ready" ? hold.ref : undefined;
	// The reference's state as the hold read it: live again after it was not (a reconnect, a rebind) is a hold whose
	// source may be new (Chord's live state is one object, so the step through another state is what tells it).
	const state = hold.kind === "ready" ? hold.state : undefined;
	const since = options.since ?? 0;
	const keep = options.keep ?? NONE;
	// What the source of the hold live now was sent; none while it is not live.
	const sent = useRef<{ readonly since: number; readonly keep: readonly string[] }>(undefined);
	useEffect(() => {
		if (ref === undefined || state?.kind !== "live") {
			sent.current = undefined;
			return;
		}
		// A hold live anew reads a source that has none: what differs from none is sent again.
		const known = sent.current ?? UNSENT;
		sent.current = { since, keep };
		// Never cancelled: each value sent is the screen's until the next (a call cut off would leave the source behind).
		const failed = (error: unknown) =>
			reportError("things: a World view's screen failed to follow", error, BACKGROUND_CONTEXT);
		if (known.since !== since) ref.since(since, BACKGROUND_CONTEXT).catch(failed);
		if (!sameIds(known.keep, keep)) ref.keep([...keep], BACKGROUND_CONTEXT).catch(failed);
	}, [ref, state, since, keep]);
	return listHoldOf<ViewRow>(hold, useWatch(ref?.list));
}

/** No ids. */
const NONE: readonly string[] = [];

/** What a World view's source has before anything is sent: no `since`, no `keep`. */
const UNSENT = { since: 0, keep: NONE } as const;

/** Whether two id lists are the same, in order (no text built to compare them). */
function sameIds(a: readonly string[], b: readonly string[]): boolean {
	return a === b || (a.length === b.length && a.every((id, i) => id === b[i]));
}

/**
 * Where one target sits, by id (`Locate`): `thing`, `person` or `group` (at most one) as seen from `workspace`, or the
 * workspace itself; under `under` when it is given. Loading, or the answer: one `denied` for every case no list would
 * show. No target: nothing held, loading (for a component that locates only some of what it shows).
 */
export function useLocate(
	target:
		| {
				readonly workspace: string;
				readonly thing?: string;
				readonly person?: string;
				readonly group?: string;
				readonly under?: string;
		  }
		| undefined,
): { readonly kind: "loading" } | LocateAnswer {
	const params =
		target === undefined
			? undefined
			: {
					workspace: target.workspace,
					thing: target.thing ?? "",
					person: target.person ?? "",
					group: target.group ?? "",
					under: target.under ?? "",
				};
	const hold = thingHoldOf(useThingHold(Locate, params));
	const located = useWatch(hold.kind === "ready" ? hold.ref.located : undefined);
	if (hold.kind === "denied") return DENIED;
	return located ?? LOADING;
}

/** A list's `view`: the caller's `screen`, else the history entry's (`useScreenId`, asked either way: a hook). */
export function useView({ screen }: ListScreen): string {
	const entry = useScreenId();
	return screen ?? entry;
}

const LOADING = { kind: "loading" } as const;

const DENIED = { kind: "denied" } as const;

/** The list objects of `lists.ts`: each has a `list` member of its rows and `more`, given by no tick. */
type ListContract =
	| typeof ThingsList
	| typeof ManagedThingsList
	| typeof LinkableList
	| typeof ChildrenList
	| typeof RootsList
	| typeof PeopleList
	| typeof PickerList
	| typeof ViewList;

/** `Type(params)` held as a list of `R`, its own row (see `ListHold`). */
function useList<R, C extends ListContract = ListContract>(Type: C, params: ParamsOf<C>): ListHold<R> {
	const hold = useThingHold<ListContract>(Type, params);
	return listHoldOf<R>(hold, useWatch(hold.kind === "ready" ? hold.ref.list : undefined));
}

/** A list object's hold and its list now as a `ListHold` of its own row `R`. */
function listHoldOf<R>(
	hold: HoldAnswer<ListContract>,
	list: { readonly rows: readonly unknown[]; readonly moreAfter: boolean } | undefined,
): ListHold<R> {
	if (hold.kind === "refused") return { kind: "failed", error: hold.error };
	if (hold.kind === "denied") return DENIED;
	if (hold.kind !== "ready" || list === undefined) return LOADING;
	const { ref } = hold;
	// Each caller names `Type`'s own row as `R` (`lists.ts`); the union of the list objects can't carry which.
	const rows = list.rows as unknown as readonly R[];
	return { kind: "ready", rows, moreAfter: list.moreAfter, more: (ctx) => ref.more(ctx) };
}

/** `Type(params)` held as a list of `R` (`useList`), searched for `query` (`useSearch`). */
function useSearchedList<R, C extends typeof LinkableList | typeof PickerList>(
	Type: C,
	params: ParamsOf<C>,
	query: string,
): ListHold<R> {
	const hold = useThingHold<typeof LinkableList | typeof PickerList>(Type, params);
	useSearch(hold, query);
	return listHoldOf<R>(hold, useWatch(hold.kind === "ready" ? hold.ref.list : undefined));
}

/**
 * Sends `query` (none: nothing) as the held list's search: at each new query and again at each hold that goes live
 * after a reload or a reconnect (the server's object keeps no query across a restart); the first live hold's source has
 * none yet, so an empty query is not sent then.
 */
function useSearch(hold: HoldAnswer<typeof LinkableList | typeof PickerList>, query: string | undefined): void {
	const ref = hold.kind === "ready" ? hold.ref : undefined;
	// The reference's state as the hold read it (one subscription: a second one to the same state would render the hook
	// once more at every change of it, for nothing).
	const state = hold.kind === "ready" ? hold.state : undefined;
	// What was sent last, and for which hold state: a hold's first live state reads a source that has no query yet.
	const sent = useRef<{ readonly state: unknown; readonly query: string } | undefined>(undefined);
	useEffect(() => {
		if (query === undefined || ref?.search === undefined || state?.kind !== "live") return;
		const last = sent.current;
		sent.current = { state, query };
		if (last === undefined ? query === "" : last.state === state && last.query === query) return;
		const abort = new AbortController();
		ref.search(query, withAbortSignal(abort.signal, BACKGROUND_CONTEXT)).catch((error: unknown) => {
			if (!abort.signal.aborted) reportError("things: a list's search failed", error, BACKGROUND_CONTEXT);
		});
		return () => abort.abort();
	}, [ref, state, query]);
}

/** The agents' pages read so far for one query: their rows (each key once) and where the next page reads on. */
type AgentPages = { readonly query: string; readonly rows: readonly PickerRow[]; readonly next: AgentsAfter | null };

/**
 * The agents the picker offers for `query` (none: nothing read), a page at a time through the held list object's
 * `agents`: its first page at each query and at each hold that goes live, the next at `more`, rows appended with a
 * repeated key dropped (a session moved across the cursor between pages). The rows of the last query stay shown until
 * the new query's first page is in.
 */
function useAgentPages(hold: HoldAnswer<typeof PickerList>, query: string | undefined): ListHold<PickerRow> {
	const ref = hold.kind === "ready" ? hold.ref : undefined;
	const state = hold.kind === "ready" ? hold.state : undefined;
	const [pages, setPages] = useState<AgentPages | undefined>(undefined);
	useEffect(() => {
		if (query === undefined || ref === undefined || state?.kind !== "live") return;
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
	if (hold.kind === "refused") return { kind: "failed", error: hold.error };
	if (hold.kind === "denied") return DENIED;
	if (ref === undefined || pages === undefined) return LOADING;
	const shown = pages;
	return {
		kind: "ready",
		rows: shown.rows,
		moreAfter: shown.next !== null,
		more: async (ctx) => {
			if (shown.next === null) return null;
			const page = await ref.agents({ query: shown.query, after: shown.next }, ctx);
			setPages((now) =>
				now === shown ? { ...shown, rows: appended(shown.rows, page.rows), next: page.next } : now,
			);
			return null;
		},
	};
}

/** `rows` with `more` after them, a key already shown dropped. */
function appended(rows: readonly PickerRow[], more: readonly PickerRow[]): PickerRow[] {
	const shown = new Set(rows.map(({ key }) => key));
	return [...rows, ...more.filter(({ key }) => !shown.has(key))];
}

/** A set of workspace kinds as a list's param: their names sorted, joined by `/` (a name never holds `/`). */
export function kindsParam(kinds: readonly Pick<WorkspaceKind, "name">[] | undefined): string {
	return kinds === undefined
		? ""
		: kinds
				.map(({ name }) => name)
				.sort()
				.join("/");
}
