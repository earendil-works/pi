// One Chord store converted from the pre-reset build's records to the reset build's (ERNDL-1192), in SQL on a closed
// copy, in one transaction: first everything it records is judged against the pre-reset manifest (a record the
// converter doesn't know, or one behind its build, is a refusal and nothing is written), then the data steps the
// reset build no longer runs, the values in an older shape brought to the newest pre-reset one (`legacy.ts`), and every
// record of a reset definition renumbered to the reset manifest's (version 1, its fingerprint), renamed or dropped as
// `reset-rules.ts` says. Pi Roam's leftovers (a `pi.*` table or document no pre-reset code declares) are dropped;
// another plugin's records, and Durable's and Chord's own, are left as they are. The outbox is emptied: its writes
// name pre-reset versions. The store schema's marker (Chord's entry 4) is the caller's, after the commit.

import type { DatabaseSync, SQLInputValue } from "node:sqlite";
import { apply, type Op } from "@earendil-works/chord/delta";
import type { JsonValue } from "@earendil-works/chord/json";
import {
	LEGACY_CELLS,
	LEGACY_DOCUMENTS,
	LEGACY_DURABLE_DOCUMENTS,
	LEGACY_PREFERENCES,
	LEGACY_SUMMARIES,
	type Migrate,
} from "./legacy.ts";
import type { ColumnRecord, Manifest, SummaryForm, TableEntry } from "./manifest.ts";
import {
	DATA_STEPS,
	DROPPED_TABLES,
	pluginSourceOf,
	RENAMED_TABLES,
	RESHAPED_JOBS,
	RESHAPED_JSON,
	SAME_SHAPE_REQUESTS,
	SOURCE_COLUMNS,
	THINGS,
} from "./reset-rules.ts";

/** The two manifests a conversion reads: what a store must record, and what it records once converted. */
export type Manifests = { readonly pre: Manifest; readonly target: Manifest };

/** What a store's conversion did, line by line, for the report. */
export type StoreReport = { readonly lines: readonly string[] };

/** A store the converter won't convert: every reason it found, nothing written. */
export class Refusal extends Error {
	readonly reasons: readonly string[];

	constructor(reasons: readonly string[]) {
		super(reasons.join("\n"));
		this.reasons = reasons;
	}
}

/** The Chord store schema version of the pre-reset build: the only one a store to convert may be at. */
export const PRERESET_STORE_SCHEMA = 3;

/** A table as `chord_tables` records it. */
type Recorded = {
	readonly table: string;
	readonly version: number;
	readonly state: string;
	readonly columns: { readonly [name: string]: ColumnRecord };
	readonly key: readonly string[];
	readonly fingerprint: string;
	readonly indexes: { readonly [name: string]: readonly string[] };
};

/** What the conversion does with one recorded table. */
type TablePlan =
	| { readonly kind: "keep" }
	| { readonly kind: "drop"; readonly sql: string; readonly why: string }
	| {
			readonly kind: "reset";
			readonly sql: string;
			readonly to: string;
			readonly pre: TableEntry;
			readonly target: TableEntry;
	  };

/** A document record as the conversion reads it. */
type DocumentRow = {
	readonly id: number;
	readonly owner: string;
	readonly namespace: string;
	readonly kind: string;
	readonly history: string;
	readonly version: number;
	readonly fingerprint: string;
};

/** Converts the store `db` (a closed copy, opened by the caller) in one transaction; throws `Refusal` unchanged. */
export function convertStore(db: DatabaseSync, manifests: Manifests): StoreReport {
	const schema = db.prepare("SELECT version FROM chord_store_schema WHERE singleton = 1").get()?.version;
	if (schema !== PRERESET_STORE_SCHEMA) {
		throw new Refusal([
			`the store is at Chord store schema ${String(schema)}, not the pre-reset build's ${PRERESET_STORE_SCHEMA}`,
		]);
	}
	const reasons: string[] = [];
	const tables = planTables(db, manifests, reasons);
	const documents = readDocuments(db);
	judgeDocuments(documents, manifests, reasons);
	judgeTasks(db, manifests, reasons);
	if (reasons.length > 0) throw new Refusal(reasons);
	const lines: string[] = [];
	db.exec("BEGIN IMMEDIATE");
	try {
		const has = (sql: string) => sqlTables(db).has(sql);
		for (const step of DATA_STEPS) {
			const line = step(db, has);
			if (line !== undefined) lines.push(line);
		}
		lines.push(...rewriteProviderSources(db, has));
		lines.push(...clearBackupState(db, has));
		for (const plan of tables) lines.push(...convertTable(db, plan, manifests));
		lines.push(...convertDocuments(db, readDocuments(db), manifests));
		lines.push(...convertTasks(db, manifests));
		lines.push(...convertThingsStamps(db, manifests, has));
		const { changes } = db.prepare("DELETE FROM chord_outbox").run();
		db.prepare("UPDATE chord_meta SET outbox_floor = last_seq WHERE singleton = 1").run();
		if (changes > 0) lines.push(`emptied the outbox (${changes} commits)`);
		db.exec("COMMIT");
	} catch (error) {
		db.exec("ROLLBACK");
		throw error;
	}
	return { lines };
}

/** Every SQL table of `db` by name. */
function sqlTables(db: DatabaseSync): Set<string> {
	return new Set(
		db
			.prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
			.all()
			.map((row) => row.name as string),
	);
}

/** Judges each recorded table (see the file's head): its plan, or a reason in `reasons`. */
function planTables(db: DatabaseSync, { pre, target }: Manifests, reasons: string[]): TablePlan[] {
	const plans: TablePlan[] = [];
	for (const row of db.prepare("SELECT name, definition FROM chord_tables ORDER BY name").all()) {
		const sql = row.name as string;
		const recorded = JSON.parse(row.definition as string) as Recorded;
		const name = tableOf(sql);
		const entry = pre.tables[name];
		if (entry === undefined) {
			plans.push(
				name.startsWith("pi.")
					? { kind: "drop", sql, why: "a leftover no pre-reset code declares" }
					: { kind: "keep" },
			);
			continue;
		}
		if (entry.origin !== "pi-roam") {
			plans.push({ kind: "keep" });
			continue;
		}
		if (
			recorded.state !== "ready" ||
			recorded.version !== entry.version ||
			recorded.fingerprint !== entry.fingerprint
		) {
			const older = entry.older[String(recorded.version)] === recorded.fingerprint;
			reasons.push(
				older && recorded.state === "ready"
					? `table ${sql} is at version ${recorded.version}, behind the pre-reset build's ${entry.version}: start this Pi once with the pre-reset build (main at 4b44326bab, the last before the reset), then run the migration again`
					: `table ${sql} is recorded at version ${recorded.version} (${recorded.state}, ${recorded.fingerprint}), which the pre-reset build does not have`,
			);
			continue;
		}
		const dropped = DROPPED_TABLES[name];
		if (dropped !== undefined) {
			plans.push({
				kind: "drop",
				sql,
				why: dropped === "drop" ? "dropped by the reset" : "moved into the records table",
			});
			continue;
		}
		const to = RENAMED_TABLES[name] ?? name;
		const reset = target.tables[to];
		if (reset === undefined) {
			reasons.push(
				`table ${sql}: the reset build no longer declares ${to}, and no step says what becomes of its rows`,
			);
			continue;
		}
		const shape = shapeChange(entry, reset);
		if (shape !== undefined) {
			reasons.push(`table ${sql}: the reset changed ${shape}, which no step converts`);
			continue;
		}
		plans.push({ kind: "reset", sql, to: `${ownerOf(sql)}:${to}`, pre: entry, target: reset });
	}
	return plans;
}

/** The table name of SQL table `sql` (`<owner>:<table>`). */
function tableOf(sql: string): string {
	return sql.slice(sql.indexOf(":") + 1);
}

/** The owner object of SQL table `sql`. */
function ownerOf(sql: string): string {
	return sql.slice(0, sql.indexOf(":"));
}

/**
 * What the reset changed of table `pre` besides what the converter writes (versions, a column's default, indexes):
 * a column added, gone, of another type or nullability, a json column's schema, the key; `undefined` for none.
 */
function shapeChange(pre: TableEntry, target: TableEntry): string | undefined {
	const names = Object.keys(pre.columns);
	const added = Object.keys(target.columns).filter((name) => pre.columns[name] === undefined);
	if (added.length > 0) return `its columns (added ${added.join(", ")})`;
	for (const name of names) {
		const a = pre.columns[name]!;
		const b = target.columns[name];
		if (b === undefined) return `its columns (dropped ${name})`;
		if (a.type !== b.type || a.optional !== b.optional || a.host !== b.host) return `column ${name}'s type`;
		if (a.type === "json" && a.fingerprint !== b.fingerprint && RESHAPED_JSON[a.fingerprint!] !== b.fingerprint) {
			return `json column ${name}'s schema`;
		}
	}
	if (pre.key.length !== target.key.length || pre.key.some((column, i) => column !== target.key[i])) return "its key";
	return undefined;
}

/** Converts one table by its plan: dropped, or renumbered (renamed, its cells current, its indexes the reset's). */
function convertTable(db: DatabaseSync, plan: TablePlan, { target }: Manifests): string[] {
	if (plan.kind === "keep") return [];
	if (plan.kind === "drop") {
		const lines: string[] = [];
		if (plan.why === "moved into the records table") lines.push(...movePendingSecrets(db, plan.sql, target));
		const rows = sqlTables(db).has(plan.sql)
			? (db.prepare(`SELECT count(*) n FROM ${q(plan.sql)}`).get()!.n as number)
			: 0;
		dropTable(db, plan.sql);
		return [...lines, `dropped table ${plan.sql} (${plan.why}; ${rows} rows)`];
	}
	const { sql, to, pre, target: reset } = plan;
	const lines: string[] = [];
	const key = pre.key;
	for (const [column, record] of Object.entries(pre.columns)) {
		if (record.type !== "json" || record.version === undefined) continue;
		const migrated = migrateCells(db, sql, key, column, record.version, LEGACY_CELLS[`${tableOf(sql)}.${column}`]);
		if (migrated > 0)
			lines.push(`${sql}.${column}: ${migrated} cells from older versions brought to version ${record.version}`);
	}
	const sets = [`${q("$v")} = ${reset.version}`];
	for (const [column, record] of Object.entries(reset.columns)) {
		if (record.type === "json")
			sets.push(`${q(`${column}$v`)} = CASE WHEN ${q(`${column}$v`)} IS NULL THEN NULL ELSE ${record.version} END`);
	}
	db.prepare(`UPDATE ${q(sql)} SET ${sets.join(", ")}`).run();
	for (const index of existingIndexes(db, sql)) db.exec(`DROP INDEX ${q(index)}`);
	if (to !== sql) {
		db.exec(`ALTER TABLE ${q(sql)} RENAME TO ${q(to)}`);
		lines.push(`renamed table ${sql} to ${to}`);
	}
	for (const [index, columns] of Object.entries(reset.indexes)) {
		const all = [...columns, ...reset.key.filter((column) => !columns.includes(column))];
		db.exec(`CREATE INDEX ${q(`${to}:${index}`)} ON ${q(to)} (${all.map(q).join(", ")})`);
	}
	const gone = Object.keys(pre.indexes).filter((index) => reset.indexes[index] === undefined);
	if (gone.length > 0) lines.push(`${to}: dropped index ${gone.join(", ")}`);
	const added = Object.keys(reset.indexes).filter((index) => pre.indexes[index] === undefined);
	if (added.length > 0) lines.push(`${to}: added index ${added.join(", ")}`);
	db.prepare("DELETE FROM chord_tables WHERE name = ?").run(sql);
	const record: Recorded = {
		table: to,
		version: reset.version,
		state: "ready",
		columns: reset.columns,
		key: reset.key,
		fingerprint: reset.fingerprint,
		indexes: reset.indexes,
	};
	db.prepare("INSERT INTO chord_tables (name, definition) VALUES (?, ?)").run(to, JSON.stringify(record));
	if (pre.version !== reset.version || pre.fingerprint !== reset.fingerprint) {
		lines.push(`${to}: version ${pre.version} (${pre.fingerprint}) to ${reset.version} (${reset.fingerprint})`);
	}
	return lines;
}

/** Every index Chord made for SQL table `sql` (named `<sql>:<index>`). */
function existingIndexes(db: DatabaseSync, sql: string): string[] {
	return db
		.prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = ? AND name LIKE ? ESCAPE '\\'")
		.all(sql, `${sql.replaceAll("\\", "\\\\").replaceAll("%", "\\%").replaceAll("_", "\\_")}:%`)
		.map((row) => row.name as string);
}

/** Drops SQL table `sql` and its catalog record. */
function dropTable(db: DatabaseSync, sql: string): void {
	db.exec(`DROP TABLE IF EXISTS ${q(sql)}`);
	db.prepare("DELETE FROM chord_tables WHERE name = ?").run(sql);
}

/**
 * Brings the cells of json column `column` of SQL table `sql` stored below `version` to it with `migrate`; answers how
 * many. One below without a `migrate` was refused by the pre-reset build too: it throws (the judgment let it through).
 */
function migrateCells(
	db: DatabaseSync,
	sql: string,
	key: readonly string[],
	column: string,
	version: number,
	migrate: Migrate | undefined,
): number {
	const stamp = q(`${column}$v`);
	const rows = db
		.prepare(`SELECT ${key.map(q).join(", ")}, ${q(column)} cell, ${stamp} v FROM ${q(sql)} WHERE ${stamp} < ?`)
		.all(version);
	if (rows.length === 0) return 0;
	if (migrate === undefined) throw new Error(`${sql}.${column}: cells below version ${version} and no migration`);
	const update = db.prepare(
		`UPDATE ${q(sql)} SET ${q(column)} = ?, ${stamp} = ? WHERE ${key.map((c) => `${q(c)} = ?`).join(" AND ")}`,
	);
	for (const row of rows) {
		const value = migrate(JSON.parse(row.cell as string) as JsonValue, row.v as number);
		update.run(JSON.stringify(value), version, ...key.map((c) => row[c] as SQLInputValue));
	}
	return rows.length;
}

/** Version 1's secret writes not committed yet, moved into the records table as uncommitted, the secrets plugin's. */
function movePendingSecrets(db: DatabaseSync, sql: string, target: Manifest): string[] {
	const records = THINGS("secrets");
	if (!sqlTables(db).has(sql) || !sqlTables(db).has(records)) return [];
	const version = target.tables[RENAMED_TABLES["pi.things.secrets"]!]!.version;
	const { changes } = db
		.prepare(
			`INSERT OR IGNORE INTO ${q(records)} (token, thing, committed, owner, "$v") SELECT token, thing, 0, 'pi.secrets', ? FROM ${q(sql)}`,
		)
		.run(version);
	return changes === 0 ? [] : [`moved ${changes} pending secret writes into the records table`];
}

/** Every document record of the store. */
function readDocuments(db: DatabaseSync): DocumentRow[] {
	return db
		.prepare("SELECT id, owner, namespace, kind, history, version, fingerprint FROM chord_documents ORDER BY id")
		.all() as unknown as DocumentRow[];
}

/** What a document record is, by its namespace: Chord's (a `self.document`), a job's run or state, or Durable's. */
type DocumentClass =
	| { readonly kind: "chord"; readonly name: string }
	| { readonly kind: "job-run"; readonly job: string }
	| { readonly kind: "durable"; readonly name: string };

/** The definition kind of a document record `row`. */
function classOf(row: DocumentRow, pre: Manifest): DocumentClass {
	if (row.namespace === "chord") return { kind: "chord", name: row.kind };
	if (row.namespace === "chord.jobs") return { kind: "job-run", job: row.kind };
	// A job's state document is kept under the job's name, recorded as its state definition.
	if (row.namespace === "chord.job-states") return { kind: "chord", name: pre.jobs[row.kind]?.state ?? row.kind };
	return { kind: "durable", name: row.kind };
}

/** Judges every document record (see the file's head); the reasons go to `reasons`. */
function judgeDocuments(rows: readonly DocumentRow[], { pre, target }: Manifests, reasons: string[]): void {
	for (const row of rows) {
		const of = classOf(row, pre);
		const what = `document ${row.kind} (${row.owner}, ${row.namespace}, id ${row.id})`;
		if (of.kind === "chord") {
			const entry = pre.documents[of.name];
			if (entry === undefined || entry.origin !== "pi-roam") continue;
			if (row.version > entry.version || (row.version === entry.version && row.fingerprint !== entry.fingerprint)) {
				reasons.push(
					`${what} is at version ${row.version} (${row.fingerprint}), which the pre-reset build does not have`,
				);
			} else if (row.version < entry.version && LEGACY_DOCUMENTS[of.name] === undefined) {
				reasons.push(`${what} is at version ${row.version}, below ${entry.version}, and no migration reads it`);
			} else if (target.documents[of.name] === undefined) {
				reasons.push(`${what}: the reset build no longer declares ${of.name}`);
			}
		} else if (of.kind === "durable") {
			const entry = pre.durableDocuments[of.name];
			if (entry === undefined || entry.origin !== "pi-roam") continue;
			if (row.version > entry.version)
				reasons.push(`${what} is at version ${row.version}, above the pre-reset ${entry.version}`);
			else if (
				row.version < entry.version &&
				(LEGACY_DURABLE_DOCUMENTS[of.name] === undefined || row.history === "rewindable")
			) {
				reasons.push(`${what} is at version ${row.version}, below ${entry.version}, and no migration reads it`);
			} else if (target.durableDocuments[of.name] === undefined) {
				reasons.push(`${what}: the reset build no longer declares ${of.name}`);
			}
		}
	}
}

/** Converts every document record: leftovers dropped, older shapes migrated, reset definitions renumbered. */
function convertDocuments(db: DatabaseSync, rows: readonly DocumentRow[], { pre, target }: Manifests): string[] {
	const counts = new Map<string, number>();
	const count = (line: string) => counts.set(line, (counts.get(line) ?? 0) + 1);
	for (const row of rows) {
		const of = classOf(row, pre);
		if (of.kind === "job-run") {
			convertJobRun(db, row, pre, target, count);
			continue;
		}
		if (
			row.namespace === "chord.job-states" &&
			pre.jobs[row.kind] !== undefined &&
			target.jobs[row.kind] === undefined
		) {
			deleteDocument(db, row.id);
			count(`dropped the state of job ${row.kind}, which the reset removed`);
			continue;
		}
		const entry = of.kind === "chord" ? pre.documents[of.name] : pre.durableDocuments[of.name];
		if (entry === undefined) {
			// Durable's records name their documents' ids: a Durable-scoped leftover stays.
			if (of.kind === "chord" && row.kind.startsWith("pi.")) {
				deleteDocument(db, row.id);
				count(`dropped leftover document ${row.kind} (${row.owner})`);
			} else if (row.kind.startsWith("pi.")) count(`kept leftover Durable document ${row.kind}`);
			continue;
		}
		if (entry.origin !== "pi-roam") continue;
		const reset = of.kind === "chord" ? target.documents[of.name]! : target.durableDocuments[of.name]!;
		const fingerprint = "fingerprint" in reset ? reset.fingerprint : "";
		if (row.version < entry.version) {
			const migrate = (of.kind === "chord" ? LEGACY_DOCUMENTS : LEGACY_DURABLE_DOCUMENTS)[of.name]!;
			rebase(db, row, migrate, reset.version, fingerprint);
			count(`${of.name}: documents from older versions brought to ${entry.version}`);
		} else {
			db.prepare("UPDATE chord_documents SET version = ?, fingerprint = ? WHERE id = ?").run(
				reset.version,
				fingerprint,
				row.id,
			);
			db.prepare("UPDATE chord_revisions SET version = ? WHERE document_id = ?").run(reset.version, row.id);
		}
		if (entry.version !== reset.version) count(`${of.name}: documents version ${entry.version} to ${reset.version}`);
	}
	return [...counts].map(([line, n]) => `${line} (${n})`);
}

/**
 * Replaces document `row`'s revisions by one base at its newest revision's seq: its value now (the newest base and the
 * deltas after it) migrated from its version with `migrate`, at `version` and `fingerprint`.
 */
function rebase(db: DatabaseSync, row: DocumentRow, migrate: Migrate, version: number, fingerprint: string): void {
	const revisions = db
		.prepare("SELECT seq, kind, content FROM chord_revisions WHERE document_id = ? ORDER BY seq")
		.all(row.id) as unknown as { readonly seq: number; readonly kind: string; readonly content: string }[];
	const last = revisions.findLastIndex((revision) => revision.kind === "base");
	db.prepare("DELETE FROM chord_revisions WHERE document_id = ?").run(row.id);
	if (last >= 0) {
		let value = JSON.parse(revisions[last]!.content) as JsonValue;
		for (const delta of revisions.slice(last + 1)) value = apply(value, JSON.parse(delta.content) as Op[]);
		db.prepare(
			"INSERT INTO chord_revisions (document_id, seq, kind, version, content) VALUES (?, ?, 'base', ?, ?)",
		).run(row.id, revisions.at(-1)!.seq, version, JSON.stringify(migrate(value, row.version)));
	}
	db.prepare("UPDATE chord_documents SET version = ?, fingerprint = ?, revision = revision + 1 WHERE id = ?").run(
		version,
		fingerprint,
		row.id,
	);
}

/** Deletes document record `id` and its revisions. */
function deleteDocument(db: DatabaseSync, id: number): void {
	db.prepare("DELETE FROM chord_revisions WHERE document_id = ?").run(id);
	db.prepare("DELETE FROM chord_documents WHERE id = ?").run(id);
}

/**
 * A persisted job run's record: its job's version and fingerprint (in its bases' values) renumbered to the reset
 * job's when the job's shape is the same; a run of a job the reset changed, or no longer has, is dropped (its job state
 * too), counted.
 */
function convertJobRun(
	db: DatabaseSync,
	row: DocumentRow,
	pre: Manifest,
	target: Manifest,
	count: (line: string) => void,
): void {
	const before = pre.jobs[row.kind];
	if (before === undefined) return;
	const after = target.jobs[row.kind];
	const reshaped = after !== undefined && after.fingerprint !== before.fingerprint && RESHAPED_JOBS.has(row.kind);
	if (after === undefined || (after.fingerprint !== before.fingerprint && !reshaped)) {
		deleteDocument(db, row.id);
		count(`dropped runs of job ${row.kind}, which the reset ${after === undefined ? "removed" : "changed"}`);
		return;
	}
	if (after.version === before.version && after.fingerprint === before.fingerprint) return;
	const bases = db
		.prepare("SELECT seq, content FROM chord_revisions WHERE document_id = ? AND kind = 'base'")
		.all(row.id);
	for (const base of bases) {
		const run = JSON.parse(base.content as string) as { [field: string]: JsonValue };
		const next = {
			...run,
			version: after.version,
			fingerprint: after.fingerprint,
			args: withPluginSources(run.args!),
		};
		db.prepare("UPDATE chord_revisions SET content = ? WHERE document_id = ? AND seq = ?").run(
			JSON.stringify(next),
			row.id,
			base.seq as number,
		);
	}
	count(`job ${row.kind}: runs version ${before.version} to ${after.version}`);
}

/** `value` with every sign-in provider source in it (`{ kind: "provider", name }`) a plugin's named source. */
function withPluginSources(value: JsonValue): JsonValue {
	if (Array.isArray(value)) return value.map(withPluginSources);
	if (value === null || typeof value !== "object") return value;
	if (value.kind === "provider" && typeof value.name === "string")
		return { kind: "plugin", ...pluginSourceOf(value.name) };
	return Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, withPluginSources(inner)]));
}

/** The worker store's Durable tasks table, if this is one. */
const TASKS = "pi.harness.durable:tasks";

/** Judges Durable task records of Pi Roam's definitions: a live one below its pre-reset version has no code left. */
function judgeTasks(db: DatabaseSync, { pre }: Manifests, reasons: string[]): void {
	if (!sqlTables(db).has(TASKS)) return;
	for (const [kind, entry] of Object.entries(pre.durableTasks)) {
		if (entry.origin !== "pi-roam") continue;
		const rows = db
			.prepare(
				`SELECT id, json_extract(record, '$.version') v, status FROM ${q(TASKS)} WHERE kind = ? AND status != 'terminal'`,
			)
			.all(kind);
		for (const row of rows) {
			if (row.v !== entry.version) {
				reasons.push(
					`task ${kind} ${String(row.id)} is ${String(row.status)} at version ${String(row.v)}: finish it with the pre-reset build first`,
				);
			}
		}
	}
}

/** Renumbers the Durable task records of Pi Roam's reset definitions (terminal ones of older versions too). */
function convertTasks(db: DatabaseSync, { pre, target }: Manifests): string[] {
	if (!sqlTables(db).has(TASKS)) return [];
	const lines: string[] = [];
	for (const [kind, entry] of Object.entries(pre.durableTasks)) {
		const reset = target.durableTasks[kind];
		if (entry.origin !== "pi-roam" || reset === undefined || reset.version === entry.version) continue;
		const { changes } = db
			.prepare(`UPDATE ${q(TASKS)} SET record = json_set(record, '$.version', ?) WHERE kind = ?`)
			.run(reset.version, kind);
		if (changes > 0) lines.push(`task ${kind}: ${changes} records to version ${reset.version}`);
	}
	return lines;
}

/** The backup plugin's sync state: its rows of uploads and catch-ups and its counts go (the next upload is whole). */
function clearBackupState(db: DatabaseSync, has: (table: string) => boolean): string[] {
	let rows = 0;
	for (const sql of ["pi.backup.store:pi.backup.sessions", "pi.backup.catch-up:pi.backup.caught-up"]) {
		if (has(sql)) rows += db.prepare(`DELETE FROM ${q(sql)}`).run().changes as number;
	}
	for (const row of db.prepare("SELECT id FROM chord_documents WHERE kind = 'pi.backup.counts'").all()) {
		deleteDocument(db, row.id as number);
		rows += 1;
	}
	return rows === 0 ? [] : [`cleared the backup's sync state (${rows} rows)`];
}

/**
 * Rewrites the sign-in providers' sources (`provider/<name>` keys, `{ kind: "provider", name }` cells) in the things
 * layer's source columns to plugins' named sources (`plugin/<plugin>/<name>`, `{ kind: "plugin", plugin, name }`).
 */
function rewriteProviderSources(db: DatabaseSync, has: (table: string) => boolean): string[] {
	let cells = 0;
	for (const [table, { cells: cellColumns, keys }] of Object.entries(SOURCE_COLUMNS)) {
		const sql = THINGS(table);
		if (!has(sql)) continue;
		for (const column of keys) {
			for (const row of db
				.prepare(`SELECT DISTINCT ${q(column)} k FROM ${q(sql)} WHERE ${q(column)} LIKE 'provider/%'`)
				.all()) {
				const key = row.k as string;
				const { plugin, name } = pluginSourceOf(key.slice("provider/".length));
				cells += db
					.prepare(`UPDATE ${q(sql)} SET ${q(column)} = ? WHERE ${q(column)} = ?`)
					.run(`plugin/${plugin}/${name}`, key).changes as number;
			}
		}
		for (const column of cellColumns) {
			for (const row of db
				.prepare(
					`SELECT DISTINCT ${q(column)} c FROM ${q(sql)} WHERE json_extract(${q(column)}, '$.kind') = 'provider'`,
				)
				.all()) {
				const cell = row.c as string;
				const { name } = JSON.parse(cell) as { readonly name: string };
				const source = { kind: "plugin", ...pluginSourceOf(name) };
				cells += db
					.prepare(`UPDATE ${q(sql)} SET ${q(column)} = ? WHERE ${q(column)} = ?`)
					.run(JSON.stringify(source), cell).changes as number;
			}
		}
	}
	return cells === 0 ? [] : [`rewrote ${cells} sign-in provider sources to plugins' named sources`];
}

/**
 * The things layer's own version stamps of reset definitions: kinds' recorded summary forms and contract versions,
 * rows' summaries, request forms and requests, preferences. Each stamp at its definition's newest pre-reset version
 * becomes the reset's; one below is migrated first (`legacy.ts`), or left where its reader skips it.
 */
function convertThingsStamps(db: DatabaseSync, { pre, target }: Manifests, has: (table: string) => boolean): string[] {
	const lines: string[] = [];
	const summaryOf = (m: Manifest, kind: string): SummaryForm | undefined =>
		m.kinds[kind]?.summary ?? m.workspaceKinds[kind]?.summary;
	const forms = THINGS("kind-forms");
	if (has(forms)) {
		let changed = 0;
		for (const row of db
			.prepare(`SELECT kind, version, fingerprint, json_extract(ticks, '$.version') contract FROM ${q(forms)}`)
			.all()) {
			const kind = row.kind as string;
			const before = summaryOf(pre, kind);
			const after = summaryOf(target, kind);
			if (before !== undefined && after !== undefined && row.version !== 0) {
				changed += db
					.prepare(`UPDATE ${q(forms)} SET version = ?, fingerprint = ? WHERE kind = ?`)
					.run(after.version, after.fingerprint, kind).changes as number;
			}
			const contract = target.kinds[kind]?.version;
			if (contract !== undefined && pre.kinds[kind]?.version === row.contract && contract !== row.contract) {
				db.prepare(`UPDATE ${q(forms)} SET ticks = json_set(ticks, '$.version', ?) WHERE kind = ?`).run(
					contract,
					kind,
				);
				changed += 1;
			}
		}
		if (changed > 0) lines.push(`kind-forms: ${changed} recorded forms renumbered`);
	}
	for (const table of ["things", "workspaces"]) {
		const sql = THINGS(table);
		if (!has(sql)) continue;
		for (const row of db.prepare(`SELECT DISTINCT kind FROM ${q(sql)} WHERE summaryVersion > 0`).all()) {
			const kind = row.kind as string;
			const before = summaryOf(pre, kind);
			const after = summaryOf(target, kind);
			if (before === undefined || after === undefined) continue;
			const migrate = LEGACY_SUMMARIES[kind];
			const older = db
				.prepare(
					`SELECT ${table === "things" ? "thing" : "workspace"} id, summary, summaryVersion v FROM ${q(sql)} WHERE kind = ? AND summaryVersion < ? AND summaryVersion > 0`,
				)
				.all(kind, before.version);
			const keyColumn = table === "things" ? "thing" : "workspace";
			for (const old of older) {
				// No migration: the row shows no summary until its kind writes one, as the pre-reset reader showed none.
				const value =
					migrate === undefined
						? null
						: JSON.stringify(migrate(JSON.parse(old.summary as string) as JsonValue, old.v as number));
				db.prepare(`UPDATE ${q(sql)} SET summary = ?, summaryVersion = ? WHERE ${keyColumn} = ?`).run(
					value ?? "null",
					value === null ? 0 : after.version,
					old.id as string,
				);
			}
			const { changes } = db
				.prepare(`UPDATE ${q(sql)} SET summaryVersion = ? WHERE kind = ? AND summaryVersion = ?`)
				.run(after.version, kind, before.version);
			if (older.length + Number(changes) > 0)
				lines.push(
					`${table}: ${kind} summaries to version ${after.version} (${older.length} migrated, ${changes} renumbered)`,
				);
		}
	}
	const requestForms = THINGS("request-forms");
	const requests = THINGS("requests");
	for (const [type, before] of Object.entries(pre.requests)) {
		const after = target.requests[type];
		if (after === undefined || after.version === before.version) continue;
		if (has(requestForms)) {
			db.prepare(`UPDATE ${q(requestForms)} SET version = ?, fingerprint = ? WHERE type = ? AND version = ?`).run(
				after.version,
				after.fingerprint,
				type,
				before.version,
			);
		}
		if (has(requests)) {
			const below = SAME_SHAPE_REQUESTS.has(type) ? "version <= ?" : "version = ?";
			const { changes } = db
				.prepare(`UPDATE ${q(requests)} SET version = ? WHERE type = ? AND ${below}`)
				.run(after.version, type, before.version);
			if (changes > 0) lines.push(`requests: ${changes} of type ${type} to version ${after.version}`);
		}
	}
	const preferences = "pi.preferences.store:pi.preferences.values";
	if (has(preferences)) {
		for (const [name, before] of Object.entries(pre.preferences)) {
			const after = target.preferences[name];
			if (after === undefined || after.version === before.version) continue;
			const migrate = LEGACY_PREFERENCES[name];
			for (const old of db
				.prepare(`SELECT person, value, version FROM ${q(preferences)} WHERE key = ? AND version < ?`)
				.all(name, before.version)) {
				// No migration: the row is left below the version, and the reader shows the default, as it did.
				if (migrate === undefined) continue;
				const value = migrate(JSON.parse(old.value as string) as JsonValue, old.version as number);
				db.prepare(`UPDATE ${q(preferences)} SET value = ?, version = ? WHERE person = ? AND key = ?`).run(
					JSON.stringify(value),
					before.version,
					old.person as string,
					name,
				);
			}
			const { changes } = db
				.prepare(`UPDATE ${q(preferences)} SET version = ? WHERE key = ? AND version = ?`)
				.run(after.version, name, before.version);
			if (changes > 0) lines.push(`preferences: ${changes} of ${name} to version ${after.version}`);
		}
	}
	return lines;
}

/** `name` quoted as an SQL identifier. */
function q(name: string): string {
	return `"${name.replaceAll('"', '""')}"`;
}
