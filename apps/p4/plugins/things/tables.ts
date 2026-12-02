// The things store's own tables (data model F: on disk only what people set): things, the workspace tree (each
// workspace's own line: no workspace is a thing), links, who is put in where, switches, tick rows (item 112) and the
// install's default home view, with the indexes their named queries and writes search; the people tables are
// `people.ts`'s. Version 1 in p4's own data directory; until p4's first deploy they change in place. What a write tells
// besides the rows it changed (`Changes`).

import {
	arr,
	bool,
	defineColumns,
	defineTable,
	int,
	json,
	nul,
	obj,
	oneOf,
	type Static,
	str,
	type TableOf,
	union,
	unknown,
} from "@earendil-works/p4/v1";
import { Item, Party, Source as SourceSchema, TickFor } from "./contract.ts";
import type { RetireArgs } from "./lifecycle.ts";
import type { PeopleTables } from "./people.ts";

/**
 * A thing's facts that decide no access, joined to its links (a list's thing rows) and to its grants (the kind their
 * ticks are of): its kind, its name, and how many workspaces it is linked in.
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
 * A row's facts every list may show, filter and sort by (target §14, "Row facts, summaries and marks"), on things and
 * workspaces alike: when it was last active (`touchedAt`, ms; its making at first), what it asks of its viewers
 * (`attention`, one of `ATTENTION`), and its kind's summary (`summary`, `null` for none) with the summary's version it
 * was written at (`summaryVersion`, 0 for none): published by the kind's plugin after its own commit
 * (`Things.setFacts`); a summary of a version below the kind's in use is read in its shape (`summaries.ts`), never
 * rewritten by a job.
 */
const ROW_FACTS = {
	touchedAt: int(),
	attention: str(),
	summary: json(unknown(), { version: 1 }),
	summaryVersion: int(),
};

/**
 * Every thing: its kind (the interface it implements is its kind's, as registered now: target §7), its name, its own
 * default view (`""`: none), who made it and when, its link count (the links it has in every workspace, kept in the
 * commit of every link and unlink by the store, its one writer: decision 176), whether it is a fixed seed (target §8),
 * and its row facts.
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
		fixed: bool(),
		...ROW_FACTS,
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
 * own archived mark (target §8: by whom, `null` for none, which is what tells a mark; and when, 0 for none); and its
 * row facts (a session's activity and summary).
 */
export const Workspaces = defineTable("things.workspaces", {
	version: 1,
	columns: {
		workspace: str(),
		kind: str(),
		name: str(),
		/**
		 * The name folded (`foldName`): what lists order and the picker searches by, written with every name. Stored, so a
		 * change of `foldName`'s rule is a change of this column's data: it needs a migration (a new table version).
		 */
		sort: str(),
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
		...ROW_FACTS,
	},
	key: ["workspace"],
	// Children by parent (and kind); a subtree by the path text's prefix (and kind); a scope's lines by activity and by
	// attention (the views' plans); a kind's lines by folded name and by activity (the agents' picker walks).
	indexes: {
		by_name: ["kind", "sort", "workspace"],
		by_activity: ["kind", "touchedAt", "workspace"],
		children: ["parent", "workspace"],
		children_of: ["parent", "kind"],
		under: ["pathText"],
		under_of: ["kind", "pathText"],
		recent: ["parent", "touchedAt", "workspace"],
		attentive: ["parent", "attention"],
	},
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

/**
 * A person's mark on a row (target §14, "Marks"): one row per set mark (none for a mark at its fallback), its value as
 * the mark's schema says (`marks.ts`). Private: only the person's own lists read it. By row (a removed row's marks go
 * with it); by person and mark (a list's plan over one person's marks).
 */
export const Marks = defineTable("things.marks", {
	version: 1,
	columns: { person: str(), row: str(), mark: str(), value: json(unknown(), { version: 1 }) },
	key: ["person", "row", "mark"],
	indexes: { by_row: ["row"], by_person_mark: ["person", "mark"] },
});

/**
 * A kind's ticks as it last registered them (`kind-forms.ts`): its contract's version; each tick the things layer
 * knows, whom it is for and the known ticks it gives directly; the ticks its guests' defaults name; how several of its
 * things reaching one workspace combine; and its tick history: for each older version its contract's history has, what
 * each tick of that version became (its own name, a new one, a split's targets, none: Chord's `tickMapping`), so a row
 * written at any of them reads in the current names. What an uninstalled kind's things are answered by.
 */
export const RecordedTicks = obj({
	version: int(),
	ticks: arr(obj({ name: str(), for: TickFor, gives: arr(str()) })),
	guests: arr(str()),
	stacking: oneOf("all", "nearest"),
	history: arr(obj({ version: int(), ticks: arr(obj({ name: str(), now: arr(str()) })) })),
});

/** A kind's ticks as recorded (see `RecordedTicks`). */
export type RecordedTicks = Static<typeof RecordedTicks>;

/**
 * Each kind as this store last registered it (target §14, `kind-forms.ts`), cached, across restarts: the form of its
 * summary in use (`summaries.ts`: the version and its schema's fingerprint, what the stored summaries of the kind were
 * written in; version 0: none recorded) and a thing kind's ticks (`null`: a workspace kind's, whose ticks are the
 * `Workspace` contract's).
 */
export const KindForms = defineTable("things.kind-forms", {
	version: 1,
	columns: {
		kind: str(),
		version: int(),
		fingerprint: str(),
		ticks: json(union([RecordedTicks, nul()]), { version: 1 }),
	},
	key: ["kind"],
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
 * What a write tells besides the rows it changed (those the caches' feed tells the World): the things it removed (their
 * delete hooks run after the commit), the persons it removed (their sign-ins end after it), and what it retires for its
 * cleanup (`Retiring`).
 */
export type Changes = {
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
	readonly marks: TableOf<typeof Marks>;
	readonly kindForms: TableOf<typeof KindForms>;
};
