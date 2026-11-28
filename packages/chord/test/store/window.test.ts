// A list's window (`window.ts`; decision "A list is its query's rows through one end"): how a step's writes are
// followed. The written rows leave and the rows read again enter in one pass over the window, however many rows one
// transaction wrote.

import { afterEach, describe, expect, it } from "vitest";
import { BACKGROUND_CONTEXT as context } from "../../src/context/index.ts";
import { int, str } from "../../src/contracts/index.ts";
import { query } from "../../src/store/query.ts";
import type { ReadResult } from "../../src/store/read.ts";
import { ReadPlan, type StoredRead } from "../../src/store/read-plan.ts";
import type { Change } from "../../src/store/skip.ts";
import type { ChordStore } from "../../src/store/store.ts";
import { defineTable } from "../../src/store/table.ts";
import { followWindow } from "../../src/store/window.ts";
import { chordMetrics } from "../../src/telemetry.ts";
import { memoryStore } from "../support.ts";

const Rows = defineTable("rows", {
	version: 1,
	columns: { id: int(), group: str(), touched: int() },
	key: ["id"],
});

let store: ChordStore | undefined;
afterEach(async () => {
	await store?.close(context);
	store = undefined;
});

describe("following a step's writes", () => {
	// Round 2 (Astra 6): each deleted row filtered every row of the window: 8.4 million row visits for 4,096 deletes.
	it("a transaction deleting every row of a long window visits each row a bounded number of times", async () => {
		store = await memoryStore();
		const plan = new ReadPlan(
			query(Rows).orderBy((r) => r.touched, "desc"),
			"app.rows:rows",
			{},
			"rows",
			store.reads,
		);
		const count = 4096;
		let visits = 0;
		const ids = Array.from({ length: count }, (_, at) => count - at);
		const rows: StoredRead[] = ids.map((id) => ({
			get id() {
				visits++;
				return id;
			},
			touched: id,
		}));
		const latest: ReadResult = {
			rows,
			more: false,
			kept: { kind: "rows", keys: new Set(ids), paired: new Map(), past: undefined },
			ids: undefined,
		};
		const changes: Change[] = ids.map((id) => ({
			table: "app.rows:rows",
			kind: "delete",
			key: { id },
			assigned: undefined,
		}));
		const step = { all: async () => [], get: async () => undefined };
		const metrics = chordMetrics(context.telemetry.metrics);
		const run = await followWindow(plan, changes, latest, { end: undefined, mores: 0 }, step, metrics);
		expect(run !== "run" && run?.rows.length).toBe(0);
		expect(visits).toBeLessThanOrEqual(4 * count);
	});

	// Round 3 (Fable): the one pass ran also for a written row the window does not hold and that does not enter it,
	// building every row's key: a write beside a window of 2,000 rows cost 1.2 ms where it had cost 0.4.
	it("a write the window does not hold and that does not enter it visits no row", async () => {
		store = await memoryStore();
		const plan = new ReadPlan(
			query(Rows).orderBy((r) => r.touched, "desc"),
			"app.rows:rows",
			{},
			"rows",
			store.reads,
		);
		let visits = 0;
		const ids = Array.from({ length: 1000 }, (_, at) => 1000 - at);
		const rows: StoredRead[] = ids.map((id) => ({
			get id() {
				visits++;
				return id;
			},
			touched: id,
		}));
		const latest: ReadResult = {
			rows,
			more: true,
			kept: { kind: "rows", keys: new Set(ids), paired: new Map(), past: undefined },
			ids: undefined,
		};
		// A row put behind the window's end: its keyed read through the end returns nothing.
		const changes: Change[] = [{ table: "app.rows:rows", kind: "put", key: { id: 5000 }, assigned: undefined }];
		const step = { all: async () => [], get: async () => undefined };
		const metrics = chordMetrics(context.telemetry.metrics);
		const run = await followWindow(plan, changes, latest, { end: [1, 1], mores: 0 }, step, metrics);
		expect([run, visits]).toEqual([undefined, 0]);
	});
});
