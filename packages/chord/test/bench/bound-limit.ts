// Benchmark of statements that bind a limit (D83, ERNDL-1297): the time of one run of each kind of read, as the store
// runs it (its guarded read on `:memory:`, the statement prepared and cached by text). A bare `LIMIT ?` made SQLite
// compile the statement again at every run; `BOUND_LIMIT` (`LIMIT +?`) prepares it once. Reads over a sessions table
// of 10,000 rows with slice-14's sidebar condition (an own condition or an `exists` on a share table), and the store's
// own pages:
//   - a first page of 51 rows (a live query's or a list's first run), simple and with the `exists`;
//   - a list window's run through its end (51 and 1,000 rows, limit -1) and a `more`'s load of 51 rows behind it;
//   - a window's keyed lookup of one written row (`ReadPlan.paired`, its limit in the text: a control, and what a lookup
//     costs against the rows of a run, design §11);
//   - a count of the own condition, 3,334 rows (a control: a count binds no limit);
//   - the documents engine's page of 100 records and the outbox's read of 100 commits.
// Each case: 500 warm runs, then 7 bursts of 1,000; the median of the bursts' µs per run (min and max beside it).
// Run by hand from packages/chord (not in CI), on an otherwise idle machine:
//   node --conditions=source --experimental-strip-types --expose-gc test/bench/bound-limit.ts
import { performance } from "node:perf_hooks";
import { BACKGROUND_CONTEXT as context } from "../../src/context/index.ts";
import { bool, int, str } from "../../src/contracts/index.ts";
import type { SqliteValue } from "../../src/sqlite/index.ts";
import { defineColumns } from "../../src/store/column-set.ts";
import { createDocument, listDocuments } from "../../src/store/engine.ts";
import { and, eq, exists, gte, or } from "../../src/store/expression.ts";
import { query } from "../../src/store/query.ts";
import { ReadPlan } from "../../src/store/read-plan.ts";
import type { StagedWrite } from "../../src/store/step.ts";
import type { ChordStore } from "../../src/store/store.ts";
import { defineTable, type TableDefinition } from "../../src/store/table.ts";
import { TableChanges } from "../../src/store/table-changes.ts";
import { memoryStore, tableIn } from "../support.ts";

const SESSIONS = 10_000;
const PAGE = 51;
const WARM = 500;
const BURSTS = 7;
const RUNS = 1_000;

const SessionColumns = defineColumns("bench.sessions", {
	columns: { id: str(), app: str(), creator: str(), private: bool(), lastTouch: int() },
	key: ["id"],
});
const Sessions = defineTable("sessions", {
	version: 1,
	columns: { ...SessionColumns.columns, title: str() },
	key: ["id"],
	indexes: { by_app: ["app", "lastTouch"], by_touch: ["lastTouch"] },
	exposes: SessionColumns,
});
const ShareColumns = defineColumns("bench.shares", {
	columns: { person: str(), session: str() },
	key: ["person", "session"],
	indexes: { ofSession: ["session"] },
});
const Shares = defineTable("shares", {
	version: 1,
	columns: ShareColumns.columns,
	key: ["person", "session"],
	indexes: { of_session: ["session"] },
	exposes: ShareColumns,
});

const OPEN = { admit: () => true, adopt: () => {} };

/** A store with the two tables bound, 10,000 sessions (a third of them shared with the reader), records and commits. */
async function seeded(): Promise<{ readonly store: ChordStore; readonly tables: Map<TableDefinition, string> }> {
	const store = await memoryStore({ outbox: true });
	const tables = new Map<TableDefinition, string>();
	const staged: StagedWrite[] = [];
	for (const definition of [Sessions, Shares] as TableDefinition[]) {
		const handle = await tableIn(store, definition);
		tables.set(definition, handle.sql.table);
		store.reads.bind(definition.exposes!.name, { table: handle.sql.table, definition }, tables);
		const changes = new TableChanges(handle, staged);
		for (let n = 0; n < SESSIONS; n++) {
			if (definition === Sessions) {
				const [app, creator] = [n % 3 === 0 ? "club" : "family", `p${n % 50}`];
				changes.put({ id: `s${n}`, app, creator, private: n % 2 === 0, lastTouch: n, title: `t${n}` });
			} else if (n % 3 === 1) changes.put({ person: "p0", session: `s${n}` });
		}
	}
	await store.commit(staged, OPEN, context);
	for (let n = 0; n < 100; n++) {
		const value = { n };
		const address = { owner: "app.store", namespace: "chord", kind: "notes", key: `k${n}` };
		const base = { version: 1, fingerprint: "0000000000000000", value };
		await store.commit([createDocument(address, base, JSON.stringify(value))], OPEN, context);
	}
	return { store, tables };
}

/** µs per run of `run`: the median, min and max of the bursts' means. */
async function timed(run: () => Promise<unknown>): Promise<{ median: number; min: number; max: number }> {
	for (let n = 0; n < WARM; n++) await run();
	const means: number[] = [];
	for (let burst = 0; burst < BURSTS; burst++) {
		const start = performance.now();
		for (let n = 0; n < RUNS; n++) await run();
		means.push(((performance.now() - start) * 1000) / RUNS);
	}
	means.sort((a, b) => a - b);
	const round = (value: number) => Math.round(value * 100) / 100;
	return { median: round(means[means.length >> 1]!), min: round(means[0]!), max: round(means.at(-1)!) };
}

const { store, tables } = await seeded();
const plan = (q: ReturnType<typeof query>) => new ReadPlan(q, tables.get(q.table)!, {}, "rows", store.reads);
const all = (sql: string, params: readonly SqliteValue[]) =>
	store.read((executor) => executor.all(sql, ...params), context);
const simple = plan(
	query(Sessions)
		.where((s) => eq(s.app, "club"))
		.orderBy((s) => s.lastTouch, "desc"),
);
const sidebarQuery = query(Sessions)
	.where((s) =>
		and(
			gte(s.lastTouch, 100),
			or(
				and(eq(s.app, "club"), or(eq(s.private, false), eq(s.creator, "p0"))),
				exists(ShareColumns, { session: s.id }, (share) => eq(share.person, "p0")),
			),
		),
	)
	.orderBy((s) => s.lastTouch, "desc");
const sidebar = plan(sidebarQuery);
const counted = new ReadPlan(
	query(Sessions).where((s) => eq(s.app, "club")),
	tables.get(Sessions)!,
	{},
	"count",
	store.reads,
);
/** The seq before the 100 commits of one document each (the seeding commit's 13,334 rows are not read). */
const documentsFrom = store.lastSeq - 100;
/** The last of the first `rows` rows of `simple`'s order. */
const lastOf = async (rows: number) => {
	const page = simple.select({ limit: rows });
	return (await all(page.sql, page.params)).at(-1) as { readonly lastTouch: number; readonly id: string };
};
const [first, long] = [await lastOf(PAGE), await lastOf(1_000)];
/** The end of a window of the first page, and of one of 1,000 rows: their last rows' positions. */
const end = [first.lastTouch, first.id];
const longEnd = [long.lastTouch, long.id];
/** A row inside the first page (its 25th): what a written row the window follows pairs with. */
const written = await lastOf(25);

const cases: [string, () => Promise<unknown>][] = [
	[
		"first page, own condition",
		() => {
			const statement = simple.select({ limit: PAGE });
			return all(statement.sql, statement.params);
		},
	],
	[
		"first page, exists",
		() => {
			const statement = sidebar.select({ limit: PAGE });
			return all(statement.sql, statement.params);
		},
	],
	[
		"window run through its end, 51 rows",
		() => {
			const statement = simple.select({ through: end, limit: -1 });
			return all(statement.sql, statement.params);
		},
	],
	[
		"window run through its end, 1,000 rows",
		() => {
			const statement = simple.select({ through: longEnd, limit: -1 });
			return all(statement.sql, statement.params);
		},
	],
	[
		"a keyed lookup (paired, control)",
		() => {
			const statement = simple.paired({ through: end }, ["id"], [written.id]);
			return all(statement.sql, statement.params);
		},
	],
	[
		"more: rows behind the end",
		() => {
			const statement = simple.select({ after: end, limit: PAGE });
			return all(statement.sql, statement.params);
		},
	],
	[
		"count, own condition (control)",
		() => {
			const statement = counted.count();
			return all(statement.sql, statement.params);
		},
	],
	[
		"engine page of 100 records",
		() =>
			store.read(
				(executor) => listDocuments(executor, { owner: "app.store", namespace: "chord" }, "current", 0, 100),
				context,
			),
	],
	["outbox read of 100 commits", () => store.outbox!.read(documentsFrom, 100, context)],
];

const results: Record<string, { median: number; min: number; max: number }> = {};
for (const [name, run] of cases) results[name] = await timed(run);
console.log(JSON.stringify(results));
await store.close(context);
