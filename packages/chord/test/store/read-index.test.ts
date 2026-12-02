// The commit index (slice 15 §3): a commit skip-tests only the reads its writes can concern. A read is filed by the
// values its condition fixes on its own table (its bucket) and by the keys of its last result; any other read is a
// candidate of every write. The differential check: over random commits of 1 to 5,000 writes every read stays equal to
// a fresh run of its statement, and an index that leaves out its bucket lookups fails it.

import { DatabaseSync } from "node:sqlite";
import { setFlagsFromString } from "node:v8";
import { runInNewContext } from "node:vm";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Context } from "../../src/context/index.ts";
import { BACKGROUND_CONTEXT } from "../../src/context/index.ts";
import { int, str } from "../../src/contracts/index.ts";
import { NodeSqliteDatabase } from "../../src/sqlite/node.ts";
import { Batch } from "../../src/state/internal.ts";
import { sqliteBackend } from "../../src/store/backend.ts";
import { and, eq, inArray } from "../../src/store/expression.ts";
import { OpenQuery, type OpenRead } from "../../src/store/open-query.ts";
import { type Query, query } from "../../src/store/query.ts";
import { BETWEEN, Read, type ReadKind, type ReadRun } from "../../src/store/read.ts";
import { ReadIndex } from "../../src/store/read-index.ts";
import { identityOf, ReadPlan } from "../../src/store/read-plan.ts";
import { ReadRefresh } from "../../src/store/reads.ts";
import type { KeyedChange } from "../../src/store/skip.ts";
import type { StagedWrite } from "../../src/store/step.ts";
import type { ChordStore } from "../../src/store/store.ts";
import { openStore } from "../../src/store/store.ts";
import { defineTable } from "../../src/store/table.ts";
import { TableChanges } from "../../src/store/table-changes.ts";
import type { TableHandle } from "../../src/store/table-handle.ts";
import type { WindowRun } from "../../src/store/window.ts";
import { spliced, splicesOf } from "../../src/store/window-rows.ts";
import { expectCollected, holdNextCommit, memoryStore, metered, tableIn } from "../support.ts";
import {
	closeWorld,
	commit,
	opened,
	openRead,
	PERSONS,
	random,
	randomWrite,
	SessionColumns,
	Sessions,
	staleReads,
	Teams,
	type World,
} from "./read-world.ts";

// A session's entries: the table of the bench's case (a write to one session's row, reads of every other session).
const Entries = defineTable("entries", {
	version: 1,
	columns: { session: str(), id: int(), kind: str(), text: str() },
	key: ["session", "id"],
	indexes: { by_kind: ["kind", "id"] },
});

let store: ChordStore | undefined;
afterEach(async () => {
	await store?.close(BACKGROUND_CONTEXT);
	store = undefined;
	await closeWorld();
});

/** Opens `count` reads of `handle`'s table, the `index`th with `q(index)`, each loaded; their runs counted. */
async function openReads(handle: TableHandle, count: number, q: (index: number) => Query, what?: ReadKind) {
	const batch = new Batch(() => {}, undefined);
	const owner = {};
	const queries: OpenQuery[] = [];
	const opens: OpenRead[] = [];
	const runs: ReadRun[][] = [];
	for (let index = 0; index < count; index++) {
		const spec = { query: q(index), table: handle.sql.table, projection: {}, owner };
		const opened = new OpenQuery(
			{ store: store!, batch },
			spec,
			what?.kind === "count" ? "count" : "rows",
			{ rebound: () => {} },
			BACKGROUND_CONTEXT,
		);
		const adopted: ReadRun[] = [];
		const open = opened.read(what ?? { kind: "rows", range: { limit: 20 } }, {
			adopt: (run) => void adopted.push(run),
		});
		await open.load(BACKGROUND_CONTEXT);
		queries.push(opened);
		opens.push(open);
		runs.push(adopted);
	}
	return { queries, opens, runs, batch };
}

/** A context whose counters can be read. */
type Meter = Awaited<ReturnType<typeof metered>>;

/** Commits `write`'s writes to `handle`'s table with the refresh a transaction stages; resolves with its costs. */
async function costOf(handle: TableHandle, batch: Batch, meter: Meter, write: (changes: TableChanges) => void) {
	const { context } = meter;
	const before = meter.counts();
	const staged: StagedWrite[] = [];
	const changes = new TableChanges(handle, staged);
	write(changes);
	const refresh = new ReadRefresh(store!.reads, [handle.sql.table], () => changes.changes(), context);
	staged.push(refresh.write);
	await store!.commit(
		staged,
		{ admit: () => true, adopt: () => batch.commit(() => refresh.adopt(), context) },
		context,
	);
	const after = meter.counts();
	const of = (name: string): number => (after[name] ?? 0) - (before[name] ?? 0);
	return {
		runs: of("chord.query.runs"),
		probes: of("chord.query.probes"),
		skips: of("chord.query.skips"),
		statements: of("chord.store.statements"),
	};
}

describe("candidates", () => {
	it("a write to one session's row with 10,000 open reads of other sessions tests none of them", async () => {
		store = await memoryStore();
		const entries = await tableIn(store, Entries);
		const sessions = (index: number) => query(Entries).where((e) => eq(e.session, `s${index}`));
		const { batch, runs } = await openReads(entries, 10_000, sessions);
		const meter = await metered();
		// A new row of session 0: its read alone is a candidate; its probe finds the row and it runs.
		const write = (changes: TableChanges) => changes.put({ session: "s0", id: 1, kind: "note", text: "hi" });
		// The bucket fixes a key column: no row is read back. Statements: the commit's own, the put, the probe, the run.
		expect(await costOf(entries, batch, meter, write)).toEqual({ runs: 1, probes: 1, skips: 0, statements: 4 });
		expect(runs[0]!.at(-1)).toMatchObject({ kind: "rows", result: { rows: [{ id: 1 }] } });
		// Its update: the read holds the key, nobody else is asked.
		const update = (changes: TableChanges) => changes.update({ session: "s0", id: 1 }, { text: "hello" });
		expect(await costOf(entries, batch, meter, update)).toEqual({ runs: 1, probes: 0, skips: 0, statements: 3 });
	}, 60_000);

	it("a bucket on a column outside the key reads the written row back once per key, in the step", async () => {
		store = await memoryStore();
		const entries = await tableIn(store, Entries);
		const kinds = ["note", "task", "link"];
		const { batch, runs } = await openReads(entries, 3, (index) =>
			query(Entries).where((e) => eq(e.kind, kinds[index]!)),
		);
		const meter = await metered();
		// Two writes of one key: one lookup; only the tasks' read is a candidate. Statements: the commit's own, the two
		// writes, the lookup, the probe, the run.
		const write = (changes: TableChanges) => {
			changes.put({ session: "s0", id: 1, kind: "task", text: "a" });
			changes.update({ session: "s0", id: 1 }, { text: "b" });
		};
		expect(await costOf(entries, batch, meter, write)).toEqual({ runs: 1, probes: 1, skips: 0, statements: 6 });
		expect(runs.map((each) => each.length)).toEqual([1, 2, 1]);
		// It moves to the notes: the tasks' read held it before, the notes' read finds it after.
		const moved = (changes: TableChanges) => changes.update({ session: "s0", id: 1 }, { kind: "note" });
		expect(await costOf(entries, batch, meter, moved)).toEqual({ runs: 2, probes: 1, skips: 0, statements: 6 });
		expect(runs.map((each) => each.length)).toEqual([2, 3, 1]);
		// Deleted: no row after, no lookup; the notes' read held it.
		const deleted = (changes: TableChanges) => changes.delete({ session: "s0", id: 1 });
		expect(await costOf(entries, batch, meter, deleted)).toEqual({ runs: 1, probes: 0, skips: 0, statements: 3 });
	});

	it("a value filed by one read or several: candidates in the order filed, a closed one gone (hot-path pass)", async () => {
		// One read under a value is kept without a set (152 B), a second makes one: either way the step tests the reads
		// in the order they were filed, which is the order they run and adopt in.
		store = await memoryStore();
		const entries = await tableIn(store, Entries);
		const batch = new Batch(() => {}, undefined);
		const log: number[] = [];
		const open = async (index: number) => {
			const spec = {
				query: query(Entries).where((e) => eq(e.session, "s0")),
				table: entries.sql.table,
				projection: {},
				owner: {},
			};
			const opened = new OpenQuery(
				{ store: store!, batch },
				spec,
				"rows",
				{ rebound: () => {} },
				BACKGROUND_CONTEXT,
			);
			await opened
				.read({ kind: "rows", range: { limit: 20 } }, { adopt: () => void log.push(index) })
				.load(BACKGROUND_CONTEXT);
			return opened;
		};
		const meter = await metered();
		const put = (id: number) => (changes: TableChanges) => changes.put({ session: "s0", id, kind: "note", text: "" });
		const first = await open(0);
		log.length = 0;
		await costOf(entries, batch, meter, put(1));
		expect(log).toEqual([0]);
		const [second, third] = [await open(1), await open(2)];
		first.close();
		const fourth = await open(3);
		log.length = 0;
		// Filed under the bucket s0 in the order 1, 2, 3; the key (s0, 1) is kept by every one of them.
		await costOf(entries, batch, meter, (changes) => changes.update({ session: "s0", id: 1 }, { text: "x" }));
		expect(log).toEqual([1, 2, 3]);
		for (const each of [second, third, fourth]) each.close();
		log.length = 0;
		await costOf(entries, batch, meter, put(2));
		expect(log).toEqual([]);
	});

	it("a read run again stays where it was filed under the keys it keeps again", async () => {
		// Only the keys it no longer keeps lose it and only new ones gain it; under a key it keeps again the reads are
		// candidates in the order they came to keep it.
		store = await memoryStore();
		const entries = await tableIn(store, Entries);
		const batch = new Batch(() => {}, undefined);
		const log: string[] = [];
		const open = async (name: string, q: Query) => {
			const spec = { query: q, table: entries.sql.table, projection: {}, owner: {} };
			const opened = new OpenQuery(
				{ store: store!, batch },
				spec,
				"rows",
				{ rebound: () => {} },
				BACKGROUND_CONTEXT,
			);
			await opened
				.read({ kind: "rows", range: { limit: 20 } }, { adopt: () => void log.push(name) })
				.load(BACKGROUND_CONTEXT);
			return opened;
		};
		const meter = await metered();
		const row = { session: "s0", id: 1, kind: "note", text: "" };
		await costOf(entries, batch, meter, (changes) => changes.put(row));
		const notes = await open(
			"notes",
			query(Entries).where((e) => eq(e.kind, "note")),
		);
		const session = await open(
			"session",
			query(Entries).where((e) => eq(e.session, "s0")),
		);
		const edit = (changes: TableChanges) => changes.update({ session: "s0", id: 1 }, { text: "x" });
		log.length = 0;
		await costOf(entries, batch, meter, edit);
		expect(log).toEqual(["notes", "session"]);
		// Another note: the notes' read alone runs, and stays before the session's read under (s0, 1).
		await costOf(entries, batch, meter, (changes) => changes.put({ ...row, session: "s1" }));
		log.length = 0;
		await costOf(entries, batch, meter, edit);
		expect(log).toEqual(["notes", "session"]);
		notes.close();
		session.close();
	});

	it("a run that keeps the keys it kept files none of them again (ERNDL-1176, step 4: issue test 8)", async () => {
		// Two reads keep the same 500 keys: before, a read moved itself behind the other under each key it kept again, at
		// its run and at its adoption (a removal and an insertion per key: 6,000 changes for this commit); now only keys
		// that come or go change.
		store = await memoryStore();
		const entries = await tableIn(store, Entries);
		const meter = await metered();
		await costOf(entries, new Batch(() => {}, undefined), meter, (changes) => {
			for (let id = 0; id < 500; id++) changes.put({ session: "s0", id, kind: "note", text: "" });
		});
		const { batch, runs } = await openReads(
			entries,
			2,
			(index) =>
				index === 0
					? query(Entries).where((e) => eq(e.session, "s0"))
					: query(Entries).where((e) => eq(e.kind, "note")),
			{ kind: "rows", range: { limit: 1_000 } },
		);
		// Changes of the sets of reads filed under a key: counted while the commit runs.
		let filedWrites = 0;
		const { add, delete: remove, has } = Set.prototype;
		Set.prototype.add = function (this: Set<unknown>, value: unknown) {
			if (value instanceof Read && !has.call(this, value)) filedWrites++;
			return add.call(this, value);
		};
		Set.prototype.delete = function (this: Set<unknown>, value: unknown) {
			if (value instanceof Read && has.call(this, value)) filedWrites++;
			return remove.call(this, value);
		};
		try {
			// The text is mapped by both: both run, each keeps its 500 keys.
			const edit = (changes: TableChanges) => changes.update({ session: "s0", id: 7 }, { text: "x" });
			expect(await costOf(entries, batch, meter, edit)).toMatchObject({ runs: 2 });
		} finally {
			Set.prototype.add = add;
			Set.prototype.delete = remove;
		}
		expect(runs.map((each) => each.length)).toEqual([2, 2]);
		expect(filedWrites).toBe(0);
	});

	it("candidates under keys many reads keep cost no ordering work (ERNDL-1176, step 4 review, Opus S1)", async () => {
		// 100 reads keep the same 500 keys; 500 keyed updates of a column none of them reads: each read is a candidate
		// and skips without a probe. The reads are candidates in the order they came to keep a key: no copy, no sort.
		store = await memoryStore();
		const entries = await tableIn(store, Entries);
		const meter = await metered();
		await costOf(entries, new Batch(() => {}, undefined), meter, (changes) => {
			for (let id = 0; id < 500; id++) changes.put({ session: "s0", id, kind: "note", text: "" });
		});
		const batch = new Batch(() => {}, undefined);
		const queries: OpenQuery[] = [];
		for (let index = 0; index < 100; index++) {
			const spec = {
				query: query(Entries).where((e) => eq(e.session, "s0")),
				table: entries.sql.table,
				projection: { reads: ["session", "id", "kind"] },
				owner: {},
			};
			const opened = new OpenQuery({ store, batch }, spec, "rows", { rebound: () => {} }, BACKGROUND_CONTEXT);
			await opened.read({ kind: "rows", range: { limit: 1_000 } }, { adopt: () => {} }).load(BACKGROUND_CONTEXT);
			queries.push(opened);
		}
		let sorts = 0;
		const { sort } = Array.prototype;
		Array.prototype.sort = function <T>(this: T[], compare?: (a: T, b: T) => number) {
			sorts++;
			return sort.call(this, compare) as T[];
		};
		try {
			const edits = (changes: TableChanges) => {
				for (let id = 0; id < 500; id++) changes.update({ session: "s0", id }, { text: "x" });
			};
			expect(await costOf(entries, batch, meter, edits)).toMatchObject({ runs: 0, probes: 0, skips: 100 });
		} finally {
			Array.prototype.sort = sort;
		}
		expect(sorts).toBe(0);
		for (const opened of queries) opened.close();
	});

	it("an `in` files a read once per value, up to 32 combinations; a column past that is left out of its bucket", async () => {
		store = await memoryStore();
		const entries = await tableIn(store, Entries);
		const many = Array.from({ length: 33 }, (_, index) => `k${index}`);
		const shapes = [
			query(Entries).where((e) => inArray(e.session, ["s1", "s2"])),
			// 2 × 33 combinations: `kind` is left out, the read is filed by its sessions alone.
			query(Entries).where((e) => and(inArray(e.session, ["s3", "s4"]), inArray(e.kind, many))),
			// Nothing left: unindexed, a candidate of every write.
			query(Entries).where((e) => inArray(e.kind, many)),
		];
		const { batch } = await openReads(entries, shapes.length, (index) => shapes[index]!);
		const meter = await metered();
		const put = (session: string) => (changes: TableChanges) =>
			changes.put({ session, id: 1, kind: "other", text: "" });
		// s2: the first read's probe finds the row; the unindexed one's misses (`other` is none of its kinds).
		expect(await costOf(entries, batch, meter, put("s2"))).toMatchObject({ runs: 1, probes: 2, skips: 1 });
		// s4: the second read is a candidate by its sessions, the third as always; both probes miss.
		expect(await costOf(entries, batch, meter, put("s4"))).toMatchObject({ runs: 0, probes: 2, skips: 2 });
		// s9: the third read alone.
		expect(await costOf(entries, batch, meter, put("s9"))).toMatchObject({ runs: 0, probes: 1, skips: 1 });
	});

	it("an empty `in` is filed under no bucket: closing one leaves another read's bucket alone (review round 1, Astra 1)", async () => {
		store = await memoryStore();
		const entries = await tableIn(store, Entries);
		const of = (sessions: string[]) => () => query(Entries).where((e) => inArray(e.session, sessions));
		const [a, b] = [await openReads(entries, 1, of([])), await openReads(entries, 1, of([]))];
		a.queries[0]!.close();
		const c = await openReads(entries, 1, of(["s1"]));
		b.queries[0]!.close();
		await costOf(entries, c.batch, await metered(), (changes) =>
			changes.put({ session: "s1", id: 1, kind: "note", text: "" }),
		);
		expect(c.runs[0]!.at(-1)).toMatchObject({ kind: "rows", result: { rows: [{ id: 1 }] } });
	});

	it("files a data condition's strings as SQLite binds them (review round 1, Astra 2)", async () => {
		// A node's operands are checked, not normalized: a lone surrogate is U+FFFD once bound, and so in the row.
		const meter = await metered();
		const w = await opened(meter.context, []);
		const node = { eq: ["creator", "\uD800"] } as const;
		const shape = { name: "lone", query: query(Sessions).whereNode(SessionColumns, node), table: Sessions };
		await openRead(w, { ...shape, what: { kind: "rows", range: { limit: 5 } } }, meter.context);
		const row = { id: "s1", app: "club", creator: "\uD800", private: false, state: "idle", lastTouch: 1, title: "" };
		await commit(w, meter.context, (changes) => changes(Sessions).put(row));
		expect(await staleReads(w, meter.context)).toEqual([]);
		expect(w.reads[0]!.latest).toMatchObject({ kind: "rows", result: { rows: [{ id: "s1" }] } });
	});

	it("a count, a read without an equality, and a bulk write: candidates of every write", async () => {
		store = await memoryStore();
		const entries = await tableIn(store, Entries);
		const count = await openReads(entries, 1, () => query(Entries).where((e) => eq(e.session, "s1")), {
			kind: "count",
		});
		const all = await openReads(entries, 1, () => query(Entries));
		const mine = await openReads(entries, 1, () => query(Entries).where((e) => eq(e.session, "s1")));
		const meter = await metered();
		// A row of another session: the count keeps no keys and runs, the read of everything probes and runs.
		const put = (changes: TableChanges) => changes.put({ session: "s2", id: 1, kind: "note", text: "" });
		expect(await costOf(entries, count.batch, meter, put)).toMatchObject({ runs: 2, skips: 0 });
		expect([all.runs[0]!.length, mine.runs[0]!.length]).toEqual([2, 1]);
		// A bulk write names no rows: every read of the table is tested, s1's too (an `updateWhere` of `text` changes no
		// count; the reads of rows map it and run).
		expect(mine.runs[0]).toHaveLength(1);
		const bulk = (changes: TableChanges) =>
			changes.updateWhere((e: typeof Entries.refs) => eq(e.kind as never, "note"), { text: "x" });
		expect(await costOf(entries, count.batch, meter, bulk)).toMatchObject({ runs: 2, skips: 1 });
		expect(mine.runs[0]).toHaveLength(2);
	});

	it("a read without a result is a candidate of every write until it has one", async () => {
		store = await memoryStore();
		const entries = await tableIn(store, Entries);
		const batch = new Batch(() => {}, undefined);
		const spec = {
			query: query(Entries).where((e) => eq(e.session, "s1")),
			table: entries.sql.table,
			projection: {},
			owner: {},
		};
		const opened = new OpenQuery({ store, batch }, spec, "rows", { rebound: () => {} }, BACKGROUND_CONTEXT);
		const runs: ReadRun[] = [];
		// Registered, not loaded: a commit of another session's row runs it.
		opened.read({ kind: "rows", range: { limit: 5 } }, { adopt: (run) => void runs.push(run) });
		const meter = await metered();
		const put = (id: number) => (changes: TableChanges) => changes.put({ session: "s2", id, kind: "note", text: "" });
		expect(await costOf(entries, batch, meter, put(1))).toMatchObject({ runs: 1, probes: 0, skips: 0 });
		// With a result, the next one leaves it out.
		expect(await costOf(entries, batch, meter, put(2))).toMatchObject({ runs: 0, probes: 0, skips: 0 });
		expect(runs).toHaveLength(1);
		opened.close();
	});

	it("a closed read leaves no entry: no commit tests it, and it is collected", async () => {
		store = await memoryStore();
		const entries = await tableIn(store, Entries);
		const { queries, opens, batch } = await openReads(entries, 1, () =>
			query(Entries).where((e) => eq(e.kind, "note")),
		);
		const meter = await metered();
		const put = (id: number) => (changes: TableChanges) => changes.put({ session: "s1", id, kind: "note", text: "" });
		await costOf(entries, batch, meter, put(1));
		const read = new WeakRef(opens[0]!.read!);
		queries[0]!.close();
		expect(store.reads.on(entries.sql.table)).toBeUndefined();
		// The commit's own statement and the put.
		expect(await costOf(entries, batch, meter, put(2))).toMatchObject({
			runs: 0,
			probes: 0,
			skips: 0,
			statements: 2,
		});
		queries.length = 0;
		opens.length = 0;
		await expectCollected(read);
	});
});

/** Commit sizes of the differential check: mostly a few writes, now and then an import's. */
const SIZES = [1, 1, 2, 3, 5, 20, 200, 1000, 5000];

/**
 * Runs `steps` random commits of 1 to 5,000 writes over `w`, re-opening "created by" for another person now and then
 * (a list whose arguments changed); resolves with the stale reads found after each commit.
 */
async function differential(w: World, seed: number, steps: number, context: Context): Promise<string[]> {
	const r = random(seed);
	let clock = 6000;
	const stale: string[] = [];
	// Reads opened and closed in turn over one bucket shape, an empty `in` among them (review round 1, Astra 1).
	let turned: World["reads"][number][] = [];
	const close = (read: World["reads"][number]): void => {
		read.query.close();
		w.reads.splice(w.reads.indexOf(read), 1);
	};
	const idle = (name: string, creators: string[], step: number) => ({
		name: `${name} (${step})`,
		query: query(Sessions)
			.where((s) => and(eq(s.state, "idle"), inArray(s.creator, creators)))
			.orderBy((s) => s.lastTouch, "desc"),
		table: Sessions,
		what: { kind: "rows", range: { limit: 3 } } as const,
	});
	for (let step = 0; step < steps; step++) {
		const size = r.pick(SIZES);
		await commit(w, context, (changes) => {
			for (let index = 0; index < size; index++) randomWrite(r, changes, clock++);
		});
		if (step % 5 === 4) {
			const person = r.pick(PERSONS);
			const reopened = query(Sessions)
				.where((s) => and(eq(s.app, "club"), eq(s.creator, person)))
				.orderBy((s) => s.lastTouch, "desc");
			await openRead(
				w,
				{
					name: `created by ${person} (${step})`,
					query: reopened,
					table: Sessions,
					what: { kind: "rows", range: { limit: 3 } },
				},
				context,
			);
			const empty = await openRead(w, idle("idle of nobody", [], step), context);
			const [previous, previousEmpty] = turned;
			if (previous !== undefined) close(previous);
			const some = await openRead(w, idle("idle", [r.pick(PERSONS)], step), context);
			if (previousEmpty !== undefined) close(previousEmpty);
			turned = [some, empty];
		}
		for (const name of await staleReads(w, context)) stale.push(`step ${step}: ${name}`);
	}
	return stale;
}

describe("the differential check", () => {
	for (const seed of [11, 12, 13, 14]) {
		it(`every read stays equal to a fresh run over commits of 1 to 5,000 writes (seed ${seed})`, async () => {
			const meter = await metered();
			const w = await opened(meter.context);
			expect(await differential(w, seed, 40, meter.context)).toEqual([]);
			const counts = meter.counts();
			expect(counts["chord.query.skips"]).toBeGreaterThan(100);
			expect(counts["chord.query.runs"]).toBeGreaterThan(100);
		}, 60_000);
	}

	it("fails for an index that leaves out its bucket lookups (the mutation check)", async () => {
		// The mutant keeps only the writes whose key a read held: a row entering a read's result goes unseen.
		const candidates = ReadIndex.prototype.candidates;
		vi.spyOn(ReadIndex.prototype, "candidates").mockImplementation(async function (
			this: ReadIndex,
			table: string,
			changes: readonly KeyedChange[],
			step,
			into: Map<Read, KeyedChange[]>,
		) {
			const before = new Set(into.keys());
			const unindexed = await candidates.call(this, table, changes, step, into);
			for (const [read, its] of into) {
				if (before.has(read)) continue;
				const kept = read.kept() ?? [];
				const key = read.plan.query.table.key;
				const held = its.filter((change) =>
					kept.some((keys) => keys.has(identityOf(key.map((name) => change.key[name]!)))),
				);
				if (held.length === 0) into.delete(read);
				else into.set(read, held);
			}
			return unindexed;
		});
		try {
			const meter = await metered();
			const w = await opened(meter.context);
			expect((await differential(w, 11, 40, meter.context)).length).toBeGreaterThan(0);
		} finally {
			vi.restoreAllMocks();
		}
	}, 60_000);
});

describe("composite keys, compared by the base's identity (hot-path review)", () => {
	// astra2, 59f96e2fb: keys of several columns compared as paths of maps were the base's identity no more.
	for (const indexed of [false, true]) {
		it(`a delete removes a composite-key row on a backend returning integers as bigints, indexed ${indexed}`, async () => {
			const sqlite = new DatabaseSync(":memory:");
			const prepare = sqlite.prepare.bind(sqlite);
			sqlite.prepare = (sql: string) => {
				const statement = prepare(sql);
				if (sql.startsWith("SELECT ") && sql.includes('FROM "app.store:points"')) statement.setReadBigInts(true);
				return statement;
			};
			const store = (await openStore(
				sqliteBackend(new NodeSqliteDatabase(sqlite)),
				BACKGROUND_CONTEXT,
			)) as ChordStore;
			const Points = defineTable("points", {
				version: 1,
				columns: { session: str(), id: int(), title: str() },
				key: ["session", "id"],
			});
			const handle = await tableIn(store, Points);
			const w = {
				store,
				handles: { points: handle },
				reads: [],
				batch: new Batch(() => {}, undefined),
			} as never as World;
			try {
				const q = indexed ? query(Points).where((t) => eq(t.session, "room")) : query(Points);
				const what = { kind: "rows", range: { limit: 20 } } as const;
				const read = await openRead(w, { name: "open", query: q, table: Points, what }, BACKGROUND_CONTEXT);
				await commit(w, BACKGROUND_CONTEXT, (changes) =>
					changes(Points).put({ session: "room", id: 17, title: "point" }),
				);
				await commit(w, BACKGROUND_CONTEXT, (changes) => changes(Points).delete({ session: "room", id: 17 }));
				const fresh = await store.read(
					(executor) => read.open.read!.fetch(executor, BACKGROUND_CONTEXT, BETWEEN),
					BACKGROUND_CONTEXT,
				);
				expect(fresh).toMatchObject({ kind: "rows", result: { rows: [] } });
				expect(read.latest).toMatchObject({ kind: "rows", result: { rows: [] } });
			} finally {
				for (const read of w.reads) read.query.close();
				await store.close(BACKGROUND_CONTEXT);
			}
		});
	}

	it("a read's kept keys count its fetched keys, not their first columns", async () => {
		const w = await opened(BACKGROUND_CONTEXT, []);
		await commit(w, BACKGROUND_CONTEXT, (changes) => {
			changes(Teams).put({ team: "a", session: "1" });
			changes(Teams).put({ team: "a", session: "2" });
		});
		const what = { kind: "rows", range: { limit: 20 } } as const;
		await openRead(w, { name: "teams", query: query(Teams), table: Teams, what }, BACKGROUND_CONTEXT);
		const read = w.store.reads.on(w.handles.teams.sql.table)?.values().next().value;
		expect([...(read?.kept()?.[0]?.keys() ?? [])].length).toBe(2);
	});

	it("six more integer columns in a composite key do not quadruple a filed read's retained memory", async () => {
		const count = 12_000;
		const bytes = async (width: number): Promise<number> => {
			const key = Array.from({ length: width }, (_, at) => `c${at}`);
			const columns = { ...Object.fromEntries(key.map((name) => [name, int()])), active: str() };
			const definition = defineTable("record", { version: 1, columns, key: key as never });
			const q = query(definition).where((t) => eq((t as never as { active: never }).active, "yes" as never));
			const plan = new ReadPlan(q as never, "record", {}, "rows", new Map());
			const rows = Array.from({ length: count }, (_, at) =>
				Object.fromEntries([...key.map((name) => [name, at]), ["active", "yes"]]),
			);
			const measured: number[] = [];
			for (let round = 0; round < 3; round++) {
				const index = new ReadIndex();
				const read = new Read(plan, { kind: "rows", range: { limit: count } }, { adopt() {} }, 0);
				// A run over the rows as the backend returns them.
				const run = await read.fetch(
					{ all: async () => rows as never, get: async () => undefined },
					BACKGROUND_CONTEXT,
					BETWEEN,
				);
				const before = heapNow();
				index.add(read);
				read.adopt(run);
				measured.push((heapNow() - before) / count);
				index.delete(read);
			}
			return measured.sort((a, b) => a - b)[1]!;
		};
		expect((await bytes(8)) / (await bytes(2))).toBeLessThan(4);
	});
});

/** The heap in use after collections, at once (no turn of the event loop: what is measured stays reachable). */
function heapNow(): number {
	for (let round = 0; round < 3; round++) gcNow();
	return process.memoryUsage().heapUsed;
}

setFlagsFromString("--expose-gc");
const gcNow = runInNewContext("gc") as () => void;

describe("a list window's keys (D61)", () => {
	const Items = defineTable("items", {
		version: 1,
		columns: { id: int(), kind: str(), at: int() },
		key: ["id"],
		indexes: { by_kind: ["kind", "at"] },
	});
	type Row = { readonly id: number; readonly kind: string; readonly at: number };
	const row = (id: number): Row => ({ id, kind: "a", at: id });

	/** A window read of kind "a" filed in an index of its own, adopted at rows 3, 2, 1. */
	async function filedWindow() {
		store = await memoryStore();
		const { table } = (await tableIn(store, Items)).sql;
		const q = query(Items)
			.where((i) => eq(i.kind, "a"))
			.orderBy((i) => i.at, "desc");
		const plan = new ReadPlan(q, table, {}, "rows", store.reads);
		const read = new Read(
			plan,
			{ kind: "window", pages: { kind: "pages", first: 10 }, from: { kind: "first", asked: 0 } },
			{ adopt() {} },
			0,
		);
		const index = new ReadIndex();
		index.add(read);
		/** A reader whose runs return `rows`. */
		const reader = (rows: readonly Row[]) => ({ all: async () => rows as never, get: async () => undefined });
		read.adopt(await read.fetch(reader([row(3), row(2), row(1)]), BACKGROUND_CONTEXT, BETWEEN));
		/** The window's run that takes `out` out of `base` and puts `rows` in. */
		const splicing = (base: readonly Row[], out: number[], rows: number[]): WindowRun => {
			const leaving = base.filter((each) => out.includes(each.id));
			const splices = splicesOf(plan, base, leaving, new Map(rows.map((id) => [id, row(id)])));
			return {
				kind: "window",
				rows: spliced(base, splices, (at) => splices[at]!.inserted),
				state: { end: undefined, mores: 0 },
				change: { kind: "spliced", base, splices },
			};
		};
		/** The keys of `ids` a deletion finds the window filed under. */
		const filed = async (...ids: number[]): Promise<number[]> => {
			const found: number[] = [];
			for (const id of ids) {
				const into = new Map();
				const change: KeyedChange = { table, kind: "delete", key: { id }, assigned: undefined };
				await index.candidates(table, [change], { get: async () => undefined } as never, into);
				if (into.has(read)) found.push(id);
			}
			return found;
		};
		return { read, index, reader, splicing, filed };
	}

	it("are filed by the keys its splices put in and unfiled by those they took out, a dropped group's too", async () => {
		const { read, index, splicing, filed } = await filedWindow();
		expect(await filed(1, 2, 3, 4)).toEqual([1, 2, 3]);
		const step = {} as never;
		const first = splicing([row(3), row(2), row(1)], [2], [4]);
		read.ran(step, first);
		// A group's run not adopted yet: its rows' keys are filed, and the adopted ones stay.
		expect(await filed(1, 2, 3, 4)).toEqual([1, 2, 3, 4]);
		read.adopt(first);
		expect(await filed(1, 2, 3, 4)).toEqual([1, 3, 4]);
		const dropped = splicing(first.rows as Row[], [], [5]);
		read.ran({} as never, dropped);
		expect(await filed(5)).toEqual([5]);
		read.discard(dropped);
		expect(await filed(1, 3, 4, 5)).toEqual([1, 3, 4]);
		// A run of another backend transaction drops a stale group's run, and its keys.
		read.ran({} as never, splicing(first.rows as Row[], [], [6]));
		read.ran({} as never, splicing(first.rows as Row[], [], [7]));
		expect(await filed(6, 7)).toEqual([7]);
		index.delete(read);
		expect(await filed(1, 3, 4, 7)).toEqual([]);
	});

	// Round 7 (Opus M1, Fable M1, Astra M1): a group's spliced step took key 2 out, its later step ran the window whole;
	// adopting the splice changed the adopted rows in place, so no view the index walked showed 2 gone: it stayed filed,
	// also after the read was deleted (the dead read retained, and a candidate of every later write of 2).
	it("unfile a key a group's spliced step took out when a later step of the group ran the window whole", async () => {
		const { read, index, reader, splicing, filed } = await filedWindow();
		const step = {} as never;
		const first = splicing([row(3), row(2), row(1)], [2], []);
		read.ran(step, first);
		const second = await read.fetch(reader([row(3), row(1)]), BACKGROUND_CONTEXT, {
			kind: "step",
			transaction: step,
		});
		read.ran(step, second);
		read.adopt(first);
		read.adopt(second);
		expect(await filed(1, 2, 3)).toEqual([1, 3]);
		index.delete(read);
		expect(await filed(1, 2, 3)).toEqual([]);
	});

	it("unfile it too when a failed step comes between and the group heals through a whole run", async () => {
		const { read, index, reader, splicing, filed } = await filedWindow();
		const step = {} as never;
		const first = splicing([row(3), row(2), row(1)], [2], []);
		read.ran(step, first);
		const failed = { kind: "failed", error: new Error("step 2") } as const;
		read.ran(step, failed);
		const third = await read.fetch(reader([row(3), row(1)]), BACKGROUND_CONTEXT, { kind: "step", transaction: step });
		read.ran(step, third);
		read.adopt(first);
		read.adopt(failed);
		read.adopt(third);
		expect(await filed(1, 2, 3)).toEqual([1, 3]);
		index.delete(read);
		expect(await filed(1, 2, 3)).toEqual([]);
	});

	it("keep a key a group's spliced step took out while a later step's whole run still holds it", async () => {
		const { read, splicing, reader, filed } = await filedWindow();
		const step = {} as never;
		const first = splicing([row(3), row(2), row(1)], [2], []);
		read.ran(step, first);
		// The later step put row 2 back: its whole run holds it.
		const second = await read.fetch(reader([row(3), row(2), row(1)]), BACKGROUND_CONTEXT, {
			kind: "step",
			transaction: step,
		});
		read.ran(step, second);
		read.adopt(first);
		expect(await filed(2)).toEqual([2]);
		read.adopt(second);
		expect(await filed(1, 2, 3)).toEqual([1, 2, 3]);
	});

	/** A store with the items table (rows 1 to 5 of kind "a") and another table, and commits with their reads' refresh. */
	async function committing() {
		store = await memoryStore();
		const s = store;
		const items = await tableIn(s, Items);
		const other = await tableIn(s, defineTable("other", { version: 1, columns: { id: int() }, key: ["id"] }));
		const batch = new Batch(() => {}, undefined);
		const meter = await metered();
		const commitOf = (handle: TableHandle, write: (changes: TableChanges) => void): Promise<number> => {
			const staged: StagedWrite[] = [];
			const changes = new TableChanges(handle, staged);
			write(changes);
			const refresh = new ReadRefresh(s.reads, [handle.sql.table], () => changes.changes(), meter.context);
			staged.push(refresh.write);
			const fence = { admit: () => true, adopt: () => batch.commit(() => refresh.adopt(), meter.context) };
			return s.commit(staged, fence, meter.context);
		};
		await commitOf(items, (c) => {
			for (let id = 1; id <= 5; id++) c.put({ id, kind: "a", at: id });
		});
		/** An open query of the items of `kind`, newest first. */
		const opened = (kind: string) => {
			const spec = {
				query: query(Items)
					.where((i) => eq(i.kind, kind))
					.orderBy((i) => i.at, "desc"),
				table: items.sql.table,
				projection: {},
				owner: {},
			};
			return new OpenQuery({ store: s, batch }, spec, "rows", { rebound: () => {} }, BACKGROUND_CONTEXT);
		};
		/** Runs `writes` as one commit group: queued behind a held commit of the other table. */
		const grouped = async (...writes: ((changes: TableChanges) => void)[]): Promise<void> => {
			const hold = holdNextCommit(s);
			const running = commitOf(other, (c) => c.put({ id: 1 }));
			await hold.entered;
			const queued = writes.map((write) => commitOf(items, write));
			hold.release();
			await Promise.all([running, ...queued]);
		};
		return { s, items, meter, commitOf, opened, grouped };
	}

	// Round 7 (Opus M1, through the store): the same group as real commits, a keyed delete then a bulk write; once the
	// window's query closed, a later delete of the row still tested the dead read, and its Read was never collected.
	for (const second of ["a bulk write", "a keyed delete"] as const) {
		it(`leave no key of a closed window filed after a group of a followed delete and ${second}`, async () => {
			const { s, items, meter, commitOf, opened, grouped } = await committing();
			// A plain read of the table keeps the table's index alive after the window closes.
			const keeper = opened("b");
			await keeper.read({ kind: "rows", range: { limit: 10 } }, { adopt: () => {} }).load(BACKGROUND_CONTEXT);
			const query = opened("a");
			const window = query.read(
				{ kind: "window", pages: { kind: "pages", first: 10 }, from: { kind: "first", asked: 0 } },
				{ adopt: () => {} },
			);
			await window.load(BACKGROUND_CONTEXT);
			await grouped(
				(c) => c.delete({ id: 2 }),
				second === "a bulk write"
					? (c) => c.deleteWhere((i: typeof Items.refs) => eq(i.kind as never, "none"))
					: (c) => c.delete({ id: 4 }),
			);
			const read = new WeakRef([...s.reads.on(items.sql.table)!].find((each) => each.window !== undefined)!);
			query.close();
			const before = meter.counts()["chord.query.skips"] ?? 0;
			await commitOf(items, (c) => c.delete({ id: 2 }));
			expect((meter.counts()["chord.query.skips"] ?? 0) - before).toBe(0);
			await expectCollected(read);
			keeper.close();
		});
	}

	// Round 7 (Opus S1): no test filed the keys a group's later step put in (a no-op of that `keysEntered` passed every
	// suite); a row put by the second commit of a group and deleted by the third stayed in the window.
	it("file the keys a group's later step put in for the steps after it", async () => {
		const { opened, grouped } = await committing();
		const query = opened("a");
		let shown: unknown[] = [];
		const sink = {
			adopt: (run: ReadRun) => {
				if (run.kind === "window") shown = run.rows.map((row) => row.id);
			},
		};
		await query
			.read({ kind: "window", pages: { kind: "pages", first: 10 }, from: { kind: "first", asked: 0 } }, sink)
			.load(BACKGROUND_CONTEXT);
		await grouped(
			(c) => c.put({ id: 10, kind: "a", at: 10 }),
			(c) => c.put({ id: 11, kind: "a", at: 11 }),
			(c) => c.delete({ id: 11 }),
		);
		expect(shown).toEqual([10, 5, 4, 3, 2, 1]);
		query.close();
	});
});
