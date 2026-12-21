// Pre-reset stores for `pi-roam migrate`'s tests (ERNDL-1192): a Chord store file made by Chord itself and marked
// with the pre-reset store schema (entries 1 to 3 made the same tables entry 4 keeps), then given tables, rows and
// documents in SQL exactly as the pre-reset build recorded them: each table at its pre-reset manifest entry (or one a
// case gives), its rows with their `$v` and json cells' versions.

import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/chord/context";
import { openPrivateStore } from "../../src/files.ts";
import type { TableEntry } from "../../src/migrate/manifest.ts";
import { PRERESET } from "../../src/migrate/prereset.ts";

/**
 * A row as the fixture writes it: its columns' values (a column left out: its default, or `null` where optional), json
 * cells as values (stored as JSON) with their `<column>$v`, and `$v`, by default 1.
 */
export type FixtureRow = { readonly [column: string]: unknown };

/** A new temporary folder for one case. */
export function caseFolder(): Promise<string> {
	return mkdtemp(join(tmpdir(), "migrate-"));
}

/** A new pre-reset store file at `path`: Chord's tables at store schema 3, nothing recorded. */
export async function preResetStore(path: string): Promise<DatabaseSync> {
	await (await openPrivateStore(path, context)).close(context);
	const db = new DatabaseSync(path);
	db.prepare("UPDATE chord_store_schema SET version = 3 WHERE singleton = 1").run();
	return db;
}

/**
 * Records table `name` of owner `owner` in `db` as the pre-reset build did (its catalog row, its SQL table and
 * indexes at `entry`, the pre-reset manifest's by default) and writes `rows`: a json column's cell at `<column>$v`
 * when the row gives one, else the entry's column version.
 */
export function recordTable(
	db: DatabaseSync,
	owner: string,
	name: string,
	rows: readonly FixtureRow[] = [],
	entry: TableEntry = PRERESET.tables[name]!,
	recordedVersion: number = entry.version,
): string {
	const sql = `${owner}:${name}`;
	const columns = Object.entries(entry.columns);
	const definitions = columns.flatMap(([column, record]) => {
		const nullable = record.optional ? "" : " NOT NULL";
		if (record.type === "json") return [`"${column}" TEXT${nullable}`, `"${column}$v" INTEGER${nullable}`];
		const type = record.type === "str" ? "TEXT" : record.type === "num" ? "REAL" : "INTEGER";
		return [`"${column}" ${type}${nullable}`];
	});
	db.exec(
		`CREATE TABLE "${sql}" (${[...definitions, `"$v" INTEGER NOT NULL`, `PRIMARY KEY (${entry.key.map((k) => `"${k}"`).join(", ")})`].join(", ")}) STRICT, WITHOUT ROWID`,
	);
	for (const [index, indexColumns] of Object.entries(entry.indexes)) {
		const all = [...indexColumns, ...entry.key.filter((k) => !indexColumns.includes(k))];
		db.exec(`CREATE INDEX "${sql}:${index}" ON "${sql}" (${all.map((c) => `"${c}"`).join(", ")})`);
	}
	const record = {
		table: sql,
		version: recordedVersion,
		state: "ready",
		columns: entry.columns,
		key: entry.key,
		fingerprint: entry.fingerprint,
		indexes: entry.indexes,
	};
	db.prepare("INSERT INTO chord_tables (name, definition) VALUES (?, ?)").run(sql, JSON.stringify(record));
	for (const row of rows) putRow(db, sql, entry, row);
	return sql;
}

/** Writes `row` into SQL table `sql` of `entry`'s columns (see `recordTable`). */
export function putRow(db: DatabaseSync, sql: string, entry: TableEntry, row: FixtureRow): void {
	const names: string[] = [];
	const values: SQLInputValue[] = [];
	for (const [column, record] of Object.entries(entry.columns)) {
		const value = column in row ? row[column] : (record.default ?? (record.optional ? null : undefined));
		if (value === undefined) throw new Error(`fixture: ${sql}: no value for ${column}`);
		names.push(column);
		if (record.type === "json") {
			// An `opt(json(...))` column's `null` is no cell; any other json column's is the JSON value `null`.
			const cell = record.optional && value === null ? null : JSON.stringify(value);
			values.push(cell);
			names.push(`${column}$v`);
			values.push(cell === null ? null : ((row[`${column}$v`] as number | undefined) ?? record.version!));
		} else values.push(typeof value === "boolean" ? Number(value) : (value as SQLInputValue));
	}
	names.push("$v");
	values.push((row.$v as number | undefined) ?? 1);
	db.prepare(
		`INSERT INTO "${sql}" (${names.map((n) => `"${n}"`).join(", ")}) VALUES (${names.map(() => "?").join(", ")})`,
	).run(...values);
}

/** Records a document of `kind` in namespace `namespace` with one base at `version`, `fingerprint`; its id. */
export function recordDocument(
	db: DatabaseSync,
	document: {
		owner: string;
		namespace?: string;
		kind: string;
		key?: string;
		version: number;
		fingerprint: string;
		value: unknown;
		history?: string;
	},
): number {
	const { owner, namespace = "chord", kind, key = "", version, fingerprint, value, history = "none" } = document;
	const seq = (db.prepare("SELECT last_seq FROM chord_meta").get()!.last_seq as number) + 1;
	const id = db.prepare("SELECT next_id FROM chord_meta").get()!.next_id as number;
	db.prepare("UPDATE chord_meta SET last_seq = ?, next_id = ?").run(seq, id + 1);
	db.prepare(
		`INSERT INTO chord_documents (id, owner, namespace, kind, key, history, created_at, revision, version, fingerprint)
			VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
	).run(id, owner, namespace, kind, key, history, seq, version, fingerprint);
	db.prepare("INSERT INTO chord_revisions (document_id, seq, kind, version, content) VALUES (?, ?, 'base', ?, ?)").run(
		id,
		seq,
		version,
		JSON.stringify(value),
	);
	return id;
}

/** Every row of SQL table `sql`, its json cells parsed. */
export function rowsOf(db: DatabaseSync, sql: string): Record<string, unknown>[] {
	return db.prepare(`SELECT * FROM "${sql}"`).all() as Record<string, unknown>[];
}

/** The catalog record of SQL table `sql` (`undefined`: none). */
export function catalogOf(
	db: DatabaseSync,
	sql: string,
): { version: number; fingerprint: string; indexes: Record<string, string[]> } | undefined {
	const row = db.prepare("SELECT definition FROM chord_tables WHERE name = ?").get(sql);
	return row === undefined ? undefined : JSON.parse(row.definition as string);
}
