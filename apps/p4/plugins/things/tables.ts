// The things store's own tables (data model F: on disk only what people set): things, the workspace tree (each
// workspace's own line: no workspace is a thing), links, Things-owned secrets, who is put in where, switches, tick rows
// (item 112) and the install's default home view, with the indexes their named queries and writes search; the
// people tables are
// `people.ts`'s. Version 1 in p4's own data directory; until p4's first deploy they change in place. What a write tells
// besides the rows it changed (`Changes`).
//
// The archive (target §8, "Archived workspaces"; `archive.ts`): every table of a workspace's content has `archivedAt`,
// 0 while live, else the value of the archive that took the row (one value per archive, `ArchiveClock`); the store's
// caches keep only live rows (`caches.ts`: a cache's `where`), each table's index `live` is what such a cache loads by.

import {
	arr,
	bool,
	defineColumns,
	defineTable,
	EpochMs,
	evolveTable,
	type GroupId,
	ItemKey,
	int,
	json,
	KindName,
	NO_TIME,
	nul,
	obj,
	oneOf,
	PartyKey,
	PersonId,
	SourceKey,
	type Static,
	str,
	type TableOf,
	ThingId,
	ThingOrWorkspaceId,
	union,
	unknown,
	type ViewId,
	WorkspaceId,
	type WorkspacePath,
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
		thing: ThingId,
		kind: KindName,
		name: str(),
		linkCount: int(),
	},
	key: ["thing"],
});

/** A thing's or workspace's own default view when it has none (its kind's first opens). */
export const NO_VIEW = "" as ViewId;

/** A live row's `archivedAt`: no archive took it. */
export const NOT_ARCHIVED = NO_TIME;

/** 0 while a row is live, else the value of the archive that took it (see the file's head). */
const ARCHIVED_AT = { archivedAt: int<EpochMs>({ default: NOT_ARCHIVED }) };

/**
 * A row's facts every list may show, filter and sort by (target §14, "Row facts, summaries and marks"), on things and
 * workspaces alike: when it was last active (`touchedAt`, ms; its making at first), what it asks of its viewers
 * (`attention`, one of `ATTENTION`), and its kind's summary (`summary`, `null` for none) with the summary's version it
 * was written at (`summaryVersion`, 0 for none): published by the kind's plugin after its own commit
 * (`Things.setFacts`); a summary of a version below the kind's in use is read in its shape (`summaries.ts`), never
 * rewritten by a job.
 */
const ROW_FACTS = {
	touchedAt: EpochMs,
	attention: str(),
	summary: json(unknown(), { version: 1 }),
	summaryVersion: int(),
};

/**
 * Every thing: its kind (the interface it implements is its kind's, as registered now: target §7), its name, its own
 * default view (`""`: none), who made it and when, its link count (the links it has in every workspace, kept in the
 * commit of every link and unlink by the store, its one writer: decision 176), whether it is a fixed thing (written
 * in its workspace's make commit, never changed: target §8), and its row facts.
 */
export const Things = defineTable("things.things", {
	version: 1,
	columns: {
		thing: ThingId,
		kind: KindName,
		name: str(),
		view: str<ViewId>(),
		madeBy: json(SourceSchema, { version: 1 }),
		madeByKey: SourceKey,
		madeAt: EpochMs,
		linkCount: int(),
		fixed: bool(),
		...ROW_FACTS,
		...ARCHIVED_AT,
	},
	key: ["thing"],
	// A plugin's one thing of a kind (`one.ts`), and the cleanup's "made by a source"; the live rows (the cache's load).
	indexes: { by_maker: ["madeByKey", "kind"], live: ["archivedAt", "thing"] },
	exposes: ThingColumns,
});

/**
 * The tree: each workspace's own line (a workspace is no thing, target §8): its workspace kind, name, own default view
 * (`""`: none), who made it and when; its parent (`""`: Pi, the root), its two defaults, its path from the root as text
 * (each id and a `/`, itself last; `pathOf` reads it as ids): children by parent, a subtree by the text's prefix
 * (decision 107), one statement rewriting a moved subtree's (`replacePrefix`); its row facts (a session's activity and
 * summary); and its archive (see the file's head).
 */
export const Workspaces = defineTable("things.workspaces", {
	version: 1,
	columns: {
		workspace: WorkspaceId,
		kind: KindName,
		name: str(),
		/**
		 * The name folded (`foldName`): what lists order and the picker searches by, written with every name. Stored, so a
		 * change of `foldName`'s rule is a change of this column's data: it needs a migration (a new table version).
		 */
		sort: str(),
		view: str<ViewId>(),
		madeBy: json(SourceSchema, { version: 1 }),
		madeByKey: SourceKey,
		madeAt: EpochMs,
		parent: WorkspaceId,
		showsThings: bool(),
		showsPeople: bool(),
		pathText: str<WorkspacePath>(),
		...ROW_FACTS,
		...ARCHIVED_AT,
		/** Whether `archivedAt` holds an archive's value: an equality index can seek the archived lines of a subtree. */
		archived: bool({ default: false }),
	},
	key: ["workspace"],
	// Children by parent (and kind); a subtree by the path text's prefix (and kind); a scope's lines by activity and by
	// attention (the views' plans); a kind's lines by folded name and by activity (the agents' picker walks); the live
	// lines (the cache's load); the lines one archive took under a path (a restore's); whether any archived line lies
	// under a path (a move's report: `archived` an equality, so the subtree's range seeks); a parent's archived children
	// (the archived children list, sorted in memory).
	indexes: {
		live: ["archivedAt", "workspace"],
		archived_under: ["archivedAt", "pathText"],
		archived_paths: ["archived", "pathText", "workspace"],
		archived_children: ["parent", "archivedAt", "workspace"],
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

/** Pi's line's `parent`: above the root (Pi is the one line whose parent names no workspace). */
export const NO_PARENT = "" as WorkspaceId;

/** The ids of path text `pathText`, from the root down (each id is followed by a `/`). */
export function pathOf(pathText: WorkspacePath): WorkspaceId[] {
	// The ids the tree wrote into the path text, typed as they were (the text holds no type).
	return pathText.split("/").slice(0, -1) as WorkspaceId[];
}

/**
 * A thing linked into a workspace, with its kind (no second read for it). By thing: where it is linked; by kind: a
 * workspace's things of one (the one-per-workspace check of a nearest-stacking kind; "things implementing X here" is
 * the kinds implementing X, from the registry, over it).
 */
export const LinksV1 = defineTable("things.links", {
	version: 1,
	columns: { workspace: WorkspaceId, thing: ThingId, of: KindName, ...ARCHIVED_AT },
	key: ["workspace", "thing"],
	indexes: { by_thing: ["thing"], by_kind: ["workspace", "of"], live: ["archivedAt", "workspace", "thing"] },
});

/** Version 2: the thing's kind is `kind` (was `of`), as every kind name is called. */
export const Links = evolveTable(LinksV1, (t) => t.rename("of", "kind"));

/**
 * Each secret associated with an ordinary Thing, including Pi's fixed vault and encrypted-value reference. Things
 * holds neither encrypted values nor keys.
 */
export const Secrets = defineTable("things.secrets", {
	version: 1,
	columns: { tokenHash: str(), thing: ThingId, vault: ThingId, reference: str() },
	key: ["tokenHash"],
	indexes: { by_thing: ["thing", "tokenHash"], by_vault: ["vault", "tokenHash"] },
});

/** One secret write not yet committed to `things.secrets`, fenced by the current Secrets object. */
export const PendingSecrets = defineTable("things.pending-secrets", {
	version: 1,
	columns: {
		writer: str(),
		tokenHash: str(),
		thing: ThingId,
		vault: ThingId,
		reference: str(),
		revision: str(),
	},
	key: ["tokenHash"],
	indexes: { by_writer: ["writer", "tokenHash"] },
});

/** The Secrets object currently allowed to reserve and commit secret writes. */
export const SecretWriter = defineTable("things.secret-writer", {
	version: 1,
	columns: { row: str(), writer: str() },
	key: ["row"],
});

/** A party put into a workspace, and who did it. By party; by source (its cleanup). */
export const WorkspaceMembers = defineTable("things.workspace-members", {
	version: 1,
	columns: {
		workspace: WorkspaceId,
		partyKey: PartyKey,
		party: json(Party, { version: 1 }),
		source: json(SourceSchema, { version: 1 }),
		sourceKey: SourceKey,
		...ARCHIVED_AT,
	},
	key: ["workspace", "partyKey"],
	// A party's rows by archive (an archive's agents' rows: index `live` would walk every live row).
	indexes: {
		by_party: ["partyKey"],
		by_source: ["sourceKey"],
		live: ["archivedAt", "workspace", "partyKey"],
		archived_party: ["partyKey", "archivedAt"],
	},
});

/**
 * A person's mark on a row (target §14, "Marks"): one row per set mark (none for a mark at its fallback), its value as
 * the mark's schema says (`marks.ts`). Private: only the person's own lists read it. By row (a removed row's marks go
 * with it); by person and mark (a list's plan over one person's marks).
 */
export const Marks = defineTable("things.marks", {
	version: 1,
	columns: {
		person: PersonId,
		row: ThingOrWorkspaceId,
		mark: str(),
		value: json(unknown(), { version: 1 }),
		...ARCHIVED_AT,
	},
	key: ["person", "row", "mark"],
	// A row's marks by archive (an archive's marks: index `live` would walk every live mark).
	indexes: {
		by_row: ["row"],
		by_person_mark: ["person", "mark"],
		live: ["archivedAt", "person", "row", "mark"],
		archived_row: ["row", "archivedAt"],
	},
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
		kind: KindName,
		version: int(),
		fingerprint: str(),
		ticks: json(union([RecordedTicks, nul()]), { version: 1 }),
	},
	key: ["kind"],
});

/**
 * The last archive's value (`archive.ts`): one row. An archive takes the clock's time, or one past the last value when
 * the clock went back, so no two archives share a value and a restore brings back exactly what its archive took.
 */
export const ArchiveClockV1 = defineTable("things.archive-clock", {
	version: 1,
	columns: { clock: str(), last: EpochMs },
	key: ["clock"],
});

/** Version 2: the last archive's value is `archivedAt` (was `last`), as the rows it stamps call it. */
export const ArchiveClock = evolveTable(ArchiveClockV1, (t) => t.rename("last", "archivedAt"));

/** A thing or party from above, shown or hidden in a workspace by hand. By item: a deleted thing's switches. */
export const Switches = defineTable("things.switches", {
	version: 1,
	columns: {
		workspace: WorkspaceId,
		itemKey: ItemKey,
		item: json(Item, { version: 1 }),
		shown: bool(),
		...ARCHIVED_AT,
	},
	key: ["workspace", "itemKey"],
	// An item's switches by archive (an archive's agents' switches: index `live` would walk every live switch).
	indexes: {
		by_item: ["itemKey"],
		live: ["archivedAt", "workspace", "itemKey"],
		archived_item: ["itemKey", "archivedAt"],
	},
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
		workspace: WorkspaceId,
		thing: ThingOrWorkspaceId,
		kind: KindName,
		partyKey: PartyKey,
		party: json(Party, { version: 1 }),
		tick: str(),
		gives: bool(),
		version: int(),
		source: json(SourceSchema, { version: 1 }),
		sourceKey: SourceKey,
		...ARCHIVED_AT,
	},
	key: ["workspace", "thing", "partyKey", "tick", "sourceKey"],
	indexes: {
		by_source: ["sourceKey"],
		by_party: ["partyKey"],
		by_thing: ["thing"],
		// A party's rows by archive (an archive's agents' rows: index `live` would walk every live row).
		archived_party: ["partyKey", "archivedAt"],
		live: ["archivedAt", "workspace", "thing", "partyKey", "tick", "sourceKey"],
	},
});

/** The install's default app (row `home`; `DefaultApp`): its app id, set by an owner. No row: none set. */
export const HomeMark = defineTable("things.home", {
	version: 1,
	columns: { mark: str(), app: str<ViewId>() },
	key: ["mark"],
});

/**
 * What a write tells besides the rows it changed (those the caches' feed tells the World): the things it removed (their
 * delete hooks run after the commit), the persons it removed (their sign-ins end after it), and what it retires for its
 * cleanup (`Retiring`).
 */
export type Changes = {
	readonly retired: Retired[];
	readonly signedOut: PersonId[];
	/** The workspaces whose lines the write cut: their subtrees are cleared after it. */
	readonly cut: { readonly workspace: WorkspaceId; readonly kind: KindName }[];
	/** The workspaces the write cleared: their kinds are told they are gone after it. */
	readonly cleared: WorkspaceId[];
	/**
	 * The live workspaces whose archived children the write changed (an archive, a restore, the removal of an archived
	 * workspace: the only writes of archived rows a caller makes): their archived folds, and every archived roots list,
	 * are asked after it (the caches tell nothing of an archived row).
	 */
	readonly archivedUnder: Set<WorkspaceId>;
	readonly retiring: Retiring;
};

/**
 * What one write retires, for its cleanup's last step (`Cleanup.settle`): the sources that went (the persons they made
 * are decided then), and the things, groups and cleared workspaces whose rows go too. The write's own reads still see
 * those rows: the survival check counts them as gone.
 */
export type Retiring = {
	readonly sources: Set<SourceKey>;
	readonly things: Set<ThingId>;
	readonly groups: Set<GroupId>;
	readonly workspaces: Set<WorkspaceId>;
};

/** A thing or workspace removed: its kind, whose `deleted` hook runs after the commit. */
export type Retired = RetireArgs;

/** The store's tables, as its factory declared them. */
export type Tables = PeopleTables & {
	readonly things: TableOf<typeof Things>;
	readonly workspaces: TableOf<typeof Workspaces>;
	readonly links: TableOf<typeof Links>;
	readonly secrets: TableOf<typeof Secrets>;
	readonly pendingSecrets: TableOf<typeof PendingSecrets>;
	readonly secretWriter: TableOf<typeof SecretWriter>;
	readonly workspaceMembers: TableOf<typeof WorkspaceMembers>;
	readonly switches: TableOf<typeof Switches>;
	readonly ticks: TableOf<typeof TickRows>;
	readonly marks: TableOf<typeof Marks>;
	readonly kindForms: TableOf<typeof KindForms>;
	readonly archiveClock: TableOf<typeof ArchiveClock>;
	readonly home: TableOf<typeof HomeMark>;
};
