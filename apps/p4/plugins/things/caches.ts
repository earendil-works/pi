// The things store's tables in memory (Chord's cached tables, design §10): every table the World reads, cached in the
// store's factory, with the indexes its rules and lists read; of a workspace's content only the live rows (each cache's
// `where`: `archivedAt` 0, `tables.ts`), so an archive takes its rows out of memory in its commit and a restore brings
// them back. Each index mirrors a table index (`tables.ts`, `people.ts`). The `json` columns a rule, a list or a Who
// may line shows are listed (a tick row's party and source, a member's source, a row's summary, a mark's value); the
// rest stay on disk (a path, a maker). The summary forms the store recorded are cached too: a fact write's check reads
// its kind's.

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
} from "@earendil-works/p4/v1";
import { foldName } from "./fold.ts";
import { kindFormOf } from "./kind-forms.ts";
import type { GroupMembers } from "./people.ts";
import {
	type Links,
	type Marks,
	NOT_ARCHIVED,
	type Switches,
	type Tables,
	type TickRows,
	type WorkspaceMembers,
} from "./tables.ts";

/** Only live rows (an archived one is no row of the World's: target §8). */
const LIVE = { archivedAt: NOT_ARCHIVED } as const;

/** A row's facts every list may read (`tables.ts`): cached with the row. */
const FACTS = ["touchedAt", "attention", "summary", "summaryVersion"] as const;

const THINGS = {
	where: LIVE,
	columns: ["thing", "kind", "name", "view", "madeByKey", "madeAt", "linkCount", "fixed", ...FACTS],
} as const;

const WORKSPACES = {
	where: LIVE,
	columns: [
		"workspace",
		"kind",
		"name",
		"sort",
		"view",
		"madeByKey",
		"madeAt",
		"parent",
		"showsThings",
		"showsPeople",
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
	// `touchedAt`: `now - ms`). A kind's lines by folded name and newest first: the agents' picker walks them from a
	// prefix, or from the newest, a page at a time.
	ordered: {
		recent: { by: byEq("parent"), order: ["touchedAt"], direction: "desc" },
		byName: { by: byEq("kind"), order: ["sort"] },
		byActivity: { by: byEq("kind"), order: ["touchedAt"], direction: "desc" },
	},
} as const;

// A workspace's links of one kind: the one-here rule (index `by_kind`).
const LINKS = {
	where: LIVE,
	columns: ["workspace", "thing", "kind"],
	indexes: { here: byEq("workspace"), byThing: byEq("thing"), ofKind: byEq("workspace", "kind") },
} as const;

const MEMBERS = {
	where: LIVE,
	columns: ["workspace", "partyKey", "source", "sourceKey"],
	indexes: { here: byEq("workspace"), byParty: byEq("partyKey") },
} as const;

const SWITCHES = {
	where: LIVE,
	columns: ["workspace", "itemKey", "shown"],
	indexes: { here: byEq("workspace") },
} as const;

const TICKS = {
	where: LIVE,
	columns: ["workspace", "thing", "kind", "partyKey", "party", "tick", "gives", "version", "source", "sourceKey"],
	indexes: { here: byEq("workspace"), at: byEq("workspace", "thing"), byThing: byEq("thing") },
} as const;

const MARKS = {
	where: LIVE,
	columns: ["person", "row", "mark", "value"],
	indexes: { byRow: byEq("row"), mine: byEq("person", "mark") },
} as const;

// Every person, by key; the owners (index `by_owner`: what the people lists add to every list); the owner's directory
// reads them all (`rows()`).
const PERSONS = { columns: ["person", "name", "owner"], indexes: { owners: byEq("owner") } } as const;

// A workspace's own Guests group by its manager (index `outside_of`); a manager's groups (index `by_manager`); the
// owner's directory reads them all (`rows()`).
const GROUPS = {
	columns: ["group", "name", "managedBy", "managedByKey", "outside"],
	indexes: {
		outsideOf: byEq("managedByKey", "outside"),
		ofManager: byEq("managedByKey"),
	},
} as const;

const GROUP_MEMBERS = {
	columns: ["group", "person", "sourceKey"],
	indexes: { byPerson: byEq("person"), byGroup: byEq("group") },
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
	readonly links: CacheOf<typeof Links, typeof LINKS>;
	readonly members: CacheOf<typeof WorkspaceMembers, typeof MEMBERS>;
	readonly switches: CacheOf<typeof Switches, typeof SWITCHES>;
	readonly ticks: CacheOf<typeof TickRows, typeof TICKS>;
	readonly persons: ReturnType<typeof cachePersons>;
	readonly groups: ReturnType<typeof cacheGroups>;
	readonly groupMembers: CacheOf<typeof GroupMembers, typeof GROUP_MEMBERS>;
	readonly marks: CacheOf<typeof Marks, typeof MARKS>;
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
		links: read(c.links),
		members: read(c.members),
		switches: read(c.switches),
		ticks: read(c.ticks),
		persons: read(c.persons),
		groups: read(c.groups),
		groupMembers: read(c.groupMembers),
		marks: read(c.marks),
		forms: read(c.forms),
	};
}

/** Every cached table of the things store, opened in its factory over its tables `t`. */
export function openCaches(self: StoreSelf, t: Tables): Caches {
	return {
		things: cacheThings(self, t),
		workspaces: cacheWorkspaces(self, t),
		links: self.cache(t.links, LINKS),
		members: self.cache(t.workspaceMembers, MEMBERS),
		switches: self.cache(t.switches, SWITCHES),
		ticks: self.cache(t.ticks, TICKS),
		persons: cachePersons(self, t),
		groups: cacheGroups(self, t),
		groupMembers: self.cache(t.groupMembers, GROUP_MEMBERS),
		marks: self.cache(t.marks, MARKS),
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
export type LinkLine = NonNullable<ReturnType<Caches["links"]["get"]>>;
export type MemberLine = NonNullable<ReturnType<Caches["members"]["get"]>>;
export type SwitchLine = NonNullable<ReturnType<Caches["switches"]["get"]>>;
export type TickLine = NonNullable<ReturnType<Caches["ticks"]["get"]>>;
export type GroupLine = NonNullable<ReturnType<Caches["groups"]["get"]>>;
export type PersonLine = NonNullable<ReturnType<Caches["persons"]["get"]>>;
export type GroupMemberLine = NonNullable<ReturnType<Caches["groupMembers"]["get"]>>;
export type MarkLine = NonNullable<ReturnType<Caches["marks"]["get"]>>;
