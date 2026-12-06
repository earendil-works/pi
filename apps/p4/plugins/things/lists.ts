// The things layer's lists (target §14), shared through `/v1`: each list's rows in the one row shape (every row has its
// `id` and `name`; where it comes from or sits is an id), and its list object. A whole list (things, the management
// listing, people, Share's list and its invite links, the people and groups picker, the linkable list) is one object per question and caller, shared by
// every component and screen asking it (no screen id): its rows come whole and then as row diffs, in its order (the
// things lists nearest last by each row's `level`, the rest by key; a page sorts by name with `compareNames` of
// `/v1/web`). A paged list (a Selection, the archived fold) keeps its order fields and one object per screen (`screen`:
// the screen's id, `useScreenId`), its rows a window a screen loads more of. The agents picker reads pages now
// (`agents`): no window, no screen id, one object per workspace and caller. A workspace's children are its `Workspace`
// hold's (`children`, `workspace.ts`). Filters are flat params: a kind's or interface's name (`kind`, `""`: any), where
// things come from (`from`). Admitted for the caller present in its workspace (`PickerList` and `AgentsPicker`: Manage
// people or Manage ticks there; the archived fold: present or inert there). The server side (who sees what) is the
// things layer's World; the page side is `lists-page.ts`.
//
// Import order: `/v1` is the entry (see `contract.ts`).

import {
	arr,
	bool,
	EpochMs,
	GroupId,
	int,
	KindName,
	listOf,
	lit,
	method,
	nul,
	num,
	obj,
	oneOf,
	opt,
	ordered,
	PartyKey,
	PersonId,
	PluginName,
	Server,
	SessionId,
	type Static,
	str,
	ThingId,
	union,
	type ViewId,
	WorkspaceId,
} from "@earendil-works/p4/v1";
import { ATTENTION, Party, RowMarks, RowSummary } from "./contract.ts";
import type { InviteId } from "./people.ts";
import { thingsPlugin } from "./plugin.ts";
import { Rung } from "./rungs.ts";
import { SelectionRow } from "./selection-spec.ts";

/**
 * A search query's wire bound: a name is at most 200 characters, so a query saying something about one is never longer.
 */
export const QUERY_MAX = 200;

/** A search query, bounded (see `QUERY_MAX`). */
const Query = str({ max: QUERY_MAX });

/**
 * A thing as a list shows it to the caller: its id, kind and the interface the kind implements (`""`: none), its name,
 * the view it opens with (`null`: none), the workspace it comes from (`null`: linked here; else the workspace above, on
 * the caller's own path, whose name their crumbs show) and that workspace's `level` (its depth on the path: Pi 0, the
 * list's own workspace the deepest; what the things lists are ordered by, nearest last), whether it is hidden here
 * (only a Hide holder sees such a row), whether its kind's plugin is installed (`available`), whether the caller is let
 * in on it (`letIn`: `false` only in the management listing, a bare row) and whether it is a fixed thing of its
 * workspace (`fixed`: no Remove, Delete or Move; target §8).
 */
export const ThingListRow = obj(thingRow());

/** A thing row's fields (see `ThingListRow`), which the management listing's row extends. */
function thingRow() {
	return {
		thing: ThingId,
		kind: KindName,
		implements: KindName,
		name: str(),
		view: union([str<ViewId>(), nul()]),
		from: union([WorkspaceId, nul()]),
		level: int(),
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
 * How the caller stands at a workspace a list shows: present (its facts and every mark the caller has on it) or inert
 * (on a path to where they are present, not present there: its id, kind and name only; target §8).
 */
export const ChildPresence = union([
	obj({
		kind: lit("present"),
		touchedAt: EpochMs,
		attention: oneOf(...ATTENTION),
		summary: RowSummary,
		marks: RowMarks,
	}),
	obj({ kind: lit("inert") }),
]);

/** How the caller stands at a workspace a list shows (see `ChildPresence`). */
export type ChildPresence = Static<typeof ChildPresence>;

/**
 * A workspace right below, as `Workspace.children` shows it: its id, workspace kind, name and how the caller stands
 * there (`presence`). Whether it is archived is the archived fold's: a workspace anyone holds is live.
 */
export const ChildRow = obj({ workspace: WorkspaceId, kind: KindName, name: str(), presence: ChildPresence });

/** A workspace right below (see `ChildRow`). */
export type ChildRow = Static<typeof ChildRow>;

/**
 * A workspace below, at any depth, as `DescendantsList` shows it: its id, workspace kind and name, and its `path`, the
 * workspace ids from Pi down to it (ids aren't secret: an address names them), so opening it needs no lookup.
 */
export const DescendantRow = obj({ workspace: WorkspaceId, kind: KindName, name: str(), path: arr(WorkspaceId) });

/** A workspace below (see `DescendantRow`). */
export type DescendantRow = Static<typeof DescendantRow>;

/**
 * A party present in a workspace, as Who is here shows it: its key (`partyKey`), the party, its name under
 * the hidden-names rule (`""` for an agent the caller may not name: `unnamed`, the page says "an agent"), where it was
 * put in (`null`: here; else the workspace above, nearest at or above, on the caller's own path), whether it is
 * hidden here (only a Manage people holder sees such a row), whether it is an owner (`owner`: a person with the
 * owner flag, present everywhere by the owner route, so their row comes from Pi and is never hidden), and whether it
 * is the workspace's own Guests group (`guests`: everyone who joined by its guest links; Who is here asks before taking
 * it out).
 */
export const PartyRow = obj({ ...partyRowFields(), owner: bool(), guests: bool() });

/** A party row's fields but `owner` and `guests` (see `PartyRow`), which a move's lost party has too (`moves.ts`). */
export function partyRowFields() {
	return {
		partyKey: PartyKey,
		party: Party,
		name: str(),
		unnamed: bool(),
		from: union([WorkspaceId, nul()]),
		hidden: bool(),
	};
}

/** A party present in a workspace (see `PartyRow`). */
export type PartyRow = Static<typeof PartyRow>;

/**
 * Who set a role row, as Share's "Why?" names them (target §11, under the hidden-names rule): a person (their name now),
 * a session's agents (`""` and `unnamed` for an agent the reader may not name), the system (`as`: the owner flag's
 * row, a maker's, a session's own agents'), an automated source (a plugin), or a person since removed ("someone
 * removed"). A row an invite link wrote names the link's maker. Display only: no cleanup reads it.
 */
export const ShareBy = union([
	obj({ kind: lit("person"), person: PersonId, name: str() }),
	obj({ kind: lit("agent"), session: SessionId, name: str(), unnamed: bool() }),
	obj({ kind: lit("system"), as: oneOf("owner", "maker", "own-agents") }),
	obj({ kind: lit("plugin"), plugin: PluginName }),
	obj({ kind: lit("removed") }),
]);

/** Who set a role row (see `ShareBy`). */
export type ShareBy = Static<typeof ShareBy>;

/**
 * A party with a role at a workspace (or on a thing there), as Share and the people list show it (target §11, §14):
 * its key (`partyKey`), the party, its name under the hidden-names rule (`""` and `unnamed` for an agent the reader
 * may not name: the page says "an agent"), its rung there (`role`, `roleAt`) with the plugin roles its row adds
 * (`extras`), where the row that decides sits (`from`: `null` on the list's own target, the thing when one is asked,
 * else the workspace; otherwise the workspace above it was set at, on the reader's own path), who set that row
 * (`by`), what it would have without a row here (`inherited`: its rung from above and where that row sits, `null`:
 * nothing from above; Share's "Use inherited (Editor from P)"), and whether it is an owner (`owner`: the locked Admin
 * row at Pi, listed for every reader).
 */
export const ShareRow = obj({
	partyKey: PartyKey,
	party: Party,
	name: str(),
	unnamed: bool(),
	role: Rung,
	extras: arr(str()),
	from: union([WorkspaceId, nul()]),
	by: ShareBy,
	inherited: union([obj({ role: Rung, from: WorkspaceId }), nul()]),
	owner: bool(),
});

/** A party with a role (see `ShareRow`). */
export type ShareRow = Static<typeof ShareRow>;

/** How often an invite link may be used: a count, or `unlimited` (target §10). */
export const InviteUses = union([int({ min: 1 }), lit("unlimited")]);

/** How often an invite link may be used (see `InviteUses`). */
export type InviteUses = Static<typeof InviteUses>;

/**
 * An open invite link of a workspace, as Share lists it for its Admins (target §10, §18): its id (`revokeInvite`'s),
 * the inviter's note, the rung it gives and its target (`null`: the workspace; else one thing there, named), how often
 * it may be used and has been, the group it joins (`null`: none), when it expires, who made it (`ShareBy`), and the
 * people who came through it (each with a row whose source is the link: what `removePeople` takes).
 */
export const LinkRow = obj({
	invite: str<InviteId>(),
	note: str(),
	role: Rung,
	target: union([obj({ thing: ThingId, name: str() }), nul()]),
	uses: InviteUses,
	used: int({ min: 0 }),
	group: union([obj({ group: GroupId, name: str() }), nul()]),
	expiresAt: EpochMs,
	by: ShareBy,
	people: arr(obj({ person: PersonId, name: str() })),
});

/** An open invite link (see `LinkRow`). */
export type LinkRow = Static<typeof LinkRow>;

/**
 * A party the picker offers: its key (`partyKey`), the party, its name (`""` and `unnamed` for an agent the
 * caller may not name) and `rank`, what orders the agents' pages: the session's activity negated for the newest
 * first (an empty query), else 0 (by name).
 */
export const PickerRow = obj({ partyKey: PartyKey, party: Party, name: str(), unnamed: bool(), rank: num() });

/** A party the picker offers (see `PickerRow`). */
export type PickerRow = Static<typeof PickerRow>;

/**
 * An archived workspace right below, as the archived fold shows it: its id, workspace kind, name, and `sort` (its name
 * folded: case and accents dropped), what the fold's pages are ordered by.
 */
export const ArchivedRow = obj({ workspace: WorkspaceId, kind: KindName, name: str(), sort: str() });

/** An archived workspace right below (see `ArchivedRow`). */
export type ArchivedRow = Static<typeof ArchivedRow>;

/**
 * The things lists' orders (things, the management listing, the linkable list), as their sources keep their rows (the
 * World's): nearest last, the direction of the harness's held things (the farthest workspace above first, down the
 * path, the things linked here last), the key breaking ties.
 */
export const ThingRowOrder = ordered(ThingListRow, { key: ["thing"], order: ["level", "thing"] });
export const ManagedRowOrder = ordered(ManagedRow, { key: ["thing"], order: ["level", "thing"] });

/** The other whole lists' orders, as their sources keep their rows (the World's): by key alone (pages sort by name). */
export const ChildRowOrder = ordered(ChildRow, { key: ["workspace"] });
export const PartyRowOrder = ordered(PartyRow, { key: ["partyKey"] });
export const ShareRowOrder = ordered(ShareRow, { key: ["partyKey"] });
export const LinkRowOrder = ordered(LinkRow, { key: ["invite"] });
export const PickerRowOrder = ordered(PickerRow, { key: ["partyKey"] });
export const DescendantRowOrder = ordered(DescendantRow, { key: ["workspace"] });

/** The archived fold's order, paged: by the folded name, the id breaking ties. */
export const ArchivedRowOrder = ordered(ArchivedRow, { key: ["workspace"], order: ["sort", "workspace"] });

/** Where things in a list come from: here, above, or both (`""`). */
const From = oneOf("", "here", "above");

/**
 * Things linked in `workspace` or coming down to it, that the caller is let in on (target §14, `useThings`), nearest
 * last as the World keeps them (the direction of the harness's held things): those coming down from the farthest
 * workspace above first, then down the path, those linked here last, ties by key (the page sorts them by name to show
 * them).
 */
export const ThingsList = thingsPlugin.remote("things-list", {
	version: 1,
	params: { workspace: WorkspaceId, kind: KindName, from: From },
	hostAddress: () => Server(),
	admission: obj({}),
	state: { list: listOf(ThingListRow) },
});

/**
 * Everything linked in `workspace` or coming down to it, bare rows too, for a Hide, Link or Manage ticks holder there;
 * for anyone else present `ThingsList`'s rows (target §14, the management listing, `useManagedThings`).
 */
export const ManagedThingsList = thingsPlugin.remote("managed-things-list", {
	version: 1,
	params: { workspace: WorkspaceId, kind: KindName, from: From },
	hostAddress: () => Server(),
	admission: obj({}),
	state: { list: listOf(ManagedRow) },
});

/**
 * Things the caller may link into `workspace`: let in where they are linked now, with Link there and here, not hidden
 * on the way (`useLinkable`; the page filters them by words).
 */
export const LinkableList = thingsPlugin.remote("linkable-list", {
	version: 1,
	params: { workspace: WorkspaceId, kind: KindName },
	hostAddress: () => Server(),
	admission: obj({}),
	state: { list: listOf(ThingListRow) },
});

/**
 * The live workspaces below `workspace`, at any depth outside sessions' leaves, the caller is present in, of `kinds`
 * (`,`-joined names: no kind's name holds a `,`), by key (the page sorts them by name: `useDescendants`, the roots of
 * an app's kind in the app switcher). Whole: a reader's roots of an app's kind are a handful.
 */
export const DescendantsList = thingsPlugin.remote("descendants-list", {
	version: 1,
	params: { workspace: WorkspaceId, kinds: str() },
	hostAddress: () => Server(),
	admission: obj({}),
	state: { list: listOf(DescendantRow) },
});

/** The parties present in `workspace` (persons, groups, named agents), under the people rules (`usePeople`). */
export const PeopleList = thingsPlugin.remote("people-list", {
	// Version 2: rows carry `owner`; 3: and `guests`.
	version: 3,
	params: { workspace: WorkspaceId },
	hostAddress: () => Server(),
	admission: obj({}),
	state: { list: listOf(PartyRow) },
});

/**
 * The parties with a role at `workspace`, and on `thing` there when one is asked (`""`: none), for anyone present
 * there (target §11, §14, `usePeople`; Share's list): whole, one row per party with a row on the path from Pi (or on
 * the thing) that is present there, the owners always among them; kept live as rows, groups, names and Private change.
 */
export const ShareList = thingsPlugin.remote("share-list", {
	version: 1,
	params: { workspace: WorkspaceId, thing: ThingId },
	hostAddress: () => Server(),
	admission: obj({}),
	state: { list: listOf(ShareRow) },
});

/**
 * The open invite links of `workspace`, for its Share holders (Admin) there (target §10, §18; Share's links list):
 * whole and live (a place's links are few), each with the people it brought; a link leaves it when it is revoked,
 * used up or expired.
 */
export const InviteLinks = thingsPlugin.remote("invite-links", {
	version: 1,
	params: { workspace: WorkspaceId },
	hostAddress: () => Server(),
	admission: obj({}),
	state: { list: listOf(LinkRow) },
});

/**
 * The picker of persons and groups (`usePicker`), for a Manage people or Manage ticks holder in `workspace`: the
 * persons and groups they may put in or give ticks (`purpose: "people"`) or the groups an invite from here may join
 * (`"inviteGroup"`), whole and live (the page filters them by words); a pick no longer offered is refused by the
 * write.
 */
export const PickerList = thingsPlugin.remote("picker-list", {
	version: 1,
	params: { workspace: WorkspaceId, purpose: oneOf("people", "inviteGroup") },
	hostAddress: () => Server(),
	admission: obj({}),
	state: { list: listOf(PickerRow) },
});

/** Where the agents' pages read on: the last session line a page read, by the walk's order (`AgentsPicker.agents`). */
export const AgentsAfter = obj({ workspace: WorkspaceId, sort: str(), touchedAt: EpochMs });

/** Where the agents' pages read on (see `AgentsAfter`). */
export type AgentsAfter = Static<typeof AgentsAfter>;

/** One page of the agents the picker offers, read now: its rows, and where the next page reads on (`null`: the end). */
export const AgentsPage = obj({ rows: arr(PickerRow), next: union([AgentsAfter, nul()]) });

/** One page of the agents the picker offers (see `AgentsPage`). */
export type AgentsPage = Static<typeof AgentsPage>;

/**
 * The agents picker (`useAgentsPicker`), one per workspace and caller, for a Manage people or Manage ticks holder in
 * `workspace` (it keeps nothing between calls: no screen id):
 * the sessions' agents are never a whole list (tens of thousands in a team), so `agents` reads one page now, the
 * newest first or by name from the query (whose name's words start with it), from `after`; nothing is held between
 * pages.
 */
export const AgentsPicker = thingsPlugin.remote("agents-picker", {
	version: 1,
	params: { workspace: WorkspaceId },
	hostAddress: () => Server(),
	admission: obj({}),
	methods: { agents: method(obj({ query: Query, after: opt(AgentsAfter) }), AgentsPage) },
});

/**
 * The archived fold of `workspace` (`useArchived`), one per screen: the archived workspaces right below it the caller
 * would be present in, for a caller present or inert there, by name, a page at a time.
 */
export const ArchivedList = thingsPlugin.remote("archived-list", {
	version: 1,
	params: { workspace: WorkspaceId, screen: str() },
	hostAddress: () => Server(),
	admission: obj({}),
	state: { list: listOf(ArchivedRow) },
	methods: { more: method() },
});

/**
 * One screen's list of a registered Selection (`useSelection`; target §14, "Selections"): `selection` its registered
 * name, `workspace` the workspace it runs under (`PI_WORKSPACE`: Pi), `screen` whose paging window it is (never whose
 * eyes: the viewer is the caller), paged. The viewer is a person present in `workspace` (a Selection of thing kinds an
 * owner's only), or the server (present everywhere, every row, no marks); an unknown name is denied.
 */
export const SelectionList = thingsPlugin.remote("selection-list", {
	version: 2,
	params: { screen: str(), selection: str(), workspace: WorkspaceId },
	hostAddress: () => Server(),
	admission: obj({}),
	state: { list: listOf(SelectionRow) },
	methods: { more: method() },
});
