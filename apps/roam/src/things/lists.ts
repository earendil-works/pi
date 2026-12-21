// The things layer's lists (target §14), shared through `/v1`: each list's rows in the one row shape (every row has its
// `id` and `name`; where it comes from or sits is an id), and its list object. A whole list (things, Share's list (the
// people list) and its invite links, the people and groups picker) is one object per question and caller, shared by
// every component and screen asking it (no screen id): its rows come whole and then as row diffs, in its order (the
// things list nearest last by each row's `level`, the rest by key; a page sorts by name with `compareNames` of
// `/v1/web`). A paged list (a Selection, the archive list, the agents picker) keeps its order fields and one object per
// screen (`screen`: the screen's id, `useScreenId`), its rows a window a screen loads more of (the agents picker's over
// the query its `search` sets). A workspace's children are its `Workspace` hold's (`children`, `workspace.ts`). Filters
// are flat params: a kind's or interface's name (`kind`, `""`: any), where things come from (`from`). Admitted for the
// caller present in its workspace, a person or a session's agents alike (`PickerList`, `AgentsPicker` and
// `InviteLinks`: Share there, Admin; the archive list: present or inert there). The server side (who sees what) is the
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
	ThingOrWorkspaceId,
	union,
	type ViewId,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { BlockSchema } from "./block.ts";
import { ATTENTION, KeptFrom, ManagedBy, Party, RowMarks, RowSummary } from "./contract.ts";
import type { InviteId } from "./people.ts";
import { thingsPlugin } from "./plugin.ts";
import { Role, Rung } from "./rungs.ts";
import { SelectionRow } from "./selection-spec.ts";

/**
 * A search query's wire bound: a name is at most 200 characters, so a query saying something about one is never longer.
 */
export const QUERY_MAX = 200;

/** A search query, bounded (see `QUERY_MAX`). */
export const Query = str({ max: QUERY_MAX });

/**
 * A thing as a list shows it to the caller: its id, kind and the interface the kind implements (`""`: none), its name,
 * the view it opens with (`null`: none), the workspace it comes from (`null`: living here; else the workspace above, on
 * the caller's own path, whose name their crumbs show) and that workspace's `level` (its depth on the path: Pi 0, the
 * list's own workspace the deepest; what the things lists are ordered by, nearest last), whether it is hidden here
 * (only a Hide holder sees such a row), whether its kind's plugin is installed (`available`), whether the caller is let
 * in on it (`letIn`: `false` only in the management listing, a row a manager opens in its Settings face, never marked),
 * whether it is a fixed thing of its workspace (`fixed`: no Remove, Delete or Move; target §8), who keeps it from which
 * config file (`kept`, `null`: nobody; a kept thing has no Delete or Move: target §8, "Kept things"), why device policy
 * holds it back (`blocked`, `null`: it doesn't; a manager's bare row says why beside Delete: target §4), whether the caller may
 * share it there (`shares`: Share here and Admin on it as seen from here, the rule `Workspace.setRole` and `invite`
 * check), so a page offers Share, Add people and invite targets exactly where the write accepts them, the caller's
 * ticks on it as seen from the list's workspace (`ticks`: sorted, each with every tick it gives, as its answer carries
 * them; for a hidden row those it would have shown; none on a row they aren't let in on), and whether their role at the
 * list's workspace reaches what its kind asks there to hide or show, move or remove one (`places`: its `placeAtLeast`,
 * `placeShortfall`, the commit's rule; true for a kind asking none), so a page offers those exactly where the write
 * accepts them.
 */
export const ThingListRow = obj({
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
	kept: union([KeptFrom, nul()]),
	blocked: union([BlockSchema, nul()]),
	shares: bool(),
	ticks: arr(str()),
	places: bool(),
});

/**
 * A row of the management listing (target §14): a things list's row, or one the caller isn't let in on but has an
 * action on there (`letIn: false`: Move, Hide or Share on it), which opens its Settings face.
 */
export const ManagedRow = ThingListRow;

/** A row of the management listing (see `ManagedRow`). */
export type ManagedRow = Static<typeof ManagedRow>;

/** A thing as a list shows it (see `ThingListRow`). */
export type ThingListRow = Static<typeof ThingListRow>;

/**
 * A workspace's own access as a children list shows it to a present caller (target §8): whether it is Private, how
 * many people and groups have a role set right there (not from above; not None), owners, agents and the caller left
 * out: what Share's list of the place already shows them, counted; and how many elevations its agents hold, if it is a
 * session (`elevated`, target §11 "Elevations": the rail's mark).
 */
export const RowAccess = obj({ private: bool(), count: int({ min: 0 }), elevated: int({ min: 0 }) });

/** A workspace's own access (see `RowAccess`). */
export type RowAccess = Static<typeof RowAccess>;

/**
 * How the caller stands at a workspace a list shows: present (its facts, its own access and every mark the caller has
 * on it) or inert (on a path to where they are present, not present there: its id, kind and name only; target §8).
 */
export const ChildPresence = union([
	obj({
		kind: lit("present"),
		touchedAt: EpochMs,
		attention: oneOf(...ATTENTION),
		summary: RowSummary,
		access: RowAccess,
		marks: RowMarks,
	}),
	obj({ kind: lit("inert") }),
]);

/** How the caller stands at a workspace a list shows (see `ChildPresence`). */
export type ChildPresence = Static<typeof ChildPresence>;

/**
 * A workspace right below, as `Workspace.children` shows it: its id, workspace kind, name, whether it holds no
 * workspaces (`leaf`: a leaf kind's, or one no plugin registers now; a move takes nothing into it), decided from the
 * server's catalog and live as a kind is installed or uninstalled, and how the caller stands there (`presence`).
 * Whether it is archived is the archive list's: a workspace anyone holds is live.
 */
export const ChildRow = obj({
	workspace: WorkspaceId,
	kind: KindName,
	name: str(),
	leaf: bool(),
	presence: ChildPresence,
});

/** A workspace right below (see `ChildRow`). */
export type ChildRow = Static<typeof ChildRow>;

/**
 * A workspace's activity as `RolePlaces` shows it when asked: when it was made, when it was last active (its row facts'
 * `touchedAt`) and what it asks of its viewers now (`attention`: `working` while a session's run goes on).
 */
export const RolePlaceActivity = obj({ madeAt: EpochMs, touchedAt: EpochMs, attention: oneOf(...ATTENTION) });

/** A workspace's activity as `RolePlaces` shows it (see `RolePlaceActivity`). */
export type RolePlaceActivity = Static<typeof RolePlaceActivity>;

/**
 * A workspace where the caller has a role (present), as `RolePlaces` shows it: its id, workspace kind and name, the
 * caller's rung there (`roleAt`), its path from Pi down to it, each workspace on it with its name (the reader's own
 * path: its names theirs to see, target §8), and, when the list asks for it, its activity.
 */
export const RolePlaceRow = obj({
	workspace: WorkspaceId,
	kind: KindName,
	name: str(),
	role: Rung,
	path: arr(obj({ workspace: WorkspaceId, name: str() })),
	activity: opt(RolePlaceActivity),
});

/** A workspace where the caller has a role (see `RolePlaceRow`). */
export type RolePlaceRow = Static<typeof RolePlaceRow>;

/**
 * Who did something Share names (set a role row, made a link), under the hidden-names rule: a person (their name now),
 * a session's agents (`""` and `unnamed` for an agent the reader may not name), the system (`as`: the owner flag's row,
 * a maker's, a session's own agents'), an automated source (a plugin), or someone since removed ("someone removed").
 */
export const ShareSetter = union(setterSchemas());

/** Who did something Share names (see `ShareSetter`). */
export type ShareSetter = Static<typeof ShareSetter>;

/**
 * Who set a role row, as Share's "Why?" names them (target §11, §14): its setter (`ShareSetter`), or, for a row an
 * invite link wrote, the link and who made it (`link`: "through an invite link from Badlogic"). Display only: no cleanup
 * reads it.
 */
export const ShareBy = union([...setterSchemas(), obj({ kind: lit("link"), maker: ShareSetter })]);

/** `ShareSetter`'s cases, which `ShareBy` has too (one list, two unions). */
function setterSchemas() {
	return [
		obj({ kind: lit("person"), person: PersonId, name: str() }),
		obj({ kind: lit("agent"), session: SessionId, name: str(), unnamed: bool() }),
		obj({ kind: lit("system"), as: oneOf("owner", "maker", "own-agents") }),
		obj({ kind: lit("plugin"), plugin: PluginName }),
		obj({ kind: lit("removed") }),
	] as const;
}

/** Who set a role row (see `ShareBy`). */
export type ShareBy = Static<typeof ShareBy>;

/**
 * A party's elevation as Share shows it on its row (target §11, "Elevations"): where it stands (`from`: `null` at the
 * list's workspace, else the workspace above), who gave it (`ShareSetter`), its end (`NO_TIME`: until taken back) and
 * whether it is what gives the row its role (`decides`: no Admin row nearer; the row's `from`, `by` and `set` are then
 * the elevation's, its `extras` those of `under`), and what the party's rows alone give it there (`under`, inherited
 * ones included; `none`: nothing once it goes), which Share's role menu and plugin roles change. Share at its place takes
 * it back (`Workspace.takeBack`).
 */
export const ShareElevation = obj({
	from: union([WorkspaceId, nul()]),
	by: ShareSetter,
	until: EpochMs,
	decides: bool(),
	under: Role,
});

/** A party's elevation on a Share row (see `ShareElevation`). */
export type ShareElevation = Static<typeof ShareElevation>;

/**
 * A party with a role at a workspace (or on a thing there), as Share and the people list show it (target §11, §14):
 * its key (`partyKey`), the party, its name under the hidden-names rule (`""` and `unnamed` for an agent the reader
 * may not name: the page says "an agent"), its rung there (`role`, `roleAt`) with the plugin roles its row adds
 * (`extras`), where the row that decides sits (`from`: `null` on the list's own target, the thing when one is asked,
 * else the workspace; otherwise the workspace above it was set at, on the reader's own path), who set that row
 * (`by`) and the rung that row was set to (`set`: above `role` where a thing from above caps it, "Editor at Team, limited
 * to Participant here"), whether the party has its own row on the list's target (`rowHere`: what Use inherited removes;
 * what it would have without it is `PartyInherited`'s, and who Private would stop `PrivatePreview`'s), whether
 * its page opens for the reader here (`opens`: as `Locate` admits it, by its own row on the path or, for a person,
 * through a group whose members the reader may see; never a session's agents), the plugin roles its own row on the
 * target adds (`extrasHere`, none without one: what a rung change there keeps, `Workspace.setRole`, and the roles
 * `setRoleExtra` takes there besides those offered), whether it is an owner (`owner`: the locked Admin row at Pi,
 * listed for every reader), and its elevation on the path (`elevation`, target §11 "Elevations": the nearest, at the
 * target's workspace or above it, `null` for none).
 */
export const ShareRow = obj({
	...shareRowFields(),
	extrasHere: arr(str()),
	owner: bool(),
	elevation: union([nul(), ShareElevation]),
});

/**
 * A share row's fields but `extrasHere` and `owner` (see `ShareRow`), which a move's lost party has too (`moves.ts`: a
 * lost party has no row of its own at the workspace, and no owner is lost).
 */
export function shareRowFields() {
	return {
		partyKey: PartyKey,
		party: Party,
		name: str(),
		unnamed: bool(),
		role: Rung,
		extras: arr(str()),
		from: union([WorkspaceId, nul()]),
		by: ShareBy,
		set: Rung,
		rowHere: bool(),
		opens: bool(),
	};
}

/** A party with a role (see `ShareRow`). */
export type ShareRow = Static<typeof ShareRow>;

/** How often an invite link may be used: a count, or `unlimited` (target §10). */
export const InviteUses = union([int({ min: 1 }), lit("unlimited")]);

/** How often an invite link may be used (see `InviteUses`). */
export type InviteUses = Static<typeof InviteUses>;

/**
 * An open invite link of a workspace, as Share lists it for its Admins (target §10, §18): its id (`revokeInvite`'s),
 * the inviter's note, the rung it gives and its target (`null`: the workspace; else one thing there, named), how often
 * it may be used and has been, the group it joins (`null`: none), when it expires and who made it (`ShareSetter`). The
 * people who came through it are its own object, held for an open link only (`InviteLink`).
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
	by: ShareSetter,
});

/** An open invite link (see `LinkRow`). */
export type LinkRow = Static<typeof LinkRow>;

/**
 * An open invite link anywhere in the Pi, as the owners' All invite links lists it (target §10, §20 "This Pi"): a
 * workspace's `LinkRow` as its Share shows it to an owner (`link`; its id also the row's key, `invite`), with the
 * workspace it was made in and that workspace's name.
 */
export const PiLinkRow = obj({ invite: str<InviteId>(), link: LinkRow, workspace: WorkspaceId, place: str() });

/** An open invite link anywhere in the Pi (see `PiLinkRow`). */
export type PiLinkRow = Static<typeof PiLinkRow>;

/**
 * A group of the Pi, as the owners' All groups lists it (target §10, §20 "This Pi"): its id, name, who manages it
 * (`ManagedBy`), the managing workspace's name (`""` for a group the owners, a provider or a plugin manage) and how
 * many members it has.
 */
export const PiGroupRow = obj({
	group: GroupId,
	name: str(),
	managedBy: ManagedBy,
	place: str(),
	members: int({ min: 0 }),
});

/** A group of the Pi (see `PiGroupRow`). */
export type PiGroupRow = Static<typeof PiGroupRow>;

/**
 * A role row naming one person, as an owner reads them (target §10, `PersonRoles`): its key (`at`: the workspace it is
 * set at or the thing it is set on), the workspace it is set at or the thing's place, that place's name, the thing for
 * a row on one, the rung or None, and the plugin roles it adds.
 */
export const PersonRoleRow = obj({
	at: ThingOrWorkspaceId,
	workspace: WorkspaceId,
	place: str(),
	thing: union([obj({ thing: ThingId, name: str() }), nul()]),
	role: Role,
	extras: arr(str()),
});

/** A role row naming one person (see `PersonRoleRow`). */
export type PersonRoleRow = Static<typeof PersonRoleRow>;

/**
 * A person of the Pi, as the owners' All people lists them (target §10, §14, §20 "This Pi"): their id, name, whether
 * they are an owner and whether they are the machine's owner (`machineOwner`: the person the owner link signs in as,
 * who stays an owner), and a summary of the role rows naming them at a live place: the first by place name, then
 * thing name (`firstRole`, `null`: none; `comparePersonRoles`, the person's sheet's order, folded and with no locale)
 * and how many (`roleCount`). Every row is `PersonRoles`'; their groups are `Person.groups`.
 */
export const PiPersonRow = obj({
	person: PersonId,
	name: str(),
	owner: bool(),
	machineOwner: bool(),
	firstRole: union([PersonRoleRow, nul()]),
	roleCount: int({ min: 0 }),
	roster: opt(obj({ plugin: PluginName, hasDirectGrants: bool() })),
});

/** A person of the Pi (see `PiPersonRow`). */
export type PiPersonRow = Static<typeof PiPersonRow>;

/**
 * A party the picker offers: its key (`partyKey`), the party, its name and the plugin syncing it if it is a roster
 * group. Where the reader can see a group's membership, its distinct member count. Agents have their own row.
 */
export const PickerRow = obj({
	partyKey: PartyKey,
	party: Party,
	name: str(),
	unnamed: bool(),
	rosterPlugin: opt(PluginName),
	members: opt(int({ min: 0 })),
});

/** A party the picker offers (see `PickerRow`). */
export type PickerRow = Static<typeof PickerRow>;

/**
 * A session's agents the agents picker offers (`AgentsPicker`): its key, the party, its name (`""` and `unnamed` for an
 * agent the caller may not name), creation time and parent when named, and its order: newest first (no query: `rank` the session's
 * activity negated, `sort` empty), or by folded name (`rank` 0, `sort` the session's folded name).
 */
export const AgentPickRow = obj({
	partyKey: PartyKey,
	party: Party,
	name: str(),
	unnamed: bool(),
	madeAt: opt(EpochMs),
	place: opt(obj({ workspace: WorkspaceId, name: str() })),
	rank: num(),
	sort: str(),
});

/** A session's agents the agents picker offers (see `AgentPickRow`). */
export type AgentPickRow = Static<typeof AgentPickRow>;

/**
 * An archived workspace below, as the archive list shows it: its id, workspace kind, name, `parent` (the live workspace
 * right above it, where Restore is asked; on the reader's own path, so a page names it through its own hold), and
 * `archivedAt` (the value of the archive holding it out: when it was archived), what the list's pages are ordered by.
 */
export const ArchivedRow = obj({
	workspace: WorkspaceId,
	kind: KindName,
	name: str(),
	parent: WorkspaceId,
	archivedAt: EpochMs,
});

/** An archived workspace below (see `ArchivedRow`). */
export type ArchivedRow = Static<typeof ArchivedRow>;

/** A thing a place's own agents work on (target §10, `InviteAgents`): its id. */
export const AgentsThing = obj({ thing: ThingId });

/** A thing a place's own agents work on (see `AgentsThing`). */
export type AgentsThing = Static<typeof AgentsThing>;

/**
 * A party Private would stop coming in (target §11, §14, `PrivatePreview`): its key, the party, its name under the
 * hidden-names rule (`""` and `unnamed` for an agent the reader may not name) and the rung it has there now.
 */
export const PrivateLeaving = obj({ partyKey: PartyKey, party: Party, name: str(), unnamed: bool(), role: Rung });

/** A party Private would stop coming in (see `PrivateLeaving`). */
export type PrivateLeaving = Static<typeof PrivateLeaving>;

/**
 * One elevation a session's agents hold (target §11, "Elevations"), as the session's dock shows it: where (`place`: its
 * name, `""` for a place the reader isn't present at), who gave it (`by`: a person's name, `""` for server code), its
 * end (`NO_TIME`: until taken back), and whether the reader may take it back (Share there).
 */
export const AgentElevation = obj({ at: WorkspaceId, place: str(), by: str(), until: EpochMs, takeBack: bool() });

/** One elevation a session's agents hold (see `AgentElevation`). */
export type AgentElevation = Static<typeof AgentElevation>;

/**
 * A person an open invite link brought (target §10, `InviteLink`): whose role rows or memberships it wrote, or whom it
 * made; whether their page opens for the reader here (`opens`) and whether a revoke taking its people removes them from
 * the Pi (`goes`).
 */
export const LinkPerson = obj({ person: PersonId, name: str(), opens: bool(), goes: bool() });

/** A person an open invite link brought (see `LinkPerson`). */
export type LinkPerson = Static<typeof LinkPerson>;

/**
 * The things lists' orders (things, the management listing), as their sources keep their rows (the
 * World's): nearest last, the direction of the harness's held things (the farthest workspace above first, down the
 * path, the things living here last), the key breaking ties.
 */
export const ThingRowOrder = ordered(ThingListRow, { key: ["thing"], order: ["level", "thing"] });
export const ManagedRowOrder = ordered(ManagedRow, { key: ["thing"], order: ["level", "thing"] });

/** The other whole lists' orders, as their sources keep their rows (the World's): by key alone (pages sort by name). */
export const ChildRowOrder = ordered(ChildRow, { key: ["workspace"] });
export const ShareRowOrder = ordered(ShareRow, { key: ["partyKey"] });
export const LinkRowOrder = ordered(LinkRow, { key: ["invite"] });
export const PiLinkRowOrder = ordered(PiLinkRow, { key: ["invite"] });
export const PiGroupRowOrder = ordered(PiGroupRow, { key: ["group"] });
export const PiPersonRowOrder = ordered(PiPersonRow, { key: ["person"] });
export const PickerRowOrder = ordered(PickerRow, { key: ["partyKey"] });
/** The agents picker's order, paged: by `rank`, then `sort`, the party key breaking ties. */
export const AgentPickRowOrder = ordered(AgentPickRow, { key: ["partyKey"], order: ["rank", "sort", "partyKey"] });
export const RolePlaceRowOrder = ordered(RolePlaceRow, { key: ["workspace"] });
export const AgentsThingOrder = ordered(AgentsThing, { key: ["thing"] });
export const PrivateLeavingOrder = ordered(PrivateLeaving, { key: ["partyKey"] });

/** The dock's elevations by place (the page sorts them by name). */
export const AgentElevationOrder = ordered(AgentElevation, { key: ["at"] });
export const LinkPersonOrder = ordered(LinkPerson, { key: ["person"] });
export const PersonRoleRowOrder = ordered(PersonRoleRow, { key: ["at"] });

/** The archive list's order, paged: the newest archived first, the id breaking ties (both descending). */
export const ArchivedRowOrder = ordered(ArchivedRow, {
	key: ["workspace"],
	order: ["archivedAt", "workspace"],
	direction: "desc",
});

/** Where things in a list come from: here, above, or both (`""`). */
const From = oneOf("", "here", "above");

/**
 * Things living in `workspace` or coming down to it, that the caller is let in on (target §14, `useThings`), nearest
 * last as the World keeps them (the direction of the harness's held things): those coming down from the farthest
 * workspace above first, then down the path, those living here last, ties by key (the page sorts them by name to show
 * them). `workspace` `""` (`PI_WORKSPACE`) is Pi, whatever its id, as `Workspace`'s: a page lists Pi's things with its
 * first holds, before Pi's id answers.
 */
export const ThingsList = thingsPlugin.remote("things-list", {
	// 3: a row's `kept`. 4: a row's `blocked`. 5: a row's `places`.
	version: 5,
	params: { workspace: WorkspaceId, kind: KindName, from: From },
	hostAddress: () => Server(),
	admission: obj({}),
	state: { list: listOf(ThingListRow) },
});

/**
 * Everything living in `workspace` or coming down to it that the caller may open: the things list's rows, and a bare row
 * (`letIn: false`) for each thing they aren't let in on but may move, hide or share there (target §14, the management
 * listing, `useManagedThings`).
 */
export const ManagedThingsList = thingsPlugin.remote("managed-things-list", {
	// 3: a row's `kept`. 4: a row's `blocked`. 5: a row's `places`.
	version: 5,
	params: { workspace: WorkspaceId, kind: KindName, from: From },
	hostAddress: () => Server(),
	admission: obj({}),
	state: { list: listOf(ManagedRow) },
});

/**
 * Every live workspace at or below `under` (`PI_WORKSPACE`: Pi) where the caller is present (a rung other than none),
 * of workspace kind `kind` (`""`: every kind), with `containers` only those of a registered kind holding workspaces
 * (the server's catalog decides, live as kinds come and go), and with `makes` (a kind's name; `""`: none asked) only
 * where the caller may make that kind (`mayMakeKind` over their role there, inherited or their own: the make commit's
 * rule but the one-here check, which the make itself answers), whole and live, by key (a reader orders them by their
 * paths); for a caller present or inert at `under` (target §14). Found from the caller's own role rows (the places they
 * give a role at, the topmost of those below `under`), never by a walk from Pi or from above `under`: what a session's
 * agents and a person may reach, each with their role and path; with `activity` each with its activity too, kept live as
 * row facts change (for a reader that wants it: every turn of a session below changes it).
 */
export const RolePlaces = thingsPlugin.remote("role-places", {
	// 3: `kind` and `containers` for the page-made `kinds` set. 4: `activity`.
	version: 4,
	params: { under: WorkspaceId, kind: str(), containers: bool(), makes: str(), activity: bool() },
	hostAddress: () => Server(),
	admission: obj({}),
	state: { list: listOf(RolePlaceRow) },
});

/**
 * The parties with a role at `workspace`, and on `thing` there when one is asked (`""`: none), for anyone present
 * there (target §11, §14, `usePeople`; Share's list): whole, one row per party with a row on the path from Pi (or on
 * the thing) that is present there, the owners always among them; kept live as rows, groups, names and Private change.
 */
export const ShareList = thingsPlugin.remote("share-list", {
	// 2: a row without `inherited` and `whenPrivate` (`PartyInherited`, `PrivatePreview`), with `extrasHere`. 3: a row's
	// `elevation`.
	version: 3,
	params: { workspace: WorkspaceId, thing: ThingId },
	hostAddress: () => Server(),
	admission: obj({}),
	state: { list: listOf(ShareRow) },
});

/**
 * The open invite links of `workspace`, for its Share holders (Admin) there (target §10, §18; Share's links list):
 * whole and live (a place's links are few; an open link's people are `InviteLink`'s); a link leaves it when it is
 * revoked, used up or expired.
 */
export const InviteLinks = thingsPlugin.remote("invite-links", {
	// 2: a row without its people (`InviteLink`).
	version: 2,
	params: { workspace: WorkspaceId },
	hostAddress: () => Server(),
	admission: obj({}),
	state: { list: listOf(LinkRow) },
});

/**
 * The people an open invite link of `workspace` brought (target §10, Share's link sheet and its Revoke), for its Share
 * holders (Admin) there, while the link is open there (a link used up, expired, revoked or made elsewhere has none):
 * whole and live (a person's role row anywhere decides whether a revoke removes them), by person.
 */
export const InviteLink = thingsPlugin.remote("invite-link", {
	version: 1,
	params: { workspace: WorkspaceId, invite: str<InviteId>() },
	hostAddress: () => Server(),
	admission: obj({}),
	state: { people: listOf(LinkPerson) },
});

/**
 * The things implementing `agentsOn` (an interface's name) that `workspace`'s own agents (a session's) work on now, a
 * tick there, for a Share holder (Admin) there (target §10, the invite sheet's machines): the same whatever the link,
 * so a sheet holds it once; none outside a session. Whole and live.
 */
export const InviteAgents = thingsPlugin.remote("invite-agents", {
	version: 1,
	params: { workspace: WorkspaceId, agentsOn: KindName },
	hostAddress: () => Server(),
	admission: obj({}),
	state: { agents: listOf(AgentsThing) },
});

/**
 * The parties Private would stop coming in at `workspace` (target §11, Share's Private confirm), for a Share holder
 * (Admin) there: each party with a row from above whose role there would be none were the workspace Private (the
 * World's walk with rows from above stopping there; an Admin row passes), with its rung now. Whole and live.
 */
export const PrivatePreview = thingsPlugin.remote("private-preview", {
	version: 1,
	params: { workspace: WorkspaceId },
	hostAddress: () => Server(),
	admission: obj({}),
	state: { leaving: listOf(PrivateLeaving) },
});

/**
 * The elevations a session's agents hold (`workspace`: the session; target §11, "Elevations"), for a reader present in
 * the session: the dock's button next to Share and its list. Whole and live: asked again as its session's agents'
 * elevations are granted, renewed or gone, as its reader's role rows or groups change, and as a name or where anyone
 * stands changes (`World`'s docks, by session). `takeBack` takes back the one at `workspace`, checked at the write's
 * turn as `Workspace.takeBack` is (Share there).
 */
export const SessionElevations = thingsPlugin.remote("session-elevations", {
	version: 1,
	params: { workspace: WorkspaceId },
	hostAddress: () => Server(),
	admission: obj({}),
	state: { elevations: listOf(AgentElevation) },
	methods: { takeBack: method(obj({ workspace: WorkspaceId })) },
});

/**
 * What a party would have at a place, or on a thing there, without its own row on that target (target §14, an editable
 * party sheet's "Use inherited (Editor from P)"): its rung and where the row deciding it sits, a workspace, or `null`
 * for a row on the thing itself (a group's: "here", as `ShareRow.from` says); `null` for nothing.
 */
export const InheritedRole = union([obj({ role: Rung, from: union([WorkspaceId, nul()]) }), nul()]);

/** What a party would have without its own row (see `InheritedRole`). */
export type InheritedRole = Static<typeof InheritedRole>;

/**
 * What party `party` would have at `workspace`, or on `thing` there (`""`: the workspace), without its own row on that
 * target (target §14, the editable party sheet of Share), for a Share holder (Admin) there: live (a row from above
 * changing reaches it). `null` too where the thing is not shown to the caller there.
 */
export const PartyInherited = thingsPlugin.remote("party-inherited", {
	version: 1,
	params: { workspace: WorkspaceId, thing: ThingId, party: PartyKey },
	hostAddress: () => Server(),
	admission: obj({}),
	state: { inherited: InheritedRole },
});

/**
 * Every role row naming `person` at a live place (target §10, a person's roles on All people and their page), for the
 * owners only: whole and live, keyed by where each row is set.
 */
export const PersonRoles = thingsPlugin.remote("person-roles", {
	version: 1,
	params: { person: PersonId },
	hostAddress: () => Server(),
	admission: obj({}),
	state: { roles: listOf(PersonRoleRow) },
});

/**
 * Every open invite link in the Pi, for its owners (target §10, §20 "This Pi": All invite links): whole and live, each
 * as its workspace's Share lists it, with where it was made; a link leaves it when it is revoked, used up or expired.
 */
export const AllInviteLinks = thingsPlugin.remote("all-invite-links", {
	// 2: a row's link without its people (`InviteLink`).
	version: 2,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: { list: listOf(PiLinkRow) },
});

/**
 * Every group in the Pi, for its owners (target §10, §20 "This Pi": All groups): whole and live, each with who manages
 * it and how many members it has.
 */
export const AllGroups = thingsPlugin.remote("all-groups", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: { list: listOf(PiGroupRow) },
});

/**
 * Every person in the Pi, for its owners (target §10, §20 "This Pi": All people): whole and live, each with their
 * roles by place and their groups (sign-ins are the sign-in plugin's: `PeopleSignIns`, which ends them too); and the
 * owners' removal of a person who is no owner (the caller included: an owner is never removed here) and their giving
 * or taking the owner flag, each checked again at the write's turn. It is this object's, not `Person`'s: removing a
 * person ends every hold of them, so a call over one could not answer; the flag is an owner's act on a person too.
 */
export const AllPeople = thingsPlugin.remote("all-people", {
	// 2: no `endSignIns` (the sign-in plugin's `PeopleSignIns.endSignIns`). 3: `setOwner`; a row's `machineOwner`. 4: a
	// row's roles summed up (`firstRole`, `roleCount`), its groups gone (`PersonRoles`, `Person.groups`).
	// 5: roster ownership and bulk revocation of direct grants.
	version: 5,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: { list: listOf(PiPersonRow) },
	methods: {
		/**
		 * Removes `person` from the Pi in one commit: every role row and group membership naming them, their marks and the
		 * invite links they made go with them, and their sign-ins end; the rows they set for others, the things and
		 * sessions they made and whom they brought in stay.
		 */
		removePerson: method(obj({ person: PersonId })),
		/** Removes a roster-created non-owner's direct grants. Group grants and explicit denials stay in place. */
		revokeDirectAccess: method(obj({ person: PersonId })),
		/**
		 * Makes `person` an owner (`owner: true`), with the Admin role in Pi that comes with it, or removes them as one,
		 * that role going too (their other roles stay), in one commit; refused for the machine's owner, whom the owner link
		 * signs in as.
		 */
		setOwner: method(obj({ person: PersonId, owner: bool() })),
	},
});

/**
 * The picker of persons and groups (`usePicker`), for a Share holder (Admin) in `workspace`: the persons and groups
 * they may give a role here (`purpose: "people"`) or the groups an invite from here may join
 * (`"inviteGroup"`), whole and live (the page filters them by words); a pick no longer offered is refused by the
 * write.
 */
export const PickerList = thingsPlugin.remote("picker-list", {
	version: 4,
	params: { workspace: WorkspaceId, purpose: oneOf("people", "inviteGroup") },
	hostAddress: () => Server(),
	admission: obj({}),
	state: { list: listOf(PickerRow) },
});

/**
 * The agents picker (`useAgentsPicker`), one per workspace, caller and screen, for a Share holder (Admin) in
 * `workspace`: the sessions' agents the caller is offered there (`offers`), never a whole list on the wire (tens of
 * thousands in a team) but a paged window (`more`) over the World's live view of them. `parent` narrows it to named
 * sessions directly in one workspace. The search matches title prefixes and, without `parent`, workspace prefixes.
 */
export const AgentsPicker = thingsPlugin.remote("agents-picker", {
	version: 3,
	params: { workspace: WorkspaceId, screen: str(), parent: WorkspaceId },
	hostAddress: () => Server(),
	admission: obj({}),
	state: { list: listOf(AgentPickRow) },
	methods: { search: method(obj({ query: Query })), more: method() },
});

/**
 * The archive list of `workspace` (`useArchived`), one per screen: every archived workspace anywhere below it whose
 * parent is live (what a restore brings back; those inside an archived one come back with it), for a reader present or
 * inert there, listed where they would have a role once restored and are present or inert at its parent now; the
 * newest archived first, a page at a time.
 */
export const ArchivedList = thingsPlugin.remote("archived-list", {
	version: 2,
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
