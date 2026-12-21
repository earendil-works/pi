// The things store's own tables (data model F: on disk only what people set), with the indexes their queries search.
// Version 1: a store starts from fresh data (target §23); a table's later versions migrate an older store (data.md).
//
// Every table of a workspace's content has `archivedAt`: 0 while live, else the value of the archive that took the row
// (one per archive, `ArchiveClock`). The store's caches keep only live rows, loaded by each table's index `live`.

import {
	arr,
	bool,
	EpochMs,
	evolveTable,
	type GroupId,
	ItemKey,
	int,
	json,
	KindName,
	lit,
	NO_TIME,
	nul,
	obj,
	opt,
	PartyKey,
	PersonId,
	type PluginName,
	SessionId,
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
	WorkspacePath,
} from "@earendil-works/pi-roam/v1";
import { Item, type OpensWith, Party, Source as SourceSchema, TickFor } from "./contract.ts";
import type { RetireArgs } from "./lifecycle.ts";
import type { PeopleTables } from "./people.ts";
import { thingsPlugin } from "./plugin.ts";
import { ElevationEnding, type RequestId } from "./request-contract.ts";
import { PartyRungs, Reach, type Role } from "./rungs.ts";

/** A thing's facts that decide no access, joined to its place (a list's thing rows): its kind and its name. */
export const ThingColumns = thingsPlugin.columns("thing-columns", {
	columns: { thing: ThingId, kind: KindName, name: str() },
	key: ["thing"],
});

/** A thing's or workspace's own default view when it has none (its kind's first opens). */
export const NO_VIEW = "" as ViewId;

/** A workspace line's two columns saying what it opens with (`Workspaces`' `view` and `opensApp`). */
export type OpensColumns = { readonly view: ViewId; readonly opensApp: boolean };

/** What a workspace line opens with, read from its columns. */
export function opensWithOf({ view, opensApp }: OpensColumns): OpensWith {
	if (view === NO_VIEW) return null;
	return opensApp ? { kind: "app", app: view } : { kind: "view", view };
}

/** `opensWith` as a workspace line's columns. */
export function opensColumnsOf(opensWith: OpensWith): OpensColumns {
	if (opensWith === null) return { view: NO_VIEW, opensApp: false };
	return opensWith.kind === "app"
		? { view: opensWith.app, opensApp: true }
		: { view: opensWith.view, opensApp: false };
}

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
 * What a thing runs as its row stores it (`policy-compile.ts` `ThingRuns`): a URL, or a program with its arguments and folder
 * (`null`: the server's home).
 */
export const RunsStored = union([
	obj({ kind: lit("url"), url: str() }),
	obj({ kind: lit("command"), command: str(), args: arr(str()), folder: union([nul(), str()]) }),
]);

/** A thing's `runsState` (what it runs, `policy.ts`): no fact recorded yet (an older thing, never judged). */
export const UNJUDGED = 0;
/** A thing's `runsState`: its fact is recorded, `runs` its committed value. */
export const SET = 1;
/** A change of what it runs is marked and not settled yet: the thing is closed for everyone until it is. */
export const CHANGING = 2;

/**
 * Version 1 of every thing: its kind (the interface it implements is its kind's, as registered now: target §7), its
 * name, its own default view (`""`: none), who made it and when, whether it is a fixed thing (written in its
 * workspace's make commit, never changed: target §8), and its row facts. Kept for the history and for the test that
 * opens an old store.
 */
export const ThingsV1 = thingsPlugin.table("things", {
	version: 1,
	columns: {
		thing: ThingId,
		kind: KindName,
		name: str(),
		view: str<ViewId>(),
		madeBy: json(SourceSchema, { version: 1 }),
		madeByKey: SourceKey,
		madeAt: EpochMs,
		fixed: bool(),
		...ROW_FACTS,
		...ARCHIVED_AT,
	},
	key: ["thing"],
	// A plugin's seeded thing of a kind (`one.ts`), and the cleanup's "made by a source"; the live rows (the cache's
	// load).
	indexes: { by_maker: ["madeByKey", "kind"], live: ["archivedAt", "thing"] },
	exposes: ThingColumns,
});

/** A thing nobody keeps from a config file (`keptBy`). Declared before `Things`: `evolveTable` runs its edit at once. */
export const NOT_KEPT = "" as PluginName;

/**
 * Every thing (version 2): version 1's columns, and who keeps it in step with a config file and from where (target
 * §8, "Kept things"): the keeper's name (`keptBy`, `NOT_KEPT`: nobody), the config layer of the entry it was kept
 * from (`keptLayer`, display only: written once the entry's value is applied), and the file's name (`keptFile`).
 * Written in a kept make's first commit, never added to a live thing; only a kept make's live step changes the layer.
 * Old rows get the defaults: nobody keeps them.
 */
export const ThingsV2 = evolveTable(ThingsV1, (t) =>
	t
		.add("keptBy", str<PluginName>({ default: NOT_KEPT }))
		.add("keptLayer", str({ default: "" }))
		.add("keptFile", str({ default: "" }))
		// A keeper's things from one file (`ThingsStore.kept.ofKeeper`).
		.index("by_keeper", ["keptBy", "keptFile", "thing"]),
);

/**
 * Every thing (version 3): version 2's columns, and what it runs for device policy (target §4, "Policy"; only things
 * of a kind whose things run something have one): its fact's state (`runsState`: `UNJUDGED` until the activation pass
 * records it, `SET`, `CHANGING` while a change is marked), the committed value when set (`runs`, placed), and the
 * mark's token while changing (`runsMark`, `""` otherwise). Old rows are unjudged.
 */
export const Things = evolveTable(ThingsV2, (t) =>
	t
		.add("runsState", int({ default: UNJUDGED }))
		.add("runs", opt(json(RunsStored, { version: 1 })))
		.add("runsMark", str({ default: "" }))
		// The activation pass's pages: a kind's live things not set yet.
		.index("pending_runs", ["runsState", "kind", "archivedAt", "thing"])
		// A kind's live things (the cache's `byKind`): what a change of the kind's policy judges again.
		.index("by_kind", ["kind", "archivedAt"]),
);

/**
 * The tree: each workspace's own line (a workspace is no thing, target §8): its workspace kind, name, what it opens
 * with (`view`: a view, or an app when `opensApp`; `""`: none), who made it and when; its parent (`""`: Pi, the root),
 * whether it is Private (rows from above stop here but Admin's) and whether things from above show here by default, its
 * path from the root as text (each id and a `/`, itself last; `pathOf` reads it as ids): children by parent, a subtree
 * by the text's prefix, one statement rewriting a moved subtree's (`replacePrefix`); its row facts (a
 * session's activity and summary); and its archive (see the file's head).
 */
export const Workspaces = thingsPlugin.table("workspaces", {
	version: 1,
	columns: {
		workspace: WorkspaceId,
		kind: KindName,
		name: str(),
		/**
		 * The name folded (`foldName`): what lists order and the picker searches by, written with every name. Stored, so
		 * a change of `foldName`'s rule is a change of this column's data: it needs a migration (a new table version).
		 */
		sort: str(),
		view: str<ViewId>(),
		/** Whether `view` names an app (Opens with an app, holding below) rather than a view of the workspace's own. */
		opensApp: bool(),
		madeBy: json(SourceSchema, { version: 1 }),
		madeByKey: SourceKey,
		madeAt: EpochMs,
		parent: WorkspaceId,
		private: bool(),
		showsThings: bool(),
		pathText: WorkspacePath,
		...ROW_FACTS,
		...ARCHIVED_AT,
		/** Whether `archivedAt` holds an archive's value: an equality index can seek the archived lines of a subtree. */
		archived: bool({ default: false }),
	},
	key: ["workspace"],
	// Children by parent (and kind); a subtree by the path text's prefix (and kind); a scope's lines by activity and by
	// attention (the views' plans); a kind's lines by folded name and by activity (stored; no cache keeps them in order
	// since the agents picker became a view reading its sessions' lines by key); the live lines (the cache's load); the
	// lines one archive took under a path (a restore's); whether any archived line lies under a path (a move's report,
	// and the archive list's seeks past each archived subtree: `archived` an equality, so the subtree's range seeks); a
	// parent's archived children (read by nothing: the archive list seeks by path; it goes with the tables' version
	// reset before the release, not by a version of its own).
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
 * A thing's place (target §8: every thing lives in one workspace, one row per thing, keyed by the thing), with its
 * kind (no second read for it). By workspace: the things living there; by kind: a workspace's things of one (the
 * one-per-workspace check of an `override` kind; "things implementing X here" is the kinds implementing X, from the
 * registry, over it).
 */
export const Places = thingsPlugin.table("places", {
	version: 1,
	columns: { thing: ThingId, workspace: WorkspaceId, kind: KindName, ...ARCHIVED_AT },
	key: ["thing"],
	indexes: {
		by_workspace: ["workspace", "thing"],
		by_kind: ["workspace", "kind"],
		live: ["archivedAt", "thing"],
		archived: ["workspace", "archivedAt", "thing"],
	},
});

/** Version 1: each committed secret and the ordinary Thing controlling its lifecycle, keyed by its token. */
const SecretsV1 = thingsPlugin.table("secrets", {
	version: 1,
	columns: { token: str(), thing: ThingId },
	key: ["token"],
	indexes: { by_thing: ["thing", "token"] },
});

/**
 * A secret's ordinary Thing and whether its ciphertext write has been committed, keyed by token. Version 2 keeps the
 * writes not yet committed here too (`committed: false`); a version 1 row is a committed one, and the writes version 1
 * keeps apart (`PendingSecretsV1`) move here as the store goes live (`movePendingSecrets`).
 */
export const Secrets = evolveTable(SecretsV1, (t) =>
	t
		.add("committed", bool({ default: true }))
		.dropIndex("by_thing")
		.index("by_commit_thing", ["committed", "thing"]),
);

/** The owner of every record stored without one: the secrets plugin's name (the column's default). */
export const SECRETS_OWNER = "pi.secrets" as PluginName;

/**
 * Records a plugin binds to a thing (`ThingRecords`): its token (unique across owners), the thing, whether its write
 * was committed, and the plugin owning it (`owner`), whose cleanup step runs when the thing is retired
 * (`ThingCleanups`). Version 3 of `Secrets` adds the owner: every row of an earlier version is the secrets plugin's.
 * Its stored name reads "secrets", for stores of earlier versions; the name is settled at the clean first release
 * (stores reset to version 1).
 */
export const ThingRecords = evolveTable(Secrets, (t) =>
	t
		.add("owner", str<PluginName>({ default: SECRETS_OWNER }))
		.dropIndex("by_commit_thing")
		.index("by_owner_commit_thing", ["owner", "committed", "thing"])
		.index("by_thing_owner", ["thing", "owner"]),
);

/**
 * Version 1's secret writes not yet committed to `secrets`: still declared so a store of version 1 keeps them until
 * they move into `Secrets` as `committed: false`; nothing writes it.
 */
export const PendingSecretsV1 = thingsPlugin.table("pending-secrets", {
	version: 1,
	columns: { token: str(), thing: ThingId },
	key: ["token"],
});

/**
 * A role row, version 1 (target §11): `party`'s role at `at`, a workspace (it holds there and below) or a thing (that
 * thing only), a rung or `none` (removed there), with the plugin roles it adds (`extras`); what wrote it (`source`:
 * `manual` by hand, the system, an invite link; what a cleanup or a link's revoke takes back) and who set it (`by`: a
 * person, a session's agents, the system or a plugin; Share's "Why?" only, no cleanup reads it). One row per party and
 * place or thing. By party (a person's or group's removal, an agent's archive), by source (a cleanup, a link's
 * people), by place or thing (Share's list, a removal), by archive. Kept for the history and for the test that opens
 * an old store.
 */
export const RolesV1 = thingsPlugin.table("roles", {
	version: 1,
	columns: {
		at: ThingOrWorkspaceId,
		partyKey: PartyKey,
		party: json(Party, { version: 1 }),
		role: str<Role>(),
		extras: json(arr(str()), { version: 1 }),
		source: json(SourceSchema, { version: 1 }),
		sourceKey: SourceKey,
		by: json(SourceSchema, { version: 1 }),
		byKey: SourceKey,
		...ARCHIVED_AT,
	},
	key: ["at", "partyKey"],
	// A party's rows by archive (an archive's agents' rows: index `live` would walk every live row). Who set a row
	// (`by_setter`): an automated source's cleanup takes the rows its links wrote, the links spent or gone too.
	indexes: {
		by_party: ["partyKey"],
		by_source: ["sourceKey"],
		by_setter: ["byKey", "sourceKey"],
		by_at: ["at"],
		live: ["archivedAt", "at", "partyKey"],
		archived_party: ["partyKey", "archivedAt"],
	},
});

/**
 * Every role row (version 2): version 1's, its rows by source found by party too (`by_source_party`, which serves
 * `by_source`'s reads): the open's sweep of a session's agents' maker rows (`store.ts`, agents get none: target §8)
 * seeks the agents' among the makers' rows, never walking people's.
 */
export const Roles = evolveTable(RolesV1, (t) =>
	t.dropIndex("by_source").index("by_source_party", ["sourceKey", "partyKey"]),
);

/** An elevation's `request` when no request granted it. */
export const NO_REQUEST = "" as RequestId;

/**
 * An elevation (target §11, "Elevations"): `party`'s Admin at workspace `at`, on top of its role row there (which it
 * neither changes nor replaces), given by a person (`by`) at `grantedAt`, until `until` (`NO_TIME`: until taken back),
 * through request `request` (`NO_REQUEST`: none). One per party and place: a second grant replaces the first. Deleted
 * at its end by the store's timer, by Take back, or with its place or party; held out by an archive as role rows are.
 * By place (the key's prefix: Share, a removal), by party and archive (the session's sheet, an archive's agents, a
 * party's removal), by end (the timer: the nearest `until`), by archive.
 */
export const Elevations = thingsPlugin.table("elevations", {
	version: 1,
	columns: {
		at: WorkspaceId,
		partyKey: PartyKey,
		party: json(Party, { version: 1 }),
		by: json(SourceSchema, { version: 1 }),
		grantedAt: EpochMs,
		until: EpochMs,
		request: str<RequestId>(),
		...ARCHIVED_AT,
	},
	key: ["at", "partyKey"],
	indexes: {
		by_until: ["until"],
		live: ["archivedAt", "at", "partyKey"],
		archived_party: ["partyKey", "archivedAt"],
	},
});

/**
 * An elevation's end its agents are still to be told of (target §11, "Elevations"): written in the commit that deleted
 * the elevation, its delivery started there once the store is live (the open's are started as it goes live), deleted
 * once placed or found to have no place. `id` (uuidv7) is the notice's identity, its delivery's key and the placement's
 * dedupe key; `place` its place's name at the end (a removed place's line is gone); `conversation` the one chosen
 * before its first attempt (the session's main then), kept for its retries.
 */
export const ElevationEnds = thingsPlugin.table("elevation-ends", {
	version: 1,
	columns: {
		id: str(),
		session: SessionId,
		at: WorkspaceId,
		place: str(),
		end: json(ElevationEnding, { version: 1 }),
		conversation: opt(str()),
	},
	key: ["id"],
});

/**
 * A person's mark on a row (target §14, "Marks"): one row per set mark (none for a mark at its fallback), its value as
 * the mark's schema says (`marks.ts`). Private: only the person's own lists read it. By row (a removed row's marks go
 * with it); by person and mark (a list's plan over one person's marks).
 */
export const Marks = thingsPlugin.table("marks", {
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
 * A kind's ticks as it last registered them, version 1 of the record (before `here`): kept for the history and for the
 * test that opens an old store.
 */
export const RecordedTicksV1 = obj({
	version: int(),
	ticks: arr(obj({ name: str(), for: TickFor, atLeast: Reach, gives: arr(str()) })),
	override: bool(),
});

/**
 * A kind's ticks as it last registered them, version 2 of the record (before `placeAtLeast`): kept for the history and
 * for the test that opens an old store.
 */
export const RecordedTicksV2 = obj({
	version: int(),
	ticks: arr(obj({ name: str(), for: TickFor, atLeast: Reach, here: bool(), gives: arr(str()) })),
	override: bool(),
});

/**
 * A kind's ticks as it last registered them (`kind-forms.ts`): its contract's version; each tick the things layer
 * knows, whom it is for, its reach (the lowest rung and the plugin roles that have it), whether that rung is read at
 * the place a thing is opened through (`here`) and the known ticks it gives directly, what its rung table is built
 * from; whether a nearer thing of it overrides those above; and the rung per party kind it asks at a place to hide,
 * move or remove one there (`placeAtLeast`, `null`: none). What an uninstalled kind's things are answered by.
 */
export const RecordedTicks = obj({
	version: int(),
	ticks: arr(obj({ name: str(), for: TickFor, atLeast: Reach, here: bool(), gives: arr(str()) })),
	override: bool(),
	placeAtLeast: union([PartyRungs, nul()]),
});

/** A kind's ticks as recorded (see `RecordedTicks`). */
export type RecordedTicks = Static<typeof RecordedTicks>;

/**
 * Each kind as this store last registered it (target §14, `kind-forms.ts`), cached, across restarts, version 1: its
 * ticks recorded without `here`. Kept for the history and for the test that opens an old store.
 */
export const KindFormsV1 = thingsPlugin.table("kind-forms", {
	version: 1,
	columns: {
		kind: KindName,
		version: int(),
		fingerprint: str(),
		ticks: json(union([RecordedTicksV1, nul()]), { version: 1 }),
	},
	key: ["kind"],
});

/**
 * Each kind as this store last registered it (target §14, `kind-forms.ts`), cached, across restarts, version 2: its
 * ticks recorded with `here`, without `placeAtLeast`. Kept for the history and for the test that opens an old store.
 */
export const KindFormsV2 = evolveTable(KindFormsV1, (t) =>
	t.json("ticks", json(union([RecordedTicksV2, nul()]), { version: 2, migrate: (old) => withHere(old) })),
);

/** A version 1 cell (`old`) read as version 2: each tick read where its rung lives (`here` false). */
function withHere(old: unknown): Static<typeof RecordedTicksV2> | null {
	// Version 1's cells passed its schema when they were written.
	const v1 = old as Static<typeof RecordedTicksV1> | null;
	return v1 === null ? null : { ...v1, ticks: v1.ticks.map((tick) => ({ ...tick, here: false })) };
}

/**
 * Each kind as this store last registered it (target §14, `kind-forms.ts`), cached, across restarts (version 3): the
 * form of its summary in use (`summaries.ts`: the version and its schema's fingerprint, what the stored summaries of
 * the kind were written in; version 0: none recorded) and a thing kind's ticks (`null`: a workspace kind's, whose
 * ticks are the `Workspace` contract's), each with its `here`, and its `placeAtLeast`: a record version 2 wrote asks
 * none (`null`), as no kind did before it; the kind's next registration records it anew.
 */
export const KindForms = evolveTable(KindFormsV2, (t) =>
	t.json(
		"ticks",
		json(union([RecordedTicks, nul()]), {
			version: 3,
			// A cell migrates on access from the version it was stored at: version 1's through version 2.
			migrate: (old, from) => {
				// Version 2's cells passed its schema when they were written.
				const v2 = from === 1 ? withHere(old) : (old as Static<typeof RecordedTicksV2> | null);
				return v2 === null ? null : { ...v2, placeAtLeast: null };
			},
		}),
	),
);

/**
 * The last archive's value (`archive.ts`): one row. An archive takes the clock's time, or one past the last value when
 * the clock went back, so no two archives share a value and a restore brings back exactly what its archive took.
 */
export const ArchiveClock = thingsPlugin.table("archive-clock", {
	version: 1,
	columns: { clock: str(), archivedAt: EpochMs },
	key: ["clock"],
});

/** A thing from above, shown or hidden in a workspace by hand. By item: a deleted thing's switches. */
export const Switches = thingsPlugin.table("switches", {
	version: 1,
	columns: {
		workspace: WorkspaceId,
		itemKey: ItemKey,
		item: json(Item, { version: 1 }),
		shown: bool(),
		...ARCHIVED_AT,
	},
	key: ["workspace", "itemKey"],
	// An item's switches by archive (index `live` would walk every live switch).
	indexes: {
		by_item: ["itemKey"],
		live: ["archivedAt", "workspace", "itemKey"],
		archived_item: ["itemKey", "archivedAt"],
	},
});

/**
 * The last value from the config files pushed to each seeded kind's field (the file-change record: a field is pushed
 * again only once the file's value differs from it; `policy-records.ts`). Read whole at open: a row per field a file
 * sets. No generation is stored: the config reader counts them per process.
 */
export const PolicyPushed = thingsPlugin.table("policy-pushed", {
	version: 1,
	columns: { kind: KindName, field: str(), value: json(unknown(), { version: 1 }) },
	key: ["kind", "field"],
});

/** The install's default app (row `home`; `DefaultApp`): its app id, set by an owner. No row: none set. */
export const HomeMark = thingsPlugin.table("home", {
	version: 1,
	columns: { mark: str(), app: str<ViewId>() },
	key: ["mark"],
});

/**
 * What a write tells besides the rows it changed (those the caches' feed tells the World): the things it removed (their
 * delete hooks run after the commit), the persons it removed (the plugins' steps for them run after it), and what it
 * retires for its cleanup (`Retiring`).
 */
export type Changes = {
	readonly retired: Retired[];
	readonly removedPersons: PersonId[];
	/** The workspaces whose lines the write cut (with their names, told to the agents elevated there): cleared after. */
	readonly cut: { readonly workspace: WorkspaceId; readonly kind: KindName; readonly name: string }[];
	/** The workspaces the write cleared: their kinds are told they are gone after it. */
	readonly cleared: WorkspaceId[];
	/**
	 * The live workspaces whose archived children the write changed (a restore, the removal of an archived workspace:
	 * with the archive, whose lines leaving the caches tell the lists, the only writes of archived rows a caller makes):
	 * the archive lists at and above them are asked after it (the caches tell nothing of an archived row).
	 */
	readonly archivedUnder: Set<WorkspaceId>;
	/**
	 * The live workspaces right below which the write removed archived workspaces: the World's pulses reading archived
	 * lines are told after it (`pulses.ts`; a restore's lines coming back tell them through the caches).
	 */
	readonly archivedRemoved: Set<WorkspaceId>;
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
	readonly places: TableOf<typeof Places>;
	readonly records: TableOf<typeof ThingRecords>;
	readonly roles: TableOf<typeof Roles>;
	readonly elevations: TableOf<typeof Elevations>;
	readonly elevationEnds: TableOf<typeof ElevationEnds>;
	readonly switches: TableOf<typeof Switches>;
	readonly marks: TableOf<typeof Marks>;
	readonly kindForms: TableOf<typeof KindForms>;
	readonly archiveClock: TableOf<typeof ArchiveClock>;
	readonly home: TableOf<typeof HomeMark>;
};
