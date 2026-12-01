// The things layer's lists on the page (target §14, §18): one hook per list object of `lists.ts`, and `useLocate`.
// Each holds its object through `useHeld` (the page's one reference per params), for the screen it is on
// (`useScreenId`, or the `screen` a page-wide caller names), and answers loading, failed (the hold itself refused),
// denied (not present there; for the picker, neither Manage people nor Manage
// ticks), or ready with the rows loaded so far, whether more follow, and `more`. Filters take tokens and the hook
// sends their names. Hooks only: the base bundle carries this file through `/v1/web`.

import type { Context, ParamsOf } from "@earendil-works/p4/v1";
import { useScreenId, useWatch } from "@earendil-works/p4/v1/web";
import { useMemo } from "react";
import type { ThingInterface } from "./interface.ts";
import type { AnyKind } from "./kind.ts";
import {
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
} from "./lists.ts";
import { Locate, type LocateAnswer } from "./locate.ts";
import { thingHoldOf, useThingHold } from "./thing-page.ts";
import type { WorkspaceKind } from "./workspace.ts";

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

/** Things the caller may link into `workspace`, whose name's words start with `query`'s (`LinkableList`). */
export function useLinkable(
	workspace: string,
	filter: { readonly of?: ListOf; readonly query?: string } & ListScreen = {},
): ListHold<ThingListRow> {
	const view = useView(filter);
	return useList<ThingListRow, typeof LinkableList>(LinkableList, {
		workspace,
		view,
		of: filter.of?.name ?? "",
		query: filter.query ?? "",
	});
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
 * The picker in `workspace` (`PickerList`): the parties the caller may put in or give ticks (`party`), or the groups an
 * invite from here may join (`inviteGroup`), whose label's words start with `query`'s. The page debounces `query`.
 */
export function usePicker(
	workspace: string,
	filter: { readonly query: string; readonly purpose: "party" | "inviteGroup" } & ListScreen,
): ListHold<PickerRow> {
	const view = useView(filter);
	return useList<PickerRow, typeof PickerList>(PickerList, {
		workspace,
		view,
		query: filter.query,
		purpose: filter.purpose,
	});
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
	| typeof PickerList;

/** `Type(params)` held as a list of `R`, its own row (see `ListHold`). */
function useList<R, C extends ListContract = ListContract>(Type: C, params: ParamsOf<C>): ListHold<R> {
	const hold = useThingHold<ListContract>(Type, params);
	const ref = hold.kind === "ready" ? hold.ref : undefined;
	const list = useWatch(ref?.list);
	if (hold.kind === "refused") return { kind: "failed", error: hold.error };
	if (hold.kind === "denied") return DENIED;
	if (ref === undefined || list === undefined) return LOADING;
	// Each caller names `Type`'s own row as `R` (`lists.ts`); the union of the list objects can't carry which.
	const rows = list.rows as unknown as readonly R[];
	return { kind: "ready", rows, moreAfter: list.moreAfter, more: (ctx) => ref.more(ctx) };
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
