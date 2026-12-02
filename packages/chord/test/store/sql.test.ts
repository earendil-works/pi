// SQL text (slice 6a §8): quoted names, the DDL of tables and indexes, and the statements of a table; a list's text as
// stored text has it (ERNDL-1406); the read of many keys by one bound JSON array searches the primary key once per key,
// on Node's SQLite and on workerd's Durable Object SQLite (ERNDL-1382).

import { convertV4MiniflareOptions, Miniflare } from "miniflare";
import { describe, expect, it } from "vitest";
import { bool, int, num, obj, opt, str } from "../../src/contracts/index.ts";
import type { SqliteValue } from "../../src/sqlite/index.ts";
import { openNodeSqliteDatabase } from "../../src/sqlite/node.ts";
import { json } from "../../src/store/json-column.ts";
import { createIndexSql, createTableSql, dropIndexSql, quote, TableSql, tableSqlName } from "../../src/store/sql.ts";
import { defineTable } from "../../src/store/table.ts";

const T = defineTable("edits", {
	version: 1,
	columns: {
		id: str(),
		at: int({ default: 0 }),
		x: num(),
		b: bool(),
		note: opt(str()),
		meta: json(obj({}), { version: 2 }),
	},
	key: ["id"],
});

/** A key of two columns, a text and an integer (`WITHOUT ROWID`). */
const Pairs = defineTable("pairs", { version: 1, columns: { a: str(), n: int(), v: int() }, key: ["a", "n"] });

/** A key of one integer column: the rowid. */
const Numbered = defineTable("numbered", { version: 1, columns: { n: int(), v: int() }, key: ["n"] });

describe("names", () => {
	it("renders <host kind>:<object type>:<table>, quoted", () => {
		expect(tableSqlName("@pi/file-history.store", "edits")).toBe("@pi/file-history.store:edits");
		expect(quote("session:a:b")).toBe('"session:a:b"');
	});
});

describe("DDL", () => {
	it("renders a STRICT WITHOUT ROWID table with checks, defaults, hidden version columns and the key", () => {
		expect(createTableSql("s:o:edits", T.record, T.key)).toBe(
			'CREATE TABLE "s:o:edits" ("id" TEXT NOT NULL, "at" INTEGER NOT NULL DEFAULT 0 CHECK ("at" BETWEEN -9007199254740991 AND 9007199254740991), ' +
				'"x" REAL NOT NULL, "b" INTEGER NOT NULL CHECK ("b" IN (0, 1)), "note" TEXT, "meta" TEXT NOT NULL, "meta$v" INTEGER NOT NULL, ' +
				'"$v" INTEGER NOT NULL, PRIMARY KEY ("id")) STRICT, WITHOUT ROWID',
		);
		expect(createIndexSql("s:o:edits", "by_at", ["at"], ["id"])).toBe(
			'CREATE INDEX "s:o:edits:by_at" ON "s:o:edits" ("at", "id")',
		);
		expect(createIndexSql("s:o:edits", "by_id", ["id", "at"], ["id"])).toBe(
			'CREATE INDEX "s:o:edits:by_id" ON "s:o:edits" ("id", "at")',
		);
		expect(dropIndexSql("s:o:edits", "by_at")).toBe('DROP INDEX "s:o:edits:by_at"');
	});

	it("keeps int columns within ±(2^53 - 1) and bool columns within 0 and 1 (rule 10)", async () => {
		const db = await openNodeSqliteDatabase(":memory:");
		await db.run(createTableSql("t", T.record, T.key));
		const sql = new TableSql("t", T.columns, T.rows.physical, T.key);
		const params = T.rows.put({ id: "a", x: 1, b: true, meta: {} }, 1).params;
		await db.run(sql.put, ...params);
		await expect(db.run(`UPDATE t SET at = ?`, 2 ** 53)).rejects.toThrow("CHECK");
		await expect(db.run(`UPDATE t SET b = 2`)).rejects.toThrow("CHECK");
		await expect(db.run(`UPDATE t SET at = 'x'`)).rejects.toThrow();
		await db.run(`INSERT INTO t (id, x, b, meta, meta$v, "$v") VALUES ('d', 1, 0, '{}', 2, 1)`);
		expect(await db.get(`SELECT at FROM t WHERE id = 'd'`)).toEqual({ at: 0 });
		await db.close();
	});
});

describe("statements", () => {
	const sql = new TableSql("t", T.columns, T.rows.physical, T.key);

	it("renders the fixed statements once", () => {
		expect(sql.put).toBe(
			'INSERT OR REPLACE INTO "t" ("id", "at", "x", "b", "note", "meta", "meta$v", "$v") VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
		);
		expect(sql.get).toBe('SELECT "id", "at", "x", "b", "note", "meta", "meta$v" FROM "t" WHERE "id" = ?');
		expect(sql.delete).toBe('DELETE FROM "t" WHERE "id" = ?');
		expect(sql.getManyColumns(["id", "at"])).toBe(
			'SELECT j.key AS "~at", t."id", t."at" FROM json_each(?) AS j JOIN "t" AS t ON t."id" = json_extract(j.value, \'$[0]\')',
		);
		const pairs = new TableSql("p", Pairs.columns, Pairs.rows.physical, Pairs.key);
		expect(pairs.getManyColumns(["a", "n", "v"])).toBe(
			'SELECT j.key AS "~at", t."a", t."n", t."v" FROM json_each(?) AS j JOIN "p" AS t ' +
				"ON t.\"a\" = json_extract(j.value, '$[0]') AND t.\"n\" = json_extract(j.value, '$[1]')",
		);
	});

	it("stamps a json column's version with its value, NULL with a clear", () => {
		const versions = new Map([["meta", 2]]);
		expect(sql.update({ meta: { json: { a: 1 } } }, ["k"], versions)).toEqual({
			sql: 'UPDATE "t" SET "meta" = ?, "meta$v" = ? WHERE "id" = ?',
			params: ['{"a":1}', 2, "k"],
		});
		expect(sql.update({ meta: null }, ["k"], versions).params).toEqual([null, "k"]);
	});

	it("binds every value: one text per query shape, whatever the values (rule 18)", () => {
		const order = { columns: ["at", "id"], direction: "desc" as const };
		const a = sql.select({ inArray: ["id", ["a", "b"]] }, order, [1, "x"], 10);
		const b = sql.select({ inArray: ["id", Array.from({ length: 40_000 }, (_, i) => `k${i}`)] }, order, [2, "y"], 99);
		expect(a.sql).toBe(b.sql);
		expect(a.sql).toBe(
			'SELECT "id", "at", "x", "b", "note", "meta", "meta$v" FROM "t" WHERE "id" IN (SELECT value FROM json_each(?)) AND ("at", "id") < (?, ?) ORDER BY "at" DESC, "id" DESC LIMIT +?',
		);
		expect(a.params).toEqual(['["a","b"]', 1, "x", 10]);
		// The limit is bound (`BOUND_LIMIT`): one text for every limit, compiled once (D83); `first`'s is in its text.
		expect(sql.first({ eq: ["id", "a"] }, order, ["id"])).toEqual({
			sql: 'SELECT "id" FROM "t" WHERE "id" = ? ORDER BY "at" DESC, "id" DESC LIMIT 1',
			params: ["a"],
		});
		expect(sql.count({ prefix: ["id", "\u{10FFFF}"] })).toEqual({
			sql: 'SELECT count(*) AS count FROM "t" WHERE "id" >= ?',
			params: ["\u{10FFFF}"],
		});
		expect(sql.deleteWhere({ prefix: ["id", "a"] })).toEqual({
			sql: 'DELETE FROM "t" WHERE ("id" >= ? AND "id" < ?)',
			params: ["a", "b"],
		});
	});
});

describe("a list's text (ERNDL-1406)", () => {
	// Before, a lone surrogate went into a list's JSON as an escape `json_each` reads as it stands: it matched no
	// stored text, which has U+FFFD in its place. Now it is U+FFFD there too, in a write's list as in a read's.
	it("matches a lone surrogate as stored text has it in updateWhere and deleteWhere, other text as it is", async () => {
		const Marks = defineTable("marks", { version: 1, columns: { k: str(), marked: int() }, key: ["k"] });
		const sql = new TableSql("m", Marks.columns, Marks.rows.physical, Marks.key);
		const db = await openNodeSqliteDatabase(":memory:");
		await db.exec('CREATE TABLE "m" ("k" TEXT NOT NULL PRIMARY KEY, "marked" INTEGER NOT NULL) STRICT');
		for (const k of ["plain", "\ufffd", "\u{1F607}"]) await db.run('INSERT INTO "m" VALUES (?, 0)', k);
		const listed = { inArray: ["k", ["\udfff", "\ud800", "\u{1F607}"]] } as const;
		const update = sql.updateWhere(listed, { marked: 1 }, new Map());
		expect(update.params).toEqual([1, '["\ufffd","\ufffd","\u{1F607}"]']);
		await db.run(update.sql, ...update.params);
		const marked = await db.all<{ k: string }>('SELECT "k" FROM "m" WHERE "marked" = 1 ORDER BY "k"');
		expect(marked.map(({ k }) => k)).toEqual(["\ufffd", "\u{1F607}"]);
		const removal = sql.deleteWhere(listed);
		await db.run(removal.sql, ...removal.params);
		expect((await db.all<{ k: string }>('SELECT "k" FROM "m"')).map(({ k }) => k)).toEqual(["plain"]);
		await db.close();
	});
});

/** The tables `getManyColumns` reads, each holding a row for keys 0 to 1,999. */
const MANY = [
	{ table: T, row: (at: number) => ({ id: `k${at}`, x: 1, b: true, meta: {} }), key: (at: number) => [`k${at}`] },
	{ table: Pairs, row: (at: number) => ({ a: "w", n: at, v: 1 }), key: (at: number) => ["w", at] },
	{ table: Numbered, row: (at: number) => ({ n: at, v: 1 }), key: (at: number) => [at] },
];

/** The plan of each table's read of many keys: the array scanned, the table searched by its primary key. */
const PLANS = [
	["SCAN j VIRTUAL TABLE INDEX 1:", "SEARCH t USING PRIMARY KEY (id=?)"],
	["SCAN j VIRTUAL TABLE INDEX 1:", "SEARCH t USING PRIMARY KEY (a=? AND n=?)"],
	["SCAN j VIRTUAL TABLE INDEX 1:", "SEARCH t USING INTEGER PRIMARY KEY (rowid=?)"],
];

/** A statement of a probe and its values. */
type Statement = { readonly sql: string; readonly params: readonly SqliteValue[] };

type Rows = readonly { readonly [column: string]: unknown }[];

/** The reads of a probe, by name. */
type Reads<T> = { readonly plan: T; readonly two: T; readonly all: T; readonly missing: T };

/**
 * One probe of `getManyColumns` on table `t`: its DDL and rows, then its plan and its reads of two keys (a commit of
 * two rows), of 2,000 keys (more than any adapter's bound variables) and of a key with no row before one with a row.
 */
function manyProbe({ table, row, key }: (typeof MANY)[number]): { setup: Statement[]; reads: Reads<Statement> } {
	const sql = new TableSql("t", table.columns, table.rows.physical, table.key);
	const many = sql.getManyColumns(table.key);
	const keys = (count: number) => JSON.stringify(Array.from({ length: count }, (_, at) => key(at)));
	return {
		setup: [
			{ sql: createTableSql("t", table.record, table.key), params: [] },
			...Array.from({ length: 2000 }, (_, at) => ({ sql: sql.put, params: table.rows.put(row(at), 1).params })),
		],
		reads: {
			plan: { sql: `EXPLAIN QUERY PLAN ${many}`, params: [keys(2)] },
			two: { sql: many, params: [keys(2)] },
			all: { sql: many, params: [keys(2000)] },
			missing: { sql: many, params: [JSON.stringify([key(5000), key(3)])] },
		},
	};
}

/** What a probe's reads answered: the plan's steps, and each read's rows by their places in its array. */
function manyAnswers({ plan, two, all, missing }: Reads<Rows>) {
	return {
		plan: plan.map(({ detail }) => detail),
		two: two.map((row) => row["~at"]),
		all: all.every((row, at) => row["~at"] === at) ? all.length : "out of order",
		missing: missing.map((row) => row["~at"]),
	};
}

/** The answers every probe must give, with its table's plan. */
const ANSWERS = { two: [0, 1], all: 2000, missing: [1] };

describe("the read of many keys", () => {
	it("searches the primary key once per key, any count by one bound value (Node's SQLite)", async () => {
		for (const [at, probe] of MANY.entries()) {
			const db = await openNodeSqliteDatabase(":memory:");
			const { setup, reads } = manyProbe(probe);
			for (const { sql, params } of setup) await db.run(sql, ...params);
			const read = ({ sql, params }: Statement): Promise<Rows> => db.all(sql, ...params);
			const answers = {
				plan: await read(reads.plan),
				two: await read(reads.two),
				all: await read(reads.all),
				missing: await read(reads.missing),
			};
			expect(manyAnswers(answers)).toEqual({ ...ANSWERS, plan: PLANS[at] });
			await db.close();
		}
	});

	// workerd's Durable Object SQLite, the supported adapter that bounds a statement's variables (ERNDL-1382: a read of
	// two keys padded to 128 failed there); about a second alone to start workerd.
	it("is the same on a Durable Object's SQLite in workerd", { timeout: 60_000 }, async () => {
		const script = `export class Db {
			constructor(ctx) { this.sql = ctx.storage.sql; }
			async fetch(request) {
				const { setup, reads } = await request.json();
				for (const { sql, params } of setup) this.sql.exec(sql, ...params);
				const answers = {};
				for (const [name, { sql, params }] of Object.entries(reads)) answers[name] = this.sql.exec(sql, ...params).toArray();
				return Response.json(answers);
			}
		}
		export default { fetch: (request, env) => env.DB.get(env.DB.idFromName(new URL(request.url).pathname)).fetch(request) };`;
		const mf = new Miniflare(
			convertV4MiniflareOptions({
				workers: [
					{
						name: "many",
						modules: [{ type: "ESModule", path: "many.mjs", contents: script }],
						compatibilityDate: "2026-10-01",
						durableObjects: { DB: { className: "Db", useSQLite: true } },
					},
				],
			}),
		);
		try {
			for (const [at, probe] of MANY.entries()) {
				const answer = await mf.dispatchFetch(`http://chord/${at}`, {
					method: "POST",
					body: JSON.stringify(manyProbe(probe)),
				});
				// The object's JSON answer: the rows of each read.
				const reads = (await answer.json()) as Reads<Rows>;
				expect(manyAnswers(reads)).toEqual({ ...ANSWERS, plan: PLANS[at] });
			}
		} finally {
			await mf.dispose();
		}
	});
});
