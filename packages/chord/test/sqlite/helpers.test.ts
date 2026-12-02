// Tests of the SQLite test helpers (`helpers.ts`): the facades counting the lists statements bind (`listCounting`) and
// the rows their own-table loops reach (`visitCounting`).

import { describe, expect, it } from "vitest";
import { listCounting, visitCounting } from "./helpers.ts";

describe("the list-counting facade", () => {
	it("counts only the arrays bound to json_each(?), not other parameters, whatever their text", async () => {
		const { db, listed } = listCounting();
		const sql = "SELECT value FROM json_each(?) WHERE value != ? AND '?' <> 'x?'";
		expect(await db.all(sql, "[1,2]", "[3,4,5]")).toHaveLength(2);
		expect(await db.all(sql, "[1,2]", "[work")).toHaveLength(2);
		expect(listed()).toBe(4);
		await db.close();
	});
});

describe("the visit-counting facade", () => {
	it("counts the rows an own-table loop reaches, in each arm of a compound, never in an exists", async () => {
		const { db, visits } = visitCounting();
		await db.exec("CREATE TABLE n (k INTEGER PRIMARY KEY, g TEXT NOT NULL)");
		for (let k = 1; k <= 10; k++) await db.run("INSERT INTO n VALUES (?, ?)", k, k <= 5 ? "a" : "b");
		// A seek from k > 7 reaches 3 rows; a scan tested row by row reaches all 10 to find the same 3.
		expect(await db.all("SELECT t.k FROM n AS t WHERE t.k > ? ORDER BY t.k", 7)).toHaveLength(3);
		expect(visits()).toBe(3);
		expect(await db.all("SELECT t.k FROM n AS t WHERE +t.k > ? ORDER BY t.k", 7)).toHaveLength(3);
		expect(visits()).toBe(13);
		const arms =
			"SELECT * FROM (SELECT t.k FROM n AS t WHERE t.k = ? UNION ALL SELECT t.k FROM n AS t WHERE t.k > ?)";
		expect(await db.all(`${arms} ORDER BY k`, 2, 8)).toHaveLength(3);
		expect(visits()).toBe(16);
		const tested = "SELECT t.k FROM n AS t WHERE t.k <= ? AND EXISTS (SELECT 1 FROM n AS e0 WHERE e0.g = t.g)";
		expect(await db.all(tested, 2)).toHaveLength(2);
		expect(visits()).toBe(18);
		expect(await db.all("SELECT t.k FROM n AS t ORDER BY t.k LIMIT 4")).toHaveLength(4);
		expect(visits()).toBe(22);
		await db.close();
	});
});
