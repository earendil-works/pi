// Tests of the SQLite test helpers (`helpers.ts`): the facade counting the lists statements bind (`listCounting`).

import { describe, expect, it } from "vitest";
import { listCounting } from "./helpers.ts";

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
