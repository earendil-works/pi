// What discovery needs before any plugin loads (the app's switches; the plugin sources' list and what each resolved
// to): a base-owned local in the server store, written through the base's core facet, and read in SQL on the closed
// store before the first discovery, because the selection filters that discovery and no facet is served before it.
//
// The bootstrap rule: the columns `readSelectionStore` reads keep their names and meaning at every version of their
// table. A version may add columns or indexes, never rename, drop or re-encode these; one that must is a new table.
// They are scalars: a `json(...)` column migrates its cells lazily when Chord reads them, which a reader below Chord
// can't.

import { existsSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import {
	arr,
	bool,
	type ColumnsOf,
	checkValue,
	EpochMs,
	epochNow,
	type FacetHost,
	int,
	json,
	method,
	obj,
	oneOf,
	opt,
	type PiRoamPrincipal,
	PluginName,
	plugin,
	query,
	type RowOf,
	type Schema,
	type Static,
	str,
	type TableDefinition,
	type Tx,
} from "@earendil-works/pi-roam/v1";
import { pluginNameProblem } from "./api/v1/shared/plugin.ts";
import { Artifact, PluginOnOff, PluginSourceKey } from "./api/v1/shared/plugin-state.ts";
import type { ServerConfig } from "./config/config-file.ts";
import { PiConfigFile } from "./config/pi-config.ts";

/** The base's names for the plugins' state: `pi.plugin-state.<short>`. */
const pluginState = plugin("pi.plugin-state");

/** The app's switches: a plugin by its declared name, on or off. Bootstrap columns: `plugin`, `on`. */
const Switches = pluginState.table("switches", {
	version: 1,
	columns: { plugin: PluginName, on: bool(), switchedAt: EpochMs },
	key: ["plugin"],
});

/** The app's list's columns (see `AppSources`). */
const APP_SOURCE_COLUMN_SCHEMAS = {
	source: PluginSourceKey,
	request: str(),
	addedAt: EpochMs,
	artifactKind: str(),
	npmName: opt(str()),
	version: opt(str()),
	url: opt(str()),
	refKind: opt(str()),
	refName: opt(str()),
	commit: opt(str()),
	path: opt(str()),
};

/**
 * The app's list of plugin sources: per source its lossless request, when it was added (not a bootstrap column), and
 * the artifact the owner approved, one group of columns per artifact kind.
 */
export const AppSources = pluginState.table("sources", {
	version: 1,
	columns: APP_SOURCE_COLUMN_SCHEMAS,

	key: ["source"],
});

/** What's new's boundary per plugin: the version each plugin of a source ran before its last update. */
const Boundary = arr(obj({ plugin: PluginName, version: str() }));

/** The sources' records' columns (see `SourceRecords`). */
const SOURCE_RECORD_COLUMN_SCHEMAS = {
	source: PluginSourceKey,
	layer: str(),
	request: str(),
	revision: int(),
	runningRequest: opt(str()),
	runningKind: opt(str()),
	runningNpmName: opt(str()),
	runningVersion: opt(str()),
	runningUrl: opt(str()),
	runningRefKind: opt(str()),
	runningRefName: opt(str()),
	runningCommit: opt(str()),
	runningPath: opt(str()),
	copy: opt(str()),
	targetKind: opt(str()),
	targetNpmName: opt(str()),
	targetVersion: opt(str()),
	targetUrl: opt(str()),
	targetRefKind: opt(str()),
	targetRefName: opt(str()),
	targetCommit: opt(str()),
	targetPath: opt(str()),
	targetCopy: opt(str()),
	pending: str(),
	pendingWhy: opt(str()),
	failedRequest: opt(str()),
	failedWhy: opt(str()),
	publishedAt: opt(EpochMs),
	boundary: opt(json(Boundary, { version: 1 })),
};

/**
 * What each source resolved to: its layer and the request it tracks, the running artifact (its columns absent: nothing
 * approved runs yet), a retry's target, a pending install or removal, an admin request that failed to load. Every
 * column but `publishedAt` and `boundary` is a bootstrap column.
 */
export const SourceRecords = pluginState.table("source-records", {
	version: 1,
	columns: SOURCE_RECORD_COLUMN_SCHEMAS,

	key: ["source"],
});

/**
 * The last revision any source record was given, in one row (`at: "last"`): a record's revision is never given twice,
 * also across a removal and a new install of the same source, so a change made against a removed record never
 * matches its successor. A store from before it has no row: the next revision is then above every stored one.
 */
export const SourceRevisions = pluginState.table("source-revisions", {
	version: 1,
	columns: { at: str(), last: int() },
	key: ["at"],
});

/** The one row of `SourceRevisions`. */
const LAST = "last";

/** A row of the app's sources list. */
export type AppSource = RowOf<ColumnsOf<typeof AppSources>>;

/** A row of the sources' records. */
export type SourceRecord = RowOf<ColumnsOf<typeof SourceRecords>>;

/** What the start reads of an app source: every column but `addedAt`. */
export type AppSourceBootstrap = Omit<AppSource, "addedAt">;

/** What the start reads of a source's record: every column but `publishedAt` and `boundary`. */
export type SourceRecordBootstrap = Omit<SourceRecord, "publishedAt" | "boundary">;

/**
 * A source record as a method carries it: its columns, the boundary as plain data (a `json` column's schema describes
 * the stored cell, not the value).
 */
const { boundary: _boundary, ...recordColumns } = SOURCE_RECORD_COLUMN_SCHEMAS;
const SourceRecordValue = obj({ ...recordColumns, boundary: opt(Boundary) });

/** A source record as a publication writes it: every column but `revision`, which the write raises. */
const { revision: _revision, ...recordWriteColumns } = recordColumns;

/**
 * One publication of plugin sources (target §21, "Plugin sources"): the app's rows written and removed, the records
 * written (whole, their revisions raised) and removed, in one transaction: the durable point. `generation`: the
 * `pi.json` generation it was judged against, which must still be the newest when it commits.
 */
const PublishSources = obj({
	app: arr(obj(APP_SOURCE_COLUMN_SCHEMAS)),
	appRemoved: arr(PluginSourceKey),
	records: arr(obj({ ...recordWriteColumns, boundary: opt(Boundary) })),
	recordsRemoved: arr(PluginSourceKey),
	generation: opt(int()),
});

/** The app's list and the records, whole. */
const StoredSources = obj({ app: arr(obj(APP_SOURCE_COLUMN_SCHEMAS)), records: arr(SourceRecordValue) });

/** A publication's records as committed, each with its new revision. */
const PublishedSources = obj({ records: arr(SourceRecordValue) });

/** The plugins' state the base keeps; each write one transaction. */
export const PluginStateStore = pluginState.local("store", {
	version: 2,
	params: {},
	members: {
		/** Writes each switch's row whole, stamped now. */
		switch: method(obj({ switches: arr(PluginOnOff) })),
		/**
		 * Writes a publication of plugin sources in one transaction; answers the records as committed. Refused
		 * (`PiConfigMoved`) when `pi.json` has a newer generation than the one it was judged against.
		 */
		publishSources: method(PublishSources, PublishedSources),
		/** The app's list and the sources' records, whole (the start's bootstrap read lacks two columns). */
		readSources: method(obj({}), StoredSources),
	},
});

/** A publication judged against a `pi.json` generation that is no longer the newest. */
export class PiConfigMoved extends Error {
	constructor() {
		super("pi-roam: pi.json changed while the plugin sources were being published");
		this.name = "PiConfigMoved";
	}
}

/** Serves `PluginStateStore` on `host` (the base's core facet, `pi.server`), fencing publications by `config`. */
export function servePluginStateStore(host: FacetHost<PiRoamPrincipal>, config: Pick<ServerConfig, "current">): void {
	host.serve(PluginStateStore, (_params, self) => {
		const switches = self.table(Switches);
		// The sources' tables belong to this local too: activated with it, so a store has all four.
		const apps = self.table(AppSources);
		const records = self.table(SourceRecords);
		const revisions = self.table(SourceRevisions);
		/** The highest revision of the sources' records in `tx` (0 with none): one row per source, read whole. */
		const highestRevision = async (tx: Tx): Promise<number> => {
			let highest = 0;
			for await (const { revision } of tx.rows(records, query(SourceRecords))) highest = Math.max(highest, revision);
			return highest;
		};
		return {
			readSources: async (_args, ctx) => {
				// One row per source: the owner's list (plugins.md §7, a small table read whole).
				const app: AppSource[] = [];
				for await (const row of apps.rows(query(AppSources), ctx)) app.push(row);
				const stored: SourceRecord[] = [];
				for await (const row of records.rows(query(SourceRecords), ctx)) stored.push(row);
				return { app, records: stored };
			},
			publishSources: (publication, ctx) =>
				self.tx(async (tx) => {
					const { generation } = publication;
					if (generation !== undefined) {
						tx.check(() => {
							if (!config.current(PiConfigFile.name, generation)) throw new PiConfigMoved();
						});
					}
					// The last revision given; a store from before the counter starts above every record it holds, read
					// before anything of this publication is deleted, and kept with its first write, a removal's too.
					const kept = await tx.get(revisions, { at: LAST });
					let last = kept?.last ?? (await highestRevision(tx));
					for (const source of publication.appRemoved) tx.delete(apps, { source });
					for (const row of publication.app) tx.put(apps, row);
					for (const source of publication.recordsRemoved) tx.delete(records, { source });
					const committed: SourceRecord[] = [];
					for (const row of publication.records) {
						last += 1;
						const record = { ...row, revision: last };
						tx.put(records, record);
						committed.push(record);
					}
					if (kept?.last !== last) tx.put(revisions, { at: LAST, last });
					return { records: committed };
				}, ctx),
			switch: ({ switches: rows }, ctx) =>
				self.tx(async (tx) => {
					const switchedAt = epochNow();
					for (const { plugin, on } of rows) tx.put(switches, { plugin, on, switchedAt });
					return null;
				}, ctx),
		};
	});
}

/** What the start reads: the app's switches, and the sources' bootstrap columns. */
export type SelectionStoreRead = {
	readonly switches: ReadonlyMap<PluginName, boolean>;
	readonly sources: readonly AppSourceBootstrap[];
	readonly records: readonly SourceRecordBootstrap[];
};

/**
 * The stored switches and sources of the closed server store `storeFile`, read below Chord on purpose (the file's
 * head). For each table its record in Chord's catalog must be a version of the code's history with that version's
 * fingerprint, else the start fails naming it (`checkRecorded`); `migrating` is read too, as the bootstrap columns are
 * the same at every version. A missing file or table is empty on its own. Each cell is a trust boundary: one that
 * isn't what its table stores fails the start naming the table.
 */
export function readSelectionStore(storeFile: string): SelectionStoreRead {
	if (!existsSync(storeFile)) return { switches: new Map(), sources: [], records: [] };
	const database = new DatabaseSync(storeFile, { readOnly: true });
	try {
		return {
			switches: new Map(
				rowsOf(database, Switches, ["plugin", "on"]).map((row) => {
					const { plugin, on } = switchOf(row);
					return [plugin, on] as const;
				}),
			),
			sources: rowsOf(database, AppSources, APP_SOURCE_COLUMNS).map(appSourceOf),
			records: rowsOf(database, SourceRecords, SOURCE_RECORD_COLUMNS).map(sourceRecordOf),
		};
	} finally {
		database.close();
	}
}

/** A stored row as SQLite answers it: its columns by name. */
type StoredRow = { readonly [column: string]: unknown };

/** A bad cell or catalog record: fails the start, naming the table. */
class StoredTableError extends Error {
	constructor(table: string, why: string) {
		super(`pi-roam: the server store's table ${table}: ${why}`);
	}
}

/** The SQL name Chord gives a local's table: `<local>:<table>`. */
function sqlNameOf(table: TableDefinition): string {
	return `${PluginStateStore.name}:${table.name}`;
}

/**
 * `table`'s rows (only `columns`), after its catalog record is checked; none when the store has no such table. Chord's
 * catalog table `chord_tables` (the one Chord name written here) keeps each table's record as JSON by its SQL name.
 */
function rowsOf(database: DatabaseSync, table: TableDefinition, columns: readonly string[]): StoredRow[] {
	const name = sqlNameOf(table);
	const catalog = database.prepare("SELECT definition FROM chord_tables WHERE name = ?").get(name);
	if (catalog === undefined) return [];
	checkRecorded(table, recordOf(name, catalog.definition));
	const list = columns.map((column) => `"${column}"`).join(", ");
	return database.prepare(`SELECT ${list} FROM "${name}"`).all();
}

/** What the catalog's record of a table says, of what this reader checks. */
type RecordedTable = { readonly version: number; readonly state: "ready" | "migrating"; readonly fingerprint: string };

/**
 * The catalog's record of a table (a trust boundary: a file read back): its version, state and fingerprint; its other
 * fields are Chord's.
 */
function recordOf(table: string, definition: unknown): RecordedTable {
	const record = typeof definition === "string" ? (JSON.parse(definition) as Partial<Record<string, unknown>>) : {};
	const { version, state, fingerprint } = record;
	if (
		!Number.isSafeInteger(version) ||
		(state !== "ready" && state !== "migrating") ||
		typeof fingerprint !== "string"
	) {
		throw new StoredTableError(table, "its record in Chord's catalog is unreadable");
	}
	return { version: version as number, state, fingerprint };
}

/**
 * Throws unless `recorded` is a version of `definition`'s history with that version's fingerprint: the refusals of
 * Chord's own plan at activation (`planTable`), kept as a copy because Chord doesn't export it; a test pins the copy to
 * it. A version recorded `migrating` with a data step to resume is read: its bootstrap columns are the same.
 */
export function checkRecorded(definition: TableDefinition, recorded: RecordedTable): void {
	const what = sqlNameOf(definition);
	if (recorded.version > definition.version) {
		throw new StoredTableError(
			what,
			`the store has version ${recorded.version}, newer than the code's ${definition.version}`,
		);
	}
	const at = historyOf(definition).find((each) => each.version === recorded.version);
	if (at === undefined)
		throw new StoredTableError(what, `the store has version ${recorded.version}, unknown to this Pi`);
	if (at.fingerprint !== recorded.fingerprint) {
		throw new StoredTableError(what, `version ${recorded.version} is recorded with another definition`);
	}
	if (recorded.state === "migrating" && at.evolution?.migration.step === undefined) {
		throw new StoredTableError(
			what,
			`version ${recorded.version} is recorded migrating, but has no data step to resume`,
		);
	}
}

/** The versions of `definition`'s history, its base first. */
function historyOf(definition: TableDefinition): TableDefinition[] {
	const versions: TableDefinition[] = [];
	for (let at: TableDefinition | undefined = definition; at !== undefined; at = at.evolution?.previous) {
		versions.unshift(at);
	}
	return versions;
}

/** A switch's row: its plugin a plugin name, `on` stored as 0 or 1. */
function switchOf(row: StoredRow): PluginOnOff {
	const { plugin, on } = row;
	const problem = typeof plugin === "string" ? pluginNameProblem(plugin) : "not text";
	if (problem !== undefined) throw new StoredTableError(sqlNameOf(Switches), `a plugin name: ${problem}`);
	if (on !== 0 && on !== 1) throw new StoredTableError(sqlNameOf(Switches), `${plugin}'s on is not 0 or 1`);
	// Checked above: a plugin name.
	return { plugin: plugin as PluginName, on: on === 1 };
}

/** The columns read of `sources`: all but `addedAt`. */
const APP_SOURCE_COLUMNS = Object.keys(AppSources.schemas).filter((column) => column !== "addedAt");

/** The columns read of `source-records`: all but `publishedAt` and `boundary`. */
const SOURCE_RECORD_COLUMNS = Object.keys(SourceRecords.schemas).filter(
	(column) => column !== "publishedAt" && column !== "boundary",
);

/** An artifact's kind as stored. */
const ArtifactKind = oneOf("npm", "git", "dir");

/** A git artifact's ref kind as stored. */
const RefKind = oneOf("branch", "tag", "head", "commit");

/** What an app source's bootstrap columns hold: the artifact's kind and ref kind from their sets. */
const APP_SOURCE_ROW = obj({
	source: PluginSourceKey,
	request: str(),
	artifactKind: ArtifactKind,
	npmName: opt(str()),
	version: opt(str()),
	url: opt(str()),
	refKind: opt(RefKind),
	refName: opt(str()),
	commit: opt(str()),
	path: opt(str()),
});

/** An app source's row, its cells checked and its approved artifact rebuilt and checked. */
function appSourceOf(row: StoredRow): AppSourceBootstrap {
	const source: AppSourceBootstrap = checkedRow(sqlNameOf(AppSources), APP_SOURCE_ROW, row);
	checkArtifact(sqlNameOf(AppSources), source.source, {
		kind: source.artifactKind,
		npmName: source.npmName,
		version: source.version,
		url: source.url,
		refKind: source.refKind,
		refName: source.refName,
		commit: source.commit,
		path: source.path,
	});
	return source;
}

/** What a source record's bootstrap columns hold: the layer, kinds, ref kinds and pending state from their sets. */
const SOURCE_RECORD_ROW = obj({
	source: PluginSourceKey,
	layer: oneOf("admin", "file", "app"),
	request: str(),
	revision: int(),
	runningRequest: opt(str()),
	runningKind: opt(ArtifactKind),
	runningNpmName: opt(str()),
	runningVersion: opt(str()),
	runningUrl: opt(str()),
	runningRefKind: opt(RefKind),
	runningRefName: opt(str()),
	runningCommit: opt(str()),
	runningPath: opt(str()),
	copy: opt(str()),
	targetKind: opt(ArtifactKind),
	targetNpmName: opt(str()),
	targetVersion: opt(str()),
	targetUrl: opt(str()),
	targetRefKind: opt(RefKind),
	targetRefName: opt(str()),
	targetCommit: opt(str()),
	targetPath: opt(str()),
	targetCopy: opt(str()),
	pending: oneOf("none", "install", "remove"),
	pendingWhy: opt(str()),
	failedRequest: opt(str()),
	failedWhy: opt(str()),
});

/** A source's record, its cells checked and its running and target artifacts, where set, rebuilt and checked. */
function sourceRecordOf(row: StoredRow): SourceRecordBootstrap {
	const table = sqlNameOf(SourceRecords);
	const record: SourceRecordBootstrap = checkedRow(table, SOURCE_RECORD_ROW, row);
	if (record.runningKind !== undefined) {
		checkArtifact(table, record.source, {
			kind: record.runningKind,
			npmName: record.runningNpmName,
			version: record.runningVersion,
			url: record.runningUrl,
			refKind: record.runningRefKind,
			refName: record.runningRefName,
			commit: record.runningCommit,
			path: record.runningPath,
		});
	}
	if (record.targetKind !== undefined) {
		checkArtifact(table, record.source, {
			kind: record.targetKind,
			npmName: record.targetNpmName,
			version: record.targetVersion,
			url: record.targetUrl,
			refKind: record.targetRefKind,
			refName: record.targetRefName,
			commit: record.targetCommit,
			path: record.targetPath,
		});
	}
	return record;
}

/** `row` with its SQL `NULL`s as absent fields, checked against `schema`. */
function checkedRow<S extends Schema>(table: string, schema: S, row: StoredRow): Static<S> {
	const value = Object.fromEntries(Object.entries(row).filter(([, cell]) => cell !== null));
	const problem = checkValue(schema, value);
	if (problem !== undefined) throw new StoredTableError(table, `a row: ${problem}`);
	// Checked above against `schema`.
	return value as Static<S>;
}

/** One artifact's columns, as a table stores them. */
type ArtifactColumns = {
	readonly kind: string;
	readonly npmName: string | undefined;
	readonly version: string | undefined;
	readonly url: string | undefined;
	readonly refKind: string | undefined;
	readonly refName: string | undefined;
	readonly commit: string | undefined;
	readonly path: string | undefined;
};

/** Throws unless `columns` rebuild into an `Artifact`: each kind's columns present. */
function checkArtifact(table: string, source: string, columns: ArtifactColumns): void {
	const ref =
		columns.refKind === "branch" || columns.refKind === "tag"
			? { kind: columns.refKind, name: columns.refName }
			: { kind: columns.refKind };
	const artifact =
		columns.kind === "npm"
			? { kind: "npm", name: columns.npmName, version: columns.version }
			: columns.kind === "git"
				? { kind: "git", url: columns.url, ref, commit: columns.commit }
				: { kind: "dir", path: columns.path };
	const problem = checkValue(Artifact, artifact);
	if (problem !== undefined) throw new StoredTableError(table, `${source}'s artifact: ${problem}`);
}
