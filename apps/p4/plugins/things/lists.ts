// The things layer's lists (target §14), shared through `/v1`: each list's rows, and its list object, one per screen
// (`view`: the screen's id, `useScreenId`), admitted for the caller present in its workspace (`RootsList`: any person;
// `PickerList`: Manage people or Manage ticks there), its rows a Chord list (`listOf`) a screen loads more of. Filters
// are flat params: a kind's or interface's name (`of`, `""`: any), where things come from (`from`), the workspace
// kinds (`kinds`, their sorted names joined by `/`). A registered World view is one list object per screen too
// (`ViewList`, named by the view's registered name). The server side (who sees what) is the things layer's World
// (ERNDL-1379); the page side is `lists-page.ts`.
//
// Import order: `/v1` is the entry (see `contract.ts`).

import {
	arr,
	bool,
	int,
	listOf,
	method,
	nul,
	num,
	obj,
	oneOf,
	opt,
	ordered,
	remote,
	type Schema,
	Server,
	type Static,
	str,
	union,
} from "@earendil-works/p4/v1";
import { Origin, Party } from "./contract.ts";
import { ViewRow } from "./world-view-spec.ts";

/**
 * A search query's wire bound: a name is at most 200 characters, so a query saying something about one is never
 * longer. A page's search field carries it as its `maxLength`, so typed or pasted text never exceeds it.
 */
export const QUERY_MAX = 200;

/** A search query, bounded (see `QUERY_MAX`). */
const Query = str({ max: QUERY_MAX });

/**
 * A thing as a list shows it to the caller: its id, kind and the interface the kind implements (`""`: none), its name
 * and `sort` (the name folded: case and accents dropped, so "apple" sorts before "Zebra"), the view it opens with
 * (`null`: none), where it comes from (`Origin`, under the hidden-names rule), whether it is hidden here (only a Hide
 * holder sees such a row), whether its kind's plugin is installed (`available`), whether the caller is let in on it
 * (`letIn`: `false` only in the management listing, a bare row) and whether it is a fixed thing of its workspace
 * (`fixed`: no Remove, Delete or Move; target §8).
 */
export const ThingListRow = obj(thingRow());

/** A thing row's fields (see `ThingListRow`), which the management listing's row extends. */
function thingRow() {
	return {
		thing: str(),
		kind: str(),
		implements: str(),
		name: str(),
		sort: str(),
		view: union([str(), nul()]),
		from: Origin,
		hidden: bool(),
		available: bool(),
		letIn: bool(),
		fixed: bool(),
	};
}

/** A thing as a list shows it (see `ThingListRow`). */
export type ThingListRow = Static<typeof ThingListRow>;

/**
 * A row of the management listing: a thing row, bare (`letIn: false`) where the caller isn't let in on it, and
 * `onlyHere`: for a Link holder here, whether this is the thing's only link (Delete, not Remove from here), `false`
 * for everyone else; it never says where else it is linked.
 */
export const ManagedRow = obj({ ...thingRow(), onlyHere: bool() });

/** A row of the management listing (see `ManagedRow`). */
export type ManagedRow = Static<typeof ManagedRow>;

/**
 * A workspace right below, as a list shows it: its id, workspace kind, name and `sort` (its name folded). Whether it is
 * archived is the list's (`ChildrenList`'s and `RootsList`'s `archived`): a workspace anyone holds is live.
 */
export const ChildRow = obj({ workspace: str(), kind: str(), name: str(), sort: str() });

/** A workspace right below (see `ChildRow`). */
export type ChildRow = Static<typeof ChildRow>;

/**
 * A party present in a workspace, as Who is here shows it: the party, its key (`partyKey`), its label under the
 * hidden-names rule (`""` for an agent the caller may not name: `unnamed`, the page says "an agent"; such rows come
 * after the named ones), `sort` (the label folded), where it was put in (nearest at or above) and whether it is hidden
 * here (only a Manage people holder sees such a row; hidden rows come last).
 */
export const PartyRow = obj({
	party: Party,
	key: str(),
	label: str(),
	unnamed: bool(),
	sort: str(),
	from: Origin,
	hidden: bool(),
});

/** A party present in a workspace (see `PartyRow`). */
export type PartyRow = Static<typeof PartyRow>;

/**
 * A party the picker offers: the party, its key (`partyKey`), its label (`""` and `unnamed` for an agent the caller may
 * not name, after the named ones), `sort` (the label folded) and `rank`, what orders the rows before them: 0, but for
 * the agents' newest first (an empty search), where it is the session's activity negated.
 */
export const PickerRow = obj({ party: Party, key: str(), label: str(), unnamed: bool(), sort: str(), rank: num() });

/** A party the picker offers (see `PickerRow`). */
export type PickerRow = Static<typeof PickerRow>;

/**
 * The lists' orders, as their sources keep their rows (the World's): hidden rows last, unnamed
 * agents after the named parties, then by the folded name or label, the id breaking ties.
 */
export const ThingRowOrder = ordered(ThingListRow, { key: ["thing"], order: ["hidden", "sort", "thing"] });
export const ManagedRowOrder = ordered(ManagedRow, { key: ["thing"], order: ["hidden", "sort", "thing"] });
export const ChildRowOrder = ordered(ChildRow, { key: ["workspace"], order: ["sort", "workspace"] });
export const PartyRowOrder = ordered(PartyRow, { key: ["key"], order: ["hidden", "unnamed", "sort", "key"] });
export const PickerRowOrder = ordered(PickerRow, { key: ["key"], order: ["rank", "unnamed", "sort", "key"] });

/** Where things in a list come from: here, above, or both (`""`). */
const From = oneOf("", "here", "above");

/** A list object's members: its rows, and a page more. */
function listMembers<T>(row: Schema<T>) {
	return { state: { list: listOf(row) }, methods: { more: method() } };
}

/** Things linked in `workspace` or coming down to it, that the caller is let in on (target §14, `useThings`). */
export const ThingsList = remote("things.things-list", {
	version: 1,
	params: { workspace: str(), view: str(), of: str(), from: From },
	hostAddress: () => Server(),
	admission: obj({}),
	...listMembers(ThingListRow),
});

/**
 * Everything linked in `workspace` or coming down to it, bare rows too, for a Hide, Link or Manage ticks holder there;
 * for anyone else present `ThingsList`'s rows (target §14, the management listing, `useManagedThings`).
 */
export const ManagedThingsList = remote("things.managed-things-list", {
	version: 1,
	params: { workspace: str(), view: str(), of: str(), from: From },
	hostAddress: () => Server(),
	admission: obj({}),
	...listMembers(ManagedRow),
});

/**
 * Things the caller may link into `workspace`: let in where they are linked now, with Link there and here, not hidden
 * on the way; once searched (`search`), those whose name's words start with the query's (`useLinkable`). One object
 * per open list: a search is a call, never another object.
 */
export const LinkableList = remote("things.linkable-list", {
	version: 1,
	params: { workspace: str(), view: str(), of: str() },
	hostAddress: () => Server(),
	admission: obj({}),
	state: { list: listOf(ThingListRow) },
	methods: { more: method(), search: method(Query) },
});

/** The workspaces right below `workspace` the caller is present in, archived or not, of `kinds` (`""`: any). */
export const ChildrenList = remote("things.children-list", {
	version: 1,
	params: { workspace: str(), view: str(), archived: bool(), kinds: str() },
	hostAddress: () => Server(),
	admission: obj({}),
	...listMembers(ChildRow),
});

/** The caller's topmost workspaces (an owner's: Pi), archived or not (`useRoots`). */
export const RootsList = remote("things.roots-list", {
	version: 1,
	params: { view: str(), archived: bool() },
	hostAddress: () => Server(),
	admission: obj({}),
	...listMembers(ChildRow),
});

/** The parties present in `workspace` (persons, groups, named agents), under the people rules (`useWorkspacePeople`). */
export const PeopleList = remote("things.people-list", {
	version: 1,
	params: { workspace: str(), view: str() },
	hostAddress: () => Server(),
	admission: obj({}),
	...listMembers(PartyRow),
});

/** Where the agents' pages read on: the last session line a page read, by the walk's order (`PickerList.agents`). */
export const AgentsAfter = obj({ workspace: str(), sort: str(), touchedAt: int() });

/** Where the agents' pages read on (see `AgentsAfter`). */
export type AgentsAfter = Static<typeof AgentsAfter>;

/** One page of the agents the picker offers, read now: its rows, and where the next page reads on (`null`: the end). */
export const AgentsPage = obj({ rows: arr(PickerRow), next: union([AgentsAfter, nul()]) });

/**
 * The picker (`usePicker`), for a Manage people or Manage ticks holder in `workspace`: the persons and groups they may
 * put in or give ticks (`purpose: "people"`) or the groups an invite from here may join (`"inviteGroup"`), as offered
 * when the list read them or at the last `search` (the people's and groups' whose words start with the query's), never
 * followed: a pick no longer offered is refused by the write. The sessions' agents are never a list (tens of thousands
 * in a team): `agents` reads one page now, the newest first or by name from the query (whose name starts with it),
 * from `after`; nothing is held between pages.
 */
export const PickerList = remote("things.picker-list", {
	version: 1,
	params: { workspace: str(), view: str(), purpose: oneOf("people", "inviteGroup") },
	hostAddress: () => Server(),
	admission: obj({}),
	state: { list: listOf(PickerRow) },
	methods: {
		more: method(),
		search: method(Query),
		agents: method(obj({ query: Query, after: opt(AgentsAfter) }), AgentsPage),
	},
});

/**
 * A page's id set's wire bound (things-decisions 167): the rows one screen keeps whatever its view's `where` says (its
 * open sessions, a tab per target until closed). The ids are kept by one screen's view and each costs a touch when
 * it changes; a screen holds far fewer.
 */
export const KEEP_MAX = 10_000;

/**
 * One screen's list of a registered World view (`useWorldView`; target §14, "World views"): `worldView` its registered
 * name, `scope` the workspace it is under, the viewer the caller (a person present in `scope`; a view selecting thing
 * kinds an owner's only; an unknown name denied). Its `since` and `keep` are the screen's, sent as calls (an array is
 * no param) and kept by its source until the next: `since` the time its `since` conditions compare with, `keep` the
 * ids it keeps whatever `where` says.
 */
export const ViewList = remote("things.view-list", {
	version: 1,
	params: { view: str(), worldView: str(), scope: str() },
	hostAddress: () => Server(),
	admission: obj({}),
	state: { list: listOf(ViewRow) },
	methods: {
		more: method(),
		since: method(int({ min: 0 })),
		keep: method(arr(str({ max: 100 }), { max: KEEP_MAX })),
	},
});
