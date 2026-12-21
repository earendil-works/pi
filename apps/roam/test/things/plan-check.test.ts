// The plan check's tools (`plans.ts`): each read is judged on its own statements, so an unindexed read beside an
// indexed one is refused (Astra), and a statement that searches the key passes.

import assert from "node:assert/strict";
import { it } from "node:test";
import "@earendil-works/pi-roam/v1";
import { assertPlans, recorded } from "./plans.ts";

it("refuses a read that scans its table even beside one that searches the key", async () => {
	const r = recorded(/fixture/);
	try {
		r.database.exec("CREATE TABLE fixture (id TEXT PRIMARY KEY, value TEXT) WITHOUT ROWID");
		const scan = async () => r.database.prepare("SELECT * FROM fixture AS t").all();
		const keyed = async () => r.database.prepare("SELECT * FROM fixture AS t WHERE id = ?").get("a");
		assert.deepEqual(await r.plansOf(scan), [["SCAN t"]]);
		await assert.rejects(assertPlans(r, [["fixture", [scan, keyed], undefined]]));
		await assertPlans(r, [["fixture", [keyed], undefined]]);
	} finally {
		r.database.close();
	}
});
