// Tests of the portable SQLite facade's shared rules (`src/sqlite/database.ts`): a bound limit (`BOUND_LIMIT`) limits
// the rows as `LIMIT ?` does, and SQLite compiles its statement once, where a bare `LIMIT ?` compiles at every run. And
// the test facade counting the lists statements bind (`helpers.ts`' `listCounting`).

import { describe, expect, it } from "vitest";
import { BOUND_LIMIT, type SqliteDatabase } from "../../src/sqlite/index.ts";
import { openNodeSqliteDatabase } from "../../src/sqlite/node.ts";
import { COUNTS_COMPILES, compileCounting, listCounting } from "./helpers.ts";

const SELECT_BARE = "SELECT n FROM numbers WHERE n >= ? ORDER BY n LIMIT ?";
const SELECT_BOUND = `SELECT n FROM numbers WHERE n >= ? ORDER BY n ${BOUND_LIMIT}`;

/** `db` with a table of the numbers 0 to 9. */
async function numbers<D extends SqliteDatabase>(db: D): Promise<D> {
	await db.exec("CREATE TABLE numbers (n INTEGER PRIMARY KEY)");
	for (let n = 0; n < 10; n++) await db.run("INSERT INTO numbers VALUES (?)", n);
	return db;
}

describe("a bound limit", () => {
	it("limits the rows as LIMIT ? does, -1 for all", async () => {
		const db = await numbers(await openNodeSqliteDatabase(":memory:"));
		const rows = async (sql: string, limit: number) => (await db.all<{ n: number }>(sql, 4, limit)).map(({ n }) => n);
		expect(await rows(SELECT_BOUND, 2)).toEqual([4, 5]);
		expect(await rows(SELECT_BOUND, -1)).toEqual([4, 5, 6, 7, 8, 9]);
		expect(await rows(SELECT_BOUND, 0)).toEqual(await rows(SELECT_BARE, 0));
		await db.close();
	});

	// D83: SQLite's planner reads a bare `LIMIT ?`'s value, so each bind expires the statement and the next run
	// compiles it again (b1177's 11 µs against 0.9 µs a lookup). If a SQLite version stops doing either, this says so.
	it.skipIf(!COUNTS_COMPILES)(
		"is compiled once whatever the limit; a bare LIMIT ? compiles at every run (skipped where node:sqlite has no setAuthorizer)",
		async () => {
			const { db, compiles } = compileCounting();
			await numbers(db);
			const runs = async (sql: string): Promise<number> => {
				await db.all(sql, 0, 1);
				const before = compiles();
				for (const limit of [1, 1, 5, -1]) await db.all(sql, 0, limit);
				return compiles() - before;
			};
			expect(await runs(SELECT_BOUND)).toBe(0);
			expect(await runs(SELECT_BARE)).toBe(4);
			await db.close();
		},
	);
});

describe("the list-counting facade (a test helper)", () => {
	it("counts only the arrays bound to json_each(?), not other parameters, whatever their text", async () => {
		const { db, listed } = listCounting();
		const sql = "SELECT value FROM json_each(?) WHERE value != ? AND '?' <> 'x?'";
		expect(await db.all(sql, "[1,2]", "[3,4,5]")).toHaveLength(2);
		expect(await db.all(sql, "[1,2]", "[work")).toHaveLength(2);
		expect(listed()).toBe(4);
		await db.close();
	});
});
