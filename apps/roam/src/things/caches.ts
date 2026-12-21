// The things store's tables in memory (Chord's cached tables): every table the World reads, with its indexes.
// Of a workspace's content only the live rows (`archivedAt` 0), so an archive takes its rows out of memory in its
// commit and a restore brings them back. Each index mirrors a table index. Only the `json` columns a rule or a list
// shows are cached; the rest stay on disk. The summary forms the store recorded are cached too: a fact write's check
// reads its kind's.

import {
	byEq,
	byPrefix,
	type CachedRead,
	type CachedTable,
	type CachedTableOf,
	type CacheSpec,
	type CheckRead,
	type StoreSelf,
	type TableDefinition,
} from "@earendil-works/pi-roam/v1";
import { foldName } from "./fold.ts";
import { kindFormOf } from "./kind-forms.ts";
import type { GroupMembers, Invites } from "./people.ts";
import {
	type Elevations,
	type Marks,
	NOT_ARCHIVED,
	type Places,
	type Roles,
	type Switches,
	type Tables,
} from "./tables.ts";

/** Only live rows (an archived one is no row of the World's: target §8). */
const LIVE = { archivedAt: NOT_ARCHIVED } as const;

/** A row's facts every list may read (`tables.ts`): cached with the row. */
const FACTS = ["touchedAt", "attention", "summary", "summaryVersion"] as const;

/** What a thing runs and its mark (`tables.ts` version 3): every judgement of a row reads them. */
const RUNS = ["runsState", "runs", "runsMark"] as const;

// A thing's row with what it runs (`runs-facts.ts`: every judgement of a row reads them); a kind's things (index
// `by_kind`: a change of its policy judges them again).
const THINGS = {
	where: LIVE,
	columns: [
		"thing",
		"kind",
		"name",
		"view",
		"madeByKey",
		"madeAt",
		"fixed",
		"keptBy",
		"keptLayer",
		"keptFile",
		...FACTS,
		...RUNS,
	],
	indexes: { byKind: byEq("kind") },
} as const;

const WORKSPACES = {
	where: LIVE,
	columns: [
		"workspace",
		"kind",
		"name",
		"sort",
		"view",
		"opensApp",
		"madeByKey",
		"madeAt",
		"parent",
		"private",
		"showsThings",
		"pathText",
		...FACTS,
	],
	indexes: {
		children: byEq("parent"),
		childrenOf: byEq("parent", "kind"),
		under: byPrefix("pathText"),
		underOf: byPrefix("pathText", { eq: ["kind"] }),
		attentive: byEq("parent", "attention"),
	},
	// A workspace's lines newest first: a view's plan walks them down to its time window's start (`within` on
	// `touchedAt`: `now - ms`).
	ordered: {
		recent: { by: byEq("parent"), order: ["touchedAt"], direction: "desc" },
	},
} as const;

// A thing's place (the key); a workspace's things; a workspace's things of one kind: the one-here rule (index
// `by_kind`).
const PLACES = {
	where: LIVE,
	columns: ["workspace", "thing", "kind"],
	indexes: { here: byEq("workspace"), ofKind: byEq("workspace", "kind") },
} as const;

// A place's or thing's role rows (Share's list; a removal's); a party's (its presence paths).
const ROLES = {
	where: LIVE,
	columns: ["at", "partyKey", "party", "role", "extras", "source", "sourceKey", "by"],
	indexes: { here: byEq("at"), byParty: byEq("partyKey"), bySource: byEq("sourceKey") },
} as const;

// A place's elevations (Share's list; whether a step of a walk holds one); a party's (its presence paths, a session's
// sheet and row fact).
const ELEVATIONS = {
	where: LIVE,
	columns: ["at", "partyKey", "party", "by", "grantedAt", "until", "request"],
	indexes: { here: byEq("at"), byParty: byEq("partyKey") },
} as const;

// A workspace's invite links (Share's links list; a place's links are few), every column a row shows (neither the
// secret nor its hash: `Workspace.inviteLink` reads the secret by key).
const INVITES = {
	columns: ["invite", "workspace", "target", "role", "note", "expiresAt", "uses", "used", "group", "by", "redeemedBy"],
	indexes: { here: byEq("workspace") },
} as const;

const SWITCHES = {
	where: LIVE,
	columns: ["workspace", "itemKey", "shown"],
	indexes: { here: byEq("workspace") },
} as const;

const MARKS = {
	where: LIVE,
	columns: ["person", "row", "mark", "value"],
	indexes: { byRow: byEq("row"), mine: byEq("person", "mark") },
} as const;

// Every person, by key; the owners (index `by_owner`: what the people lists add to every list); by maker (index
// `by_maker`: the persons an invite link made, its links list's people); the owners' All people reads them all
// (`rows()`).
const PERSONS = {
	columns: ["person", "name", "owner", "madeByKey"],
	indexes: { owners: byEq("owner"), byMaker: byEq("madeByKey") },
} as const;

// A manager's groups (index `by_manager`); the owner's directory reads them all (`rows()`).
const GROUPS = {
	columns: ["group", "name", "managedBy", "managedByKey"],
	indexes: { ofManager: byEq("managedByKey") },
} as const;

// A person's groups; a group's members; the memberships an invite link added (its links list's people).
const GROUP_MEMBERS = {
	columns: ["group", "person", "sourceKey"],
	indexes: { byPerson: byEq("person"), byGroup: byEq("group"), bySource: byEq("sourceKey") },
} as const;

/** The cache `self.cache` makes of table `D` with spec `S`. */
type CacheOf<D, S> = D extends TableDefinition<infer C, infer K>
	? S extends CacheSpec<C>
		? CachedTableOf<C, K, S>
		: never
	: never;

/** The things store's caches (see `openCaches`). */
export type Caches = {
	readonly things: ReturnType<typeof cacheThings>;
	readonly workspaces: ReturnType<typeof cacheWorkspaces>;
	readonly places: CacheOf<typeof Places, typeof PLACES>;
	readonly roles: CacheOf<typeof Roles, typeof ROLES>;
	readonly elevations: CacheOf<typeof Elevations, typeof ELEVATIONS>;
	readonly switches: CacheOf<typeof Switches, typeof SWITCHES>;
	readonly persons: ReturnType<typeof cachePersons>;
	readonly groups: ReturnType<typeof cacheGroups>;
	readonly groupMembers: CacheOf<typeof GroupMembers, typeof GROUP_MEMBERS>;
	readonly marks: CacheOf<typeof Marks, typeof MARKS>;
	readonly invites: CacheOf<typeof Invites, typeof INVITES>;
	readonly forms: ReturnType<typeof cacheForms>;
};

/** A cache's reads (`CachedRead`: its owner's handle, or a step check's view through the step). */
type ReadOf<T> = T extends CachedTable<infer R, infer K, infer I, infer O> ? CachedRead<R, K, I, O> : never;

/**
 * What the rules read: every cache's reads. The World reads the caches themselves (as adopted); a write's step check
 * reads them through its step (`readsOf`), its group's earlier steps laid over them.
 */
export type Reads = { readonly [N in keyof Caches]: ReadOf<Caches[N]> };

/** The caches `c` as step check `read` sees them (a view per cache: a few small objects a check). */
export function readsOf(c: Caches, read: CheckRead): Reads {
	return {
		things: read(c.things),
		workspaces: read(c.workspaces),
		places: read(c.places),
		roles: read(c.roles),
		elevations: read(c.elevations),
		switches: read(c.switches),
		persons: read(c.persons),
		groups: read(c.groups),
		groupMembers: read(c.groupMembers),
		marks: read(c.marks),
		invites: read(c.invites),
		forms: read(c.forms),
	};
}

/** Every cached table of the things store, opened in its factory over its tables `t`. */
export function openCaches(self: StoreSelf, t: Tables): Caches {
	return {
		things: cacheThings(self, t),
		workspaces: cacheWorkspaces(self, t),
		places: self.cache(t.places, PLACES),
		roles: self.cache(t.roles, ROLES),
		elevations: self.cache(t.elevations, ELEVATIONS),
		switches: self.cache(t.switches, SWITCHES),
		persons: cachePersons(self, t),
		groups: cacheGroups(self, t),
		groupMembers: self.cache(t.groupMembers, GROUP_MEMBERS),
		marks: self.cache(t.marks, MARKS),
		invites: self.cache(t.invites, INVITES),
		forms: cacheForms(self, t),
	};
}

/**
 * A named row kept with its name folded (`sort`, `fold.ts`): what lists order by and a comparison reads with no
 * allocation (the name itself when folding changes nothing).
 */
function withSort<R extends { readonly name: string }>(row: R): R & { readonly sort: string } {
	return { ...row, sort: foldName(row.name) };
}

function cacheThings(self: StoreSelf, t: Tables) {
	return self.cache(t.things, { ...THINGS, map: withSort });
}

function cacheWorkspaces(self: StoreSelf, t: Tables) {
	return self.cache(t.workspaces, WORKSPACES);
}

function cachePersons(self: StoreSelf, t: Tables) {
	return self.cache(t.persons, { ...PERSONS, map: withSort });
}

function cacheGroups(self: StoreSelf, t: Tables) {
	return self.cache(t.groups, { ...GROUPS, map: withSort });
}

/** Each kind as the store recorded it (`kind-forms.ts`): every row, keyed by kind, its ticks' JSON held (small). */
function cacheForms(self: StoreSelf, t: Tables) {
	return self.cache(t.kindForms, { columns: ["kind", "version", "fingerprint", "ticks"], map: kindFormOf });
}

/** A cached row of each table, as the World reads it. */
export type WorkspaceLine = NonNullable<ReturnType<Caches["workspaces"]["get"]>>;
export type ThingLine = NonNullable<ReturnType<Caches["things"]["get"]>>;
export type PlaceLine = NonNullable<ReturnType<Caches["places"]["get"]>>;
export type RoleLine = NonNullable<ReturnType<Caches["roles"]["get"]>>;
export type ElevationLine = NonNullable<ReturnType<Caches["elevations"]["get"]>>;
/** A role row's or an elevation's place and party: where a commit changed what decides a party's presence. */
export type PartyRowLine = Pick<RoleLine, "at" | "partyKey">;
export type SwitchLine = NonNullable<ReturnType<Caches["switches"]["get"]>>;
export type GroupLine = NonNullable<ReturnType<Caches["groups"]["get"]>>;
export type PersonLine = NonNullable<ReturnType<Caches["persons"]["get"]>>;
export type GroupMemberLine = NonNullable<ReturnType<Caches["groupMembers"]["get"]>>;
export type MarkLine = NonNullable<ReturnType<Caches["marks"]["get"]>>;
export type InviteLine = NonNullable<ReturnType<Caches["invites"]["get"]>>;
