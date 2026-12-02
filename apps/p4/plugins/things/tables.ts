// The things store's own tables (data model F: on disk only what people set): things, the workspace tree (each
// workspace's own line: no workspace is a thing), links, who is put in where, switches, tick rows (item 112) and the
// install's default home view, with the indexes their named queries and writes search; the people tables are
// `people.ts`'s. Version 1 in p4's own data directory; until p4's first deploy they change in place. What a write tells
// besides what it touched (`Changes`).

import { arr, bool, defineColumns, defineTable, int, json, nul, str, type TableOf, union } from "@earendil-works/p4/v1";
import type { Touched } from "./access.ts";
import { Item, Party, Source as SourceSchema } from "./contract.ts";
import type { RetireArgs } from "./lifecycle.ts";
import type { PeopleTables } from "./people.ts";

/**
 * A thing's facts that decide no access, joined to its links (the index's thing facts map, decision 176) and to its
 * grants (the kind their ticks are of): its kind, its name, and how many workspaces it is linked in.
 */
export const ThingColumns = defineColumns("things.thing-columns", {
	columns: {
		thing: str(),
		kind: str(),
		name: str(),
		linkCount: int(),
	},
	key: ["thing"],
});

/**
 * Every thing: its kind (the interface it implements is its kind's, as registered now: target §7), its name, its own
 * default view (`""`: none), who made it and when, and its link count (the links it has in every workspace, kept in the
 * commit of every link and unlink by the store, its one writer: decision 176).
 */
export const Things = defineTable("things.things", {
	version: 1,
	columns: {
		thing: str(),
		kind: str(),
		name: str(),
		view: str(),
		madeBy: json(SourceSchema, { version: 1 }),
		madeByKey: str(),
		madeAt: int(),
		linkCount: int(),
	},
	key: ["thing"],
	// A plugin's one thing of a kind (`one.ts`), and the cleanup's "made by a source".
	indexes: { by_maker: ["madeByKey", "kind"] },
	exposes: ThingColumns,
});

/**
 * The tree: each workspace's own line (a workspace is no thing, target §8): its workspace kind, name, own default view
 * (`""`: none), who made it and when; its parent (`""`: Pi, the root), its two defaults, its path from the root (itself
 * last), also as text (each id and a `/`): children by parent, a subtree by the text's prefix (decision 107); and its
 * own archived mark (target §8: by whom, `null` for none, which is what tells a mark; and when, 0 for none).
 */
export const Workspaces = defineTable("things.workspaces", {
	version: 1,
	columns: {
		workspace: str(),
		kind: str(),
		name: str(),
		view: str(),
		madeBy: json(SourceSchema, { version: 1 }),
		madeByKey: str(),
		madeAt: int(),
		parent: str(),
		showsThings: bool(),
		showsPeople: bool(),
		path: json(arr(str()), { version: 1 }),
		archivedAt: int(),
		archivedBy: json(union([SourceSchema, nul()]), { version: 1 }),
		pathText: str(),
	},
	key: ["workspace"],
	indexes: { children: ["parent", "workspace"], under: ["pathText"] },
});

/**
 * A thing linked into a workspace, with its kind (no second read for it). By thing: where it is linked; by kind: a
 * workspace's things of one (the one-per-workspace check of a nearest-stacking kind; "things implementing X here" is
 * the kinds implementing X, from the registry, over it).
 */
export const Links = defineTable("things.links", {
	version: 1,
	columns: { workspace: str(), thing: str(), of: str() },
	key: ["workspace", "thing"],
	indexes: { by_thing: ["thing"], by_kind: ["workspace", "of"] },
});

/** A party put into a workspace, and who did it. By party; by source (its cleanup). */
export const WorkspaceMembers = defineTable("things.workspace-members", {
	version: 1,
	columns: {
		workspace: str(),
		partyKey: str(),
		party: json(Party, { version: 1 }),
		source: json(SourceSchema, { version: 1 }),
		sourceKey: str(),
	},
	key: ["workspace", "partyKey"],
	indexes: { by_party: ["partyKey"], by_source: ["sourceKey"] },
});

/** A thing or party from above, shown or hidden in a workspace by hand. By item: a deleted thing's switches. */
export const Switches = defineTable("things.switches", {
	version: 1,
	columns: { workspace: str(), itemKey: str(), item: json(Item, { version: 1 }), shown: bool() },
	key: ["workspace", "itemKey"],
	indexes: { by_item: ["itemKey"] },
});

/**
 * A tick row (item 112): one source's tick on a thing for a party, written in a workspace, given or withheld, of the
 * kind whose contract it names (the thing's kind, never changed; a workspace's own rows: the `Workspace` contract's, a
 * workspace being no thing), at the version of that contract it was written at (decision 172: read through
 * `tickMapping`). The kind on the row spares a workspace's read a join to its things (which a workspace's own rows
 * would miss). By source (its cleanup), by party (a deleted group's), by thing (a deleted thing's, wherever written).
 */
export const TickRows = defineTable("things.ticks", {
	version: 1,
	columns: {
		workspace: str(),
		thing: str(),
		kind: str(),
		partyKey: str(),
		party: json(Party, { version: 1 }),
		tick: str(),
		gives: bool(),
		version: int(),
		source: json(SourceSchema, { version: 1 }),
		sourceKey: str(),
	},
	key: ["workspace", "thing", "partyKey", "tick", "sourceKey"],
	indexes: { by_source: ["sourceKey"], by_party: ["partyKey"], by_thing: ["thing"] },
});

/** The install's default home view (row `home`; `HomeDefault`): its view id, set by an owner. No row: none set. */
export const HomeMark = defineTable("things.home", {
	version: 1,
	columns: { mark: str(), view: str() },
	key: ["mark"],
});

/**
 * What a write tells besides what it touched: the things it removed (their delete hooks run after the commit), the
 * persons it removed (their sign-ins end after it), and what it retires for its cleanup (`Retiring`).
 */
export type Changes = Touched & {
	readonly retired: Retired[];
	readonly signedOut: string[];
	/** The workspaces whose lines the write cut, with their path texts: their subtrees are cleared after it. */
	readonly cut: { readonly workspace: string; readonly pathText: string; readonly kind: string }[];
	/** The workspaces the write cleared: their kinds are told they are gone after it. */
	readonly cleared: string[];
	readonly retiring: Retiring;
};

/**
 * What one write retires, for its cleanup's last step (`Cleanup.settle`): the sources that went (the persons they made
 * are decided then), and the things, groups and cleared workspaces whose rows go too. The write's own reads still see
 * those rows: the survival check counts them as gone.
 */
export type Retiring = {
	readonly sources: Set<string>;
	readonly things: Set<string>;
	readonly groups: Set<string>;
	readonly workspaces: Set<string>;
};

/** A thing or workspace removed: its kind, whose `deleted` hook runs after the commit. */
export type Retired = RetireArgs;

/** The store's tables, as its factory declared them. */
export type Tables = PeopleTables & {
	readonly things: TableOf<typeof Things>;
	readonly workspaces: TableOf<typeof Workspaces>;
	readonly links: TableOf<typeof Links>;
	readonly workspaceMembers: TableOf<typeof WorkspaceMembers>;
	readonly switches: TableOf<typeof Switches>;
	readonly ticks: TableOf<typeof TickRows>;
	readonly home: TableOf<typeof HomeMark>;
};
