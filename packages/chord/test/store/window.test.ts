// A list's window (`window.ts`; decisions "A list is its query's rows through one end", D61): how a step's writes are
// followed. Only the written rows and the rows they pair with are read and visited: the rows they change are found by
// key, their places by a binary search, and the run's row array is one copy that reads no row. A whole list's window
// (ERNDL-1411) reads every row in its first run and has no end.

import { afterEach, describe, expect, it } from "vitest";
import { BACKGROUND_CONTEXT as context } from "../../src/context/index.ts";
import { int, str } from "../../src/contracts/index.ts";
import { eq } from "../../src/store/expression.ts";
import { query } from "../../src/store/query.ts";
import { BETWEEN } from "../../src/store/read.ts";
import { ReadPlan, type StoredRead } from "../../src/store/read-plan.ts";
import type { Change } from "../../src/store/skip.ts";
import type { StagedWrite, Step } from "../../src/store/step.ts";
import type { ChordStore } from "../../src/store/store.ts";
import { defineTable } from "../../src/store/table.ts";
import { TableChanges } from "../../src/store/table-changes.ts";
import { Window, type WindowState } from "../../src/store/window.ts";
import { WindowRows } from "../../src/store/window-rows.ts";
import { chordMetrics } from "../../src/telemetry.ts";
import { memoryStore, tableIn, visitCountingStore } from "../support.ts";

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

/** A plan of the rows newest first. */
async function newestFirst(): Promise<ReadPlan> {
	store = await memoryStore();
	return new ReadPlan(
		query(Rows).orderBy((r) => r.touched, "desc"),
		"app.rows:rows",
		{},
		"rows",
		store.reads,
	);
}

/** Rows `count` down to 1, each counting the reads of its columns in `visits`. */
function counted(count: number, visits: { n: number }): StoredRead[] {
	return Array.from({ length: count }, (_, at) => {
		const id = count - at;
		return {
			get id() {
				visits.n++;
				return id;
			},
			get touched() {
				visits.n++;
				return id;
			},
		};
	});
}

/** A window that adopted `rows`, standing at `state`. */
function adopted(plan: ReadPlan, rows: readonly StoredRead[], state: WindowState): Window {
	const filing = { refile() {}, keysEntered() {}, keysLeft() {} };
	const window = new Window(
		plan,
		{ kind: "window", pages: { kind: "pages", first: 50 }, from: { kind: "first", asked: 0 } },
		filing,
	);
	const change = { kind: "whole", held: new WindowRows(plan, rows, undefined), ids: undefined } as const;
	window.adopt({ kind: "window", rows, state, change });
	return window;
}

/** A commit step whose keyed reads return `read` (a step of its own backend transaction). */
function stepReading(read: readonly StoredRead[]): Step {
	return { executor: {}, all: async () => read, get: async () => undefined } as unknown as Step;
}

/** `window`'s run after a step's `changes`: spliced, `undefined` (unchanged), or "run" (it must run). */
const followed = async (window: Window, changes: readonly Change[], step: Step) => {
	const refreshed = await window.refresh(changes, step, context);
	return refreshed.kind === "unchanged" ? undefined : refreshed.kind === "window" ? refreshed : ("run" as const);
};

describe("following a step's writes", () => {
	// D61: a write in front of a list of 10,000 loaded rows decoded, rebuilt and diffed every row.
	it("a row put in front of a long window visits only the rows its place's binary search compares", async () => {
		const plan = await newestFirst();
		const visits = { n: 0 };
		const window = adopted(plan, counted(10_000, visits), { end: [1, 1], mores: 0 });
		visits.n = 0;
		const put: Change[] = [{ table: "app.rows:rows", kind: "put", key: { id: 20_000 }, assigned: undefined }];
		const run = await followed(window, put, stepReading([{ id: 20_000, group: "a", touched: 20_000 }]));
		if (run === "run" || run === undefined) throw new Error("expected a spliced run");
		expect(run.rows.length).toBe(10_001);
		expect(run.change.kind === "spliced" && run.change.splices.map(({ at }) => at)).toEqual([0]);
		// About log2(10,000) comparisons, each reading the stored row's order columns.
		expect(visits.n).toBeLessThanOrEqual(2 * 2 * 15);
	});

	// Round 2 (Astra 6): each deleted row filtered every row of the window: 8.4 million row visits for 4,096 deletes.
	it("a transaction deleting every row of a long window visits each row a logarithmic number of times", async () => {
		const plan = await newestFirst();
		const count = 4096;
		const visits = { n: 0 };
		const window = adopted(plan, counted(count, visits), { end: undefined, mores: 0 });
		visits.n = 0;
		const changes: Change[] = Array.from({ length: count }, (_, at) => ({
			table: "app.rows:rows",
			kind: "delete",
			key: { id: at + 1 },
			assigned: undefined,
		}));
		const run = await followed(window, changes, stepReading([]));
		expect(run !== "run" && run?.rows.length).toBe(0);
		expect(visits.n).toBeLessThanOrEqual(2 * 2 * 13 * count);
	});

	// Round 3 (Fable): the one pass ran also for a written row the window does not hold and that does not enter it,
	// building every row's key: a write beside a window of 2,000 rows cost 1.2 ms where it had cost 0.4.
	it("a write the window does not hold and that does not enter it visits no row", async () => {
		const plan = await newestFirst();
		const visits = { n: 0 };
		const window = adopted(plan, counted(1000, visits), { end: [1, 1], mores: 0 });
		visits.n = 0;
		// A row put behind the window's end: its keyed read through the end returns nothing.
		const changes: Change[] = [{ table: "app.rows:rows", kind: "put", key: { id: 5000 }, assigned: undefined }];
		const run = await followed(window, changes, stepReading([]));
		expect([run, visits.n]).toEqual([undefined, 0]);
	});

	it("a row read again replaces the row of its key where it now stands, and the adopted rows change by key", async () => {
		const plan = await newestFirst();
		const rows = [3, 2, 1].map((id) => ({ id, group: "a", touched: id }));
		const window = adopted(plan, rows, { end: undefined, mores: 0 });
		const moved = { id: 1, group: "a", touched: 9 };
		const edit: Change[] = [{ table: "app.rows:rows", kind: "update", key: { id: 1 }, assigned: ["touched"] }];
		const run = await followed(window, edit, stepReading([moved]));
		if (run === "run" || run === undefined) throw new Error("expected a spliced run");
		expect(run.rows.map((row) => row.id)).toEqual([1, 3, 2]);
		expect(run.change.kind === "spliced" && run.change.splices).toEqual([
			{ at: 0, removed: [], inserted: [moved], ids: undefined },
			{ at: 2, removed: [rows[2]], inserted: [], ids: undefined },
		]);
		window.adopt(run);
		const second = await followed(window, edit, stepReading([{ ...moved, touched: 10 }]));
		if (second === "run" || second === undefined) throw new Error("expected a spliced run");
		// Found by key in the adopted rows: the row it replaces is the moved one, at the front.
		expect(second.change.kind === "spliced" && second.change.splices.map(({ at, removed }) => [at, removed])).toEqual(
			[[0, [moved]]],
		);
	});
});

describe("the requests a commit's step takes", () => {
	// Round 10 (keeper, Fable): a read registered again (a binding changed while a load was queued behind commits) makes
	// its window from the previous one; it must carry the first request its queued load takes, or a commit's whole run of
	// the new registration takes the load's requests and reads their pages before the commits queued ahead of the load.
	it("carries the first request a queued load takes into the window of a new registration", async () => {
		const plan = await newestFirst();
		const all = [6, 5, 4, 3, 2, 1].map((id) => ({ id, group: "a", touched: id }));
		const previous = adopted(plan, all.slice(0, 2), { end: [5, 5], mores: 0 });
		// Two `more`s, whose load is queued behind commits (`OpenRead` tells the window: its first request is 1).
		previous.more();
		previous.more();
		previous.loadQueuedFrom(1);
		const filing = { refile() {}, keysEntered() {}, keysLeft() {} };
		const next = new Window(
			plan,
			{ kind: "window", pages: { kind: "pages", first: 2 }, from: { kind: "first", asked: 0 } },
			filing,
			previous,
		);
		const metrics = chordMetrics(context.telemetry.metrics);
		const run = await next.fetch(stepReading(all), metrics, { kind: "step", transaction: {} as never });
		// The step reads through the end only; the queued load takes the two pages at its place.
		expect(run.state.mores).toBe(0);
	});
});

const Links = defineTable("links", {
	version: 1,
	columns: { workspace: str(), thing: str() },
	key: ["workspace", "thing"],
});

describe("a run within one key (ERNDL-1406)", () => {
	// Before, the run through the end tested `(workspace, thing) <= (?, ?)` row by row: the key's every row (3,000).
	it("reads through its end within the key the condition fixes, and no row past it", async () => {
		const counting = await visitCountingStore();
		store = counting.store;
		const handle = await tableIn(store, Links);
		const staged: StagedWrite[] = [];
		const changes = new TableChanges(handle, staged);
		for (let i = 0; i < 3_000; i++) changes.put({ workspace: "big", thing: `t${String(i).padStart(5, "0")}` });
		await store.commit(staged, { admit: () => true, adopt: () => {} }, context);
		const plan = new ReadPlan(
			query(Links).where((l) => eq(l.workspace, "big")),
			handle.sql.table,
			{},
			"rows",
			store.reads,
		);
		const reading = store;
		const reader = {
			all: <T extends object>(sql: string, ...params: never[]) =>
				reading.read((executor) => executor.all<T>(sql, ...params), context),
			get: <T extends object>(sql: string, ...params: never[]) =>
				reading.read((executor) => executor.get<T>(sql, ...params), context),
		};
		const metrics = chordMetrics(context.telemetry.metrics);
		const filing = { refile() {}, keysEntered() {}, keysLeft() {} };
		const window = new Window(
			plan,
			{ kind: "window", pages: { kind: "pages", first: 50 }, from: { kind: "first", asked: 0 } },
			filing,
		);
		window.adopt(await window.fetch(reader, metrics, BETWEEN));
		const before = counting.visits();
		const run = await window.fetch(reader, metrics, BETWEEN);
		expect([run.rows.length, counting.visits() - before]).toEqual([50, 50]);
	});
});

describe("a whole list's window (ERNDL-1411)", () => {
	it("reads every row in its first run, with no limit, and stands with no end", async () => {
		store = await memoryStore();
		const handle = await tableIn(store, Rows);
		const staged: StagedWrite[] = [];
		const changes = new TableChanges(handle, staged);
		for (let id = 1; id <= 120; id++) changes.put({ id, group: "a", touched: id });
		await store.commit(staged, { admit: () => true, adopt: () => {} }, context);
		const plan = new ReadPlan(
			query(Rows).orderBy((r) => r.touched, "desc"),
			handle.sql.table,
			{},
			"rows",
			store.reads,
		);
		const limits: number[] = [];
		const select = plan.select.bind(plan);
		plan.select = (range) => {
			limits.push(range.limit);
			return select(range);
		};
		const reading = store;
		const reader = {
			all: <T extends object>(sql: string, ...params: never[]) =>
				reading.read((executor) => executor.all<T>(sql, ...params), context),
			get: <T extends object>(sql: string, ...params: never[]) =>
				reading.read((executor) => executor.get<T>(sql, ...params), context),
		};
		const filing = { refile() {}, keysEntered() {}, keysLeft() {} };
		const window = new Window(
			plan,
			{ kind: "window", pages: { kind: "whole" }, from: { kind: "first", asked: 0 } },
			filing,
		);
		const run = await window.fetch(reader, chordMetrics(context.telemetry.metrics), BETWEEN);
		expect([run.rows.length, run.rows[0]!.id, run.rows.at(-1)!.id, run.state.end, limits]).toEqual([
			120,
			120,
			1,
			undefined,
			[-1],
		]);
	});
});
