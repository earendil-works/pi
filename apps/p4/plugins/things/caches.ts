// The things store's tables in memory (Chord's cached tables, design §10): every live table the World reads, cached
// whole in the store's factory, with the indexes its rules and lists read. Each index mirrors a table index
// (`tables.ts`, `people.ts`). The `json` columns a rule or a Who may line shows are listed (a tick row's party and
// source, a member's source, an archived mark's author); the rest stay on disk (a path, a maker).

import {
	byEq,
	byPrefix,
	type CachedTableOf,
	type CacheSpec,
	type StoreSelf,
	type TableDefinition,
} from "@earendil-works/p4/v1";
import type { GroupMembers, Groups, Persons } from "./people.ts";
import type { Links, Switches, Tables, Things, TickRows, WorkspaceMembers, Workspaces } from "./tables.ts";

const THINGS = { columns: ["thing", "kind", "name", "view", "madeByKey", "madeAt", "linkCount"] } as const;

const WORKSPACES = {
	columns: [
		"workspace",
		"kind",
		"name",
		"view",
		"madeByKey",
		"madeAt",
		"parent",
		"showsThings",
		"showsPeople",
		"archivedAt",
		"archivedBy",
		"pathText",
	],
	indexes: { children: byEq("parent"), under: byPrefix("pathText") },
} as const;

const LINKS = { indexes: { here: byEq("workspace"), byThing: byEq("thing") } } as const;

const MEMBERS = {
	columns: ["workspace", "partyKey", "source", "sourceKey"],
	indexes: { here: byEq("workspace"), byParty: byEq("partyKey") },
} as const;

const SWITCHES = { columns: ["workspace", "itemKey", "shown"], indexes: { here: byEq("workspace") } } as const;

const TICKS = {
	columns: ["workspace", "thing", "kind", "partyKey", "party", "tick", "gives", "version", "source", "sourceKey"],
	indexes: { here: byEq("workspace"), byThing: byEq("thing") },
} as const;

const PERSONS = { columns: ["person", "name", "owner"] } as const;

const GROUPS = { columns: ["group", "name", "managedBy", "managedByKey", "outside"] } as const;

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
	readonly things: CacheOf<typeof Things, typeof THINGS>;
	readonly workspaces: CacheOf<typeof Workspaces, typeof WORKSPACES>;
	readonly links: CacheOf<typeof Links, typeof LINKS>;
	readonly members: CacheOf<typeof WorkspaceMembers, typeof MEMBERS>;
	readonly switches: CacheOf<typeof Switches, typeof SWITCHES>;
	readonly ticks: CacheOf<typeof TickRows, typeof TICKS>;
	readonly persons: CacheOf<typeof Persons, typeof PERSONS>;
	readonly groups: CacheOf<typeof Groups, typeof GROUPS>;
	readonly groupMembers: CacheOf<typeof GroupMembers, typeof GROUP_MEMBERS>;
};

/** Every cached table of the things store, opened in its factory over its tables `t`. */
export function openCaches(self: StoreSelf, t: Tables): Caches {
	return {
		things: self.cache(t.things, THINGS),
		workspaces: self.cache(t.workspaces, WORKSPACES),
		links: self.cache(t.links, LINKS),
		members: self.cache(t.workspaceMembers, MEMBERS),
		switches: self.cache(t.switches, SWITCHES),
		ticks: self.cache(t.ticks, TICKS),
		persons: self.cache(t.persons, PERSONS),
		groups: self.cache(t.groups, GROUPS),
		groupMembers: self.cache(t.groupMembers, GROUP_MEMBERS),
	};
}

/** A cached row of each table, as the World reads it. */
export type WorkspaceLine = NonNullable<ReturnType<Caches["workspaces"]["get"]>>;
export type ThingLine = NonNullable<ReturnType<Caches["things"]["get"]>>;
export type LinkLine = NonNullable<ReturnType<Caches["links"]["get"]>>;
export type MemberLine = NonNullable<ReturnType<Caches["members"]["get"]>>;
export type SwitchLine = NonNullable<ReturnType<Caches["switches"]["get"]>>;
export type TickLine = NonNullable<ReturnType<Caches["ticks"]["get"]>>;
export type GroupLine = NonNullable<ReturnType<Caches["groups"]["get"]>>;
