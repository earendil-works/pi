import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import type { DurableObjectSqliteStorage } from "../../src/sqlite/cloudflare.ts";
import type { SqliteExecutor } from "../../src/sqlite/index.ts";
import { NodeSqliteDatabase } from "../../src/sqlite/node.ts";

type SqlValue = ArrayBuffer | string | number | null;

/**
 * A stand-in for a SQLite-backed Durable Object's `ctx.storage` over `node:sqlite`, with its value types: `BLOB`
 * bindings and results are `ArrayBuffer`s, and `exec()` without bindings may run several statements. It keeps this
 * portable package free of Workers test dependencies; a Cloudflare host can run the same storage conformance suite
 * against its binding with `runInDurableObject()` from `cloudflare:test`.
 */
export function durableObjectStorage(
	database = new DatabaseSync(":memory:"),
	onCursorOperation?: (operation: "next" | "toArray") => void,
): DurableObjectSqliteStorage {
	const toNode = (value: SqlValue) => (value instanceof ArrayBuffer ? new Uint8Array(value) : value);
	const fromNode = (value: unknown): SqlValue =>
		value instanceof Uint8Array ? (value.slice().buffer as ArrayBuffer) : (value as SqlValue);
	const cursor = (rows: Record<string, SqlValue>[]) => {
		let index = 0;
		return {
			next(): { done: false; value: Record<string, SqlValue> } | { done: true } {
				onCursorOperation?.("next");
				const value = rows[index++];
				return value === undefined ? { done: true } : { done: false, value };
			},
			toArray(): Record<string, SqlValue>[] {
				onCursorOperation?.("toArray");
				const remaining = rows.slice(index);
				index = rows.length;
				return remaining;
			},
		};
	};
	return {
		sql: {
			exec(query, ...bindings) {
				if (bindings.length === 0 && query.trim().replace(/;\s*$/, "").includes(";")) {
					database.exec(query);
					return cursor([]);
				}
				const statement = database.prepare(query);
				if (statement.columns().length === 0) {
					statement.run(...bindings.map(toNode));
					return cursor([]);
				}
				const rows = (statement.all(...bindings.map(toNode)) as Record<string, unknown>[]).map((row) =>
					Object.fromEntries(Object.entries(row).map(([key, value]) => [key, fromNode(value)])),
				);
				return cursor(rows);
			},
		},
		async transaction(closure) {
			database.exec("BEGIN");
			try {
				const result = await closure();
				database.exec("COMMIT");
				return result;
			} catch (error) {
				database.exec("ROLLBACK");
				throw error;
			}
		},
	};
}

/**
 * The rows each kind of statement changes, as `runCounted` reports them: on a table with two indexes, so a driver that counted
 * index writes (a Durable Object cursor's `rowsWritten`) would report more.
 */
export async function runChanges(database: SqliteExecutor): Promise<Record<string, number>> {
	await database.exec(
		"CREATE TABLE changes_probe (id TEXT PRIMARY KEY, path TEXT NOT NULL, n INTEGER NOT NULL) STRICT, WITHOUT ROWID",
	);
	await database.exec("CREATE INDEX changes_probe_path ON changes_probe (path, id)");
	await database.exec("CREATE INDEX changes_probe_n ON changes_probe (n, id)");
	for (let i = 0; i < 10; i++) await database.run("INSERT INTO changes_probe VALUES (?, ?, ?)", `k${i}`, `a/${i}`, i);
	const changes = (sql: string, ...params: (string | number)[]) => database.runCounted(sql, ...params);
	return {
		insert: await changes("INSERT INTO changes_probe VALUES (?, ?, ?)", "x", "a/x", 99),
		update: await changes("UPDATE changes_probe SET path = ? WHERE id = ?", "b/x", "x"),
		none: await changes("UPDATE changes_probe SET n = 0 WHERE id = ?", "absent"),
		bulk: await changes("UPDATE changes_probe SET path = 'c/' || substr(path, 3) WHERE path >= 'a/' AND path < 'a0'"),
		upsert: await changes(
			"INSERT INTO changes_probe VALUES (?, ?, ?) ON CONFLICT (id) DO UPDATE SET n = excluded.n",
			"x",
			"b/x",
			5,
		),
		delete: await changes("DELETE FROM changes_probe WHERE id = ?", "x"),
		bulkDelete: await changes("DELETE FROM changes_probe WHERE path >= 'c/' AND path < 'c0'"),
	};
}

/** What `runChanges` reports on every driver. */
export const RUN_CHANGES = { insert: 1, update: 1, none: 0, bulk: 10, upsert: 1, delete: 1, bulkDelete: 10 };

/**
 * Whether node:sqlite can count compiles: `DatabaseSync.setAuthorizer` (Node 26 has it, Node 24.4 has not). Tests of
 * compiles are skipped without it, saying so in their names.
 */
export const COUNTS_COMPILES = "setAuthorizer" in DatabaseSync.prototype;

/** SQLite's authorizer action code of a `SELECT` and its answer allowing it (https://sqlite.org/c3ref/c_alter_table.html). */
const SQLITE_SELECT = 21;
const SQLITE_OK = 0;

/**
 * A Node SQLite facade on `:memory:` counting the `SELECT`s SQLite compiles: its authorizer is asked only while a
 * statement compiles, so a cached statement that counts again was prepared again (a bound `LIMIT ?` does that at every
 * run, D83). Needs `COUNTS_COMPILES`.
 */
export function compileCounting(): { readonly db: NodeSqliteDatabase; compiles(): number } {
	const database = new DatabaseSync(":memory:");
	let compiles = 0;
	// `@types/node` 22 doesn't declare `setAuthorizer` (feature-detected by `COUNTS_COMPILES`).
	(database as unknown as { setAuthorizer(authorize: (action: number) => number): void }).setAuthorizer((action) => {
		if (action === SQLITE_SELECT) compiles++;
		return SQLITE_OK;
	});
	return { db: new NodeSqliteDatabase(database), compiles: () => compiles };
}

/**
 * A Node SQLite facade on `:memory:` counting the list values the reads over `json_each(?)` bind: every element of
 * the JSON array bound to each `json_each(?)` placeholder, per run, what SQLite parses (and an `IN` list sorts) at
 * every run of the statement. Other parameters (a cursor, an `eq` operand) are never counted, whatever their text.
 */
export function listCounting(): { readonly db: NodeSqliteDatabase; listed(): number } {
	const database = new DatabaseSync(":memory:");
	let listed = 0;
	const prepare = database.prepare.bind(database);
	// The facade binds positional values only (`NodeSqliteExecutor`): the wrappers take the overloads' positional form.
	database.prepare = ((sql: string) => {
		const statement = prepare(sql);
		const slots = listSlots(sql);
		if (!reads(sql) || slots.length === 0) return statement;
		const count = (params: SQLInputValue[]): void => {
			// A `json_each(?)` slot holds a list's JSON array text (`whereSql`, `getManyColumns`).
			for (const slot of slots) listed += (JSON.parse(params[slot] as string) as unknown[]).length;
		};
		const all = statement.all.bind(statement);
		const get = statement.get.bind(statement);
		statement.all = ((...params: SQLInputValue[]) => {
			count(params);
			return all(...params);
		}) as typeof statement.all;
		statement.get = ((...params: SQLInputValue[]) => {
			count(params);
			return get(...params);
		}) as typeof statement.get;
		return statement;
	}) as typeof database.prepare;
	return { db: new NodeSqliteDatabase(database), listed: () => listed };
}

/** Whether `sql` reads rows: a `SELECT`, or one with its lists in CTEs first (`WITH`). */
function reads(sql: string): boolean {
	return sql.startsWith("SELECT") || sql.startsWith("WITH");
}

const LIST_PLACEHOLDER = "json_each(";

/**
 * The positions of the parameters `sql` binds to `json_each(?)`: its `?`s counted in order outside quoted identifiers
 * and string literals (Chord's statements bind positionally, `?` alone).
 */
function listSlots(sql: string): number[] {
	const slots: number[] = [];
	let parameter = 0;
	let quote: string | undefined;
	for (let at = 0; at < sql.length; at++) {
		const char = sql[at]!;
		if (quote !== undefined) {
			if (char === quote) quote = undefined;
		} else if (char === '"' || char === "'") quote = char;
		else if (char === "?") {
			if (sql.endsWith(LIST_PLACEHOLDER, at)) slots.push(parameter);
			parameter++;
		}
	}
	return slots;
}

/**
 * A Node SQLite facade on `:memory:` counting the rows the `SELECT`s' own-table loops reach (`node:sqlite` has no step
 * counter): each `SELECT` is prepared with `visit()` first in the `WHERE` of each own-table select (`AS t`, every arm
 * of a compound; never an `exists`' `AS e…`), a function SQLite calls for every row its loop reaches, before testing
 * the rest. The plan is SQLite's own: `visit()` constrains no index.
 */
export function visitCounting(): { readonly db: NodeSqliteDatabase; visits(): number } {
	const database = new DatabaseSync(":memory:");
	let visits = 0;
	database.function("visit", { deterministic: false }, () => {
		visits++;
		return 1;
	});
	const prepare = database.prepare.bind(database);
	database.prepare = ((sql: string) => prepare(reads(sql) ? visiting(sql) : sql)) as typeof database.prepare;
	return { db: new NodeSqliteDatabase(database), visits: () => visits };
}

/** An own-table select's `FROM … AS t` (a join's `CROSS JOIN … ON …` included) and what follows it. */
const OWN_FROM = / AS t((?: CROSS JOIN .*? ON .*?)?)( WHERE | ORDER BY | LIMIT |\)|$)/gs;

/** `sql` with `visit()` first in each own-table select's `WHERE` (one added where it has none). */
function visiting(sql: string): string {
	return sql.replace(OWN_FROM, (_, join: string, next: string) =>
		next === " WHERE " ? ` AS t${join} WHERE visit() AND ` : ` AS t${join} WHERE visit()${next}`,
	);
}
