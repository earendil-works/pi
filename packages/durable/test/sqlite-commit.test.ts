// SqliteStorage.commit() over its batch path (src/storage/sqlite/commit.ts): random batch calls compared against the
// memory reference storage (seeds 1, 3, 5; seeds 2, 4, 6 in sqlite-commit-reference.test.ts, split so that no one file
// is the suite's slowest), and the statement count of a call, which must not grow with its batches.

import type { JsonValue } from "@earendil-works/chord/json";
import type { SqliteDatabase, SqliteExecutor, SqliteValue } from "@earendil-works/chord/sqlite";
import { describe, expect, it } from "vitest";
import { idFromNumber } from "../src/ids.ts";
import { MemoryStorage } from "../src/storage/memory.ts";
import type { DocumentCreate, DocumentId, EntryId, StorageWrite } from "../src/types.ts";
import { ROOT_CONVERSATION_ID } from "../src/types.ts";
import { agreesWithReference, context, openDatabase, openStorage, openStorages } from "./sqlite-commit-support.ts";

describe("SqliteStorage batch commits against the memory reference", () => {
	for (const seed of [1, 3, 5]) {
		it(`agrees with MemoryStorage on random batch calls (seed ${seed})`, () => agreesWithReference(seed));
	}
});

/** A statement a transaction ran, with its parameters. */
type Ran = { readonly sql: string; readonly params: readonly SqliteValue[] };

/** `db` recording the statements its transactions run. */
function recordStatements(db: SqliteDatabase): { readonly db: SqliteDatabase; readonly ran: Ran[] } {
	const ran: Ran[] = [];
	const recorded = (executor: SqliteExecutor): SqliteExecutor => ({
		exec: (sql) => {
			ran.push({ sql, params: [] });
			return executor.exec(sql);
		},
		run: (sql, ...params) => {
			ran.push({ sql, params });
			return executor.run(sql, ...params);
		},
		runCounted: (sql, ...params) => {
			ran.push({ sql, params });
			return executor.runCounted(sql, ...params);
		},
		get: (sql, ...params) => {
			ran.push({ sql, params });
			return executor.get(sql, ...params);
		},
		all: (sql, ...params) => {
			ran.push({ sql, params });
			return executor.all(sql, ...params);
		},
	});
	return {
		db: {
			...recorded(db),
			transaction: (callback) => db.transaction((tx) => callback(recorded(tx))),
			close: () => db.close(),
		},
		ran,
	};
}

describe("SqliteStorage batch commit statements", () => {
	/**
	 * One call of `count` batches, each a document delta and an entry (as a Session turn writes), after a call that
	 * creates the documents: the statements of the second call, and the database.
	 */
	async function groupOf(count: number, data: JsonValue = 0) {
		const database = await openDatabase();
		const recording = recordStatements(database);
		const storage = await openStorage(recording.db);
		const setup: StorageWrite[] = [{ type: "conversation", value: { id: ROOT_CONVERSATION_ID } }];
		const documents: DocumentId[] = [];
		for (let index = 0; index < count; index++) {
			const id = await storage.mintId<DocumentId>();
			documents.push(id);
			setup.push({
				type: "document.create",
				record: { id, kind: "counter", scope: { kind: "session" }, key: String(id) },
				content: { kind: "base", version: 1, value: { n: 0 } },
			});
		}
		await storage.commit([setup], () => {}, context);
		const batches: StorageWrite[][] = [];
		for (const id of documents) {
			batches.push([
				{ type: "document.change", id, content: { kind: "delta", version: 1, ops: [["s", ["n"], 1]] } },
				{
					type: "entry",
					value: { id: await storage.mintId<EntryId>(), conversationId: ROOT_CONVERSATION_ID, kind: "note", data },
				},
			]);
		}
		const before = recording.ran.length;
		expect((await storage.commit(batches, () => {}, context)).stored).toBe(count);
		return { statements: recording.ran.slice(before), database };
	}

	it("runs the same eight statements for one batch and for a group of 150", async () => {
		// Metadata read, three check reads (IDs, documents, latest versions), three inserts, metadata write.
		expect((await groupOf(1)).statements).toHaveLength(8);
		const group = await groupOf(150);
		expect(group.statements).toHaveLength(8);
		// One SQL text per table whatever the group's size: prepared statements are reused.
		expect(group.statements.map((statement) => statement.sql)).toEqual(
			(await groupOf(3)).statements.map((statement) => statement.sql),
		);
	});

	it("splits the JSON array of small rows only by size: at most 512 Ki characters each", async () => {
		// 100 entries of 7,000 characters: under the large-row bound each, 700 K characters together.
		const { statements } = await groupOf(100, "x".repeat(7_000));
		const inserts = statements.filter((statement) => statement.sql.startsWith("INSERT INTO entries"));
		expect(inserts.map((statement) => statement.sql.includes("json_each"))).toEqual([true, true]);
		expect(inserts.every((statement) => (statement.params[0] as string).length <= 512 * 1024)).toBe(true);
		expect(statements).toHaveLength(9);
	});

	it("binds rows with much text column by column, 1, 2, 4 ... rows per statement within 100 parameters", async () => {
		// Records full of quotes, which a JSON array would escape a second time: 2 of 400,000 quotes, then 19 of 10,000.
		const quotes = '"'.repeat(400_000);
		const { statements, database } = await groupOf(2, quotes);
		const inserts = statements.filter((statement) => statement.sql.startsWith("INSERT INTO entries"));
		expect(inserts.map((statement) => statement.params.length)).toEqual([10]);
		const rows = await database.all<{ record: string }>("SELECT record FROM entries");
		expect(rows.map((row) => (JSON.parse(row.record) as { data: string }).data === quotes)).toEqual([true, true]);
		// 19 rows of 5 cells: 16 + 2 + 1, the largest power of two within 100 parameters first.
		const many = (await groupOf(19, '"'.repeat(10_000))).statements;
		const bound = many.filter((statement) => statement.sql.startsWith("INSERT INTO entries"));
		expect(bound.map((statement) => statement.params.length)).toEqual([80, 10, 5]);
	});

	it("reads and writes through indexes: no statement of a call scans a stored table", async () => {
		const database = await openDatabase();
		const recording = recordStatements(database);
		const storage = await openStorage(recording.db);
		const conversationId = ROOT_CONVERSATION_ID;
		const record = (id: DocumentId): DocumentCreate => ({
			id,
			kind: "plan",
			scope: { kind: "conversation", conversationId },
			history: "latest",
			fork: "current",
		});
		const first = await storage.mintId<DocumentId>();
		const second = await storage.mintId<DocumentId>();
		await storage.commit(
			[
				[{ type: "conversation", value: { id: conversationId } }],
				[
					{
						type: "document.create",
						record: record(first),
						content: { kind: "base", version: 1, value: { n: 0 } },
					},
				],
			],
			() => {},
			context,
		);
		const before = recording.ran.length;
		// Every read and write the batch path has: IDs, documents, versions, addresses, the upsert, revision drops.
		await storage.commit(
			[
				[{ type: "document.change", id: first, content: { kind: "delta", version: 1, ops: [["s", ["n"], 1]] } }],
				[
					{ type: "document.change", id: first, content: { kind: "base", version: 1, value: { n: 2 } } },
					{ type: "entry", value: { id: await storage.mintId<EntryId>(), conversationId, kind: "note" } },
				],
				[
					{ type: "document.retire", id: first },
					{ type: "document.create", record: record(second), content: { kind: "base", version: 1, value: {} } },
				],
			],
			() => {},
			context,
		);
		const batched = recording.ran.slice(before).filter((statement) => statement.sql.includes("json_each"));
		expect(batched.length).toBeGreaterThan(5);
		for (const { sql, params } of batched) {
			const plan = await database.all<{ detail: string }>(`EXPLAIN QUERY PLAN ${sql}`, ...params);
			const scans = plan.filter((row) => row.detail.startsWith("SCAN") && !row.detail.includes("VIRTUAL TABLE"));
			expect(scans, sql).toEqual([]);
		}
	});
});

describe("SqliteStorage batch commit regressions", () => {
	for (const order of ["creation first", "retirement first"] as const) {
		it(`refuses a third incarnation after a replacement in an earlier batch of the call (${order})`, async () => {
			// Review finding: retiring A after creating B in one batch must leave B the address's current incarnation.
			const outcomes = [];
			for (const storage of [new MemoryStorage(), await openStorage(await openDatabase())]) {
				openStorages.add(storage);
				const id = (n: number) => idFromNumber<DocumentId>(n);
				const at = (n: number): DocumentCreate => ({ id: id(n), kind: "slot", scope: { kind: "session" } });
				const create = (n: number): StorageWrite => ({
					type: "document.create",
					record: at(n),
					content: { kind: "base", version: 1, value: {} },
				});
				await storage.commit([[create(10)]], () => {}, context);
				const replace: StorageWrite[] = [create(11), { type: "document.retire", id: id(10) }];
				const result = await storage.commit(
					[order === "creation first" ? replace : replace.reverse(), [create(12)]],
					() => {},
					context,
				);
				outcomes.push({
					stored: result.stored,
					refused: result.kind === "refused" ? String(result.refused) : "undefined",
				});
			}
			expect(outcomes[1]).toEqual({
				stored: 1,
				refused: "Error: Document address already has a current incarnation",
			});
			expect(outcomes[1]).toEqual(outcomes[0]);
		});
	}
});
