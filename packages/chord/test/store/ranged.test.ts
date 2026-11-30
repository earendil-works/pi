// What a range's or a count's read keeps (`store/ranged.ts`): the keys and bound of its last adopted run and of a
// commit group's run not adopted yet, by transaction; the rows of a range (one past its limit), the number of a count;
// a commit's refresh skip-tested. Run from packages/chord:
//   node ../../node_modules/vitest/dist/cli.js --run test/store/ranged.test.ts

import { afterEach, describe, expect, it } from "vitest";
import { BACKGROUND_CONTEXT as context } from "../../src/context/index.ts";
import { int, str } from "../../src/contracts/index.ts";
import { eq } from "../../src/store/expression.ts";
import { query } from "../../src/store/query.ts";
import { Ranged } from "../../src/store/ranged.ts";
import type { ReadKind, ReadRun } from "../../src/store/read.ts";
import { ReadPlan, type StoredRead } from "../../src/store/read-plan.ts";
import type { Step } from "../../src/store/step.ts";
import type { ChordStore } from "../../src/store/store.ts";
import { defineTable } from "../../src/store/table.ts";
import { chordMetrics } from "../../src/telemetry.ts";
import { memoryStore, tableIn } from "../support.ts";

const Notes = defineTable("notes", {
	version: 1,
	columns: { book: str(), id: int(), at: int() },
	key: ["book", "id"],
	indexes: { by_book: ["book", "at"] },
});
type Row = { readonly book: string; readonly id: number; readonly at: number };
const row = (id: number): Row => ({ book: "a", id, at: id });

let store: ChordStore | undefined;
afterEach(async () => {
	await store?.close(context);
	store = undefined;
});

/** A keeper of `what` over book "a"'s notes by `at`, newest first, and how often it was told its keys changed. */
async function keeper(what: Exclude<ReadKind, { kind: "window" }>) {
	store = await memoryStore();
	const { table } = (await tableIn(store, Notes)).sql;
	const q = query(Notes)
		.where((n) => eq(n.book, "a"))
		.orderBy((n) => n.at, "desc");
	const plan = new ReadPlan(q, table, {}, "rows", store.reads);
	const filed = { refiles: 0 };
	const filing = { refile: () => void filed.refiles++, keysEntered() {}, keysLeft() {} };
	return { ranged: new Ranged(plan, what, filing), filed };
}

/** A reader whose statements return `rows`, and a count of `count`. */
const reader = (rows: readonly Row[], count = rows.length) => ({
	all: async () => rows as unknown as StoredRead[] as never,
	get: async () => ({ count }) as never,
});
const metrics = chordMetrics(context.telemetry.metrics);
const keysOf = (ranged: Ranged) => ranged.kept()?.map((keys) => [...keys.keys()]);

describe("a range's runs", () => {
	it("read one row past the limit: whether more follow, and the position where the range ends", async () => {
		const { ranged } = await keeper({ kind: "rows", range: { limit: 2 } });
		const run = await ranged.fetch(reader([row(9), row(8), row(7)]), metrics);
		if (run.kind !== "rows") throw new Error(`a range runs to rows, not ${run.kind}`);
		expect(run.result.rows).toEqual([row(9), row(8)]);
		expect(run.result.more).toBe(true);
		// The keys are of every row fetched, the one past the limit too; the bound is that row's position.
		expect([...run.result.kept.keys]).toEqual(['["a",9]', '["a",8]', '["a",7]']);
		// Its order's columns: `at`, then the key that makes positions unique.
		expect(run.result.kept.past).toEqual([7, "a", 7]);
		expect(run.result.kept.range).toEqual({ limit: 2 });
		expect(run.result.ids).toEqual(['["a",9]', '["a",8]', '["a",7]']);
	});

	it("end where the rows end when no row follows", async () => {
		const { ranged } = await keeper({ kind: "rows", range: { limit: 5 } });
		const run = await ranged.fetch(reader([row(9), row(8)]), metrics);
		if (run.kind !== "rows") throw new Error(`a range runs to rows, not ${run.kind}`);
		expect([run.result.more, run.result.kept.past]).toEqual([false, undefined]);
	});
});

describe("a count's runs", () => {
	it("are the number of rows and keep no keys: no write can be ruled out by key", async () => {
		const { ranged } = await keeper({ kind: "count" });
		const run = await ranged.fetch(reader([], 7), metrics);
		expect(run).toEqual({ kind: "count", count: 7 });
		ranged.adopt(run);
		expect(ranged.kept()).toBeUndefined();
		expect(ranged.latest({} as never)).toEqual({ kind: "count" });
	});
});

describe("what it keeps across a commit group", () => {
	it("files its adopted run's keys, and a group's run not adopted yet beside them until adopted or discarded", async () => {
		const { ranged, filed } = await keeper({ kind: "rows", range: { limit: 5 } });
		expect(ranged.kept()).toBeUndefined();
		ranged.adopt(await ranged.fetch(reader([row(9)]), metrics));
		expect(keysOf(ranged)).toEqual([['["a",9]']]);
		const transaction = {} as never;
		const tentative: ReadRun = await ranged.fetch(reader([row(10), row(9)]), metrics);
		ranged.ran(transaction, tentative);
		expect(keysOf(ranged)).toEqual([['["a",9]'], ['["a",10]', '["a",9]']]);
		ranged.discard(tentative);
		expect(keysOf(ranged)).toEqual([['["a",9]']]);
		ranged.ran(transaction, tentative);
		ranged.adopt(tentative);
		expect(keysOf(ranged)).toEqual([['["a",10]', '["a",9]']]);
		// Told at each change of its key views: adopt, ran, discard, ran, adopt.
		expect(filed.refiles).toBe(5);
	});

	it("tests a step against its group's latest run in that transaction, else against the adopted run", async () => {
		const { ranged } = await keeper({ kind: "rows", range: { limit: 5 } });
		const adopted = await ranged.fetch(reader([row(9)]), metrics);
		ranged.adopt(adopted);
		const group = {} as never;
		const later = await ranged.fetch(reader([row(10), row(9)]), metrics);
		ranged.ran(group, later);
		if (adopted.kind !== "rows" || later.kind !== "rows") throw new Error("a range runs to rows");
		expect(ranged.latest(group)).toBe(later.result.kept);
		// Another transaction's (a rolled-back group's) tentative run is stale: the adopted one counts.
		expect(ranged.latest({} as never)).toBe(adopted.result.kept);
	});

	it("keeps nothing to test against while loading or after a failed run (never skipped)", async () => {
		const { ranged } = await keeper({ kind: "rows", range: { limit: 5 } });
		expect(ranged.latest({} as never)).toBeUndefined();
		ranged.adopt({ kind: "failed", error: new Error("a failed run") });
		expect([ranged.kept(), ranged.latest({} as never)]).toEqual([undefined, undefined]);
	});
});

describe("a commit's refresh", () => {
	it("runs a read without a result; unchanged once a skip test can rule the write out", async () => {
		const { ranged } = await keeper({ kind: "rows", range: { limit: 5 } });
		const step = { executor: {}, all: async () => [], get: async () => undefined } as unknown as Step;
		const change = {
			table: "app.store:notes",
			kind: "update" as const,
			key: { book: "a", id: 9 },
			assigned: ["text"],
		};
		// Loading: it runs.
		expect(await ranged.refresh([change], step, context)).toEqual({ kind: "run" });
		ranged.adopt(await ranged.fetch(reader([row(9)]), metrics));
		// An update that assigns no column the read depends on: unchanged, no probe.
		expect(await ranged.refresh([change], step, context)).toEqual({ kind: "unchanged" });
	});
});
