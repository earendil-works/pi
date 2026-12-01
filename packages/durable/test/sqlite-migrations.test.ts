import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import { afterEach, describe, expect, it } from "vitest";
import { idFromNumber } from "../src/ids.ts";
import {
	applySqliteMigrations,
	CURRENT_SQLITE_SCHEMA_VERSION,
	SQLITE_MIGRATIONS,
	type SqliteMigration,
} from "../src/storage/sqlite/index.ts";
import { applySqliteMigrationsForSchema, createSqliteMigrations } from "../src/storage/sqlite/migrations.ts";
import { openNodeSqliteDatabase, openNodeSqliteStorage } from "../src/storage/sqlite/node.ts";
import { createSqliteSchema } from "../src/storage/sqlite/schema.ts";
import { commitWrites } from "../src/testing/commit-writes.ts";
import { type EntryId, ROOT_CONVERSATION_ID } from "../src/types.ts";

const directories = new Set<string>();

async function databasePath(): Promise<string> {
	const directory = await mkdtemp(join(tmpdir(), "pi-durable-migrations-"));
	directories.add(directory);
	return join(directory, "storage.sqlite");
}

afterEach(async () => {
	for (const directory of directories) await rm(directory, { recursive: true, force: true });
	directories.clear();
});

describe("durable SQLite migrations", () => {
	it("creates the current schema and can be applied repeatedly", async () => {
		const database = await openNodeSqliteDatabase(await databasePath());
		try {
			await applySqliteMigrations(database);
			await applySqliteMigrations(database);
			expect(await database.get("SELECT version FROM durable_schema WHERE singleton = 1")).toEqual({
				version: CURRENT_SQLITE_SCHEMA_VERSION,
			});
			expect(await database.get("SELECT next_id, next_seq FROM durable_metadata WHERE singleton = 1")).toEqual({
				next_id: "2",
				next_seq: 1,
			});
		} finally {
			await database.close();
		}
	});

	it("migrates a version 1 database to store sleeping tasks, keeping its tasks and indexes", async () => {
		const path = await databasePath();
		const database = await openNodeSqliteDatabase(path);
		await applySqliteMigrations(database, SQLITE_MIGRATIONS.slice(0, 1));
		const waiting = {
			id: 5,
			conversationId: 1,
			kind: "test.task",
			version: 1,
			input: null,
			background: false,
			abortRequested: false,
			state: { status: "waiting", checkpoint: { phase: "run" }, on: [], policy: "allSettled" },
		};
		await database.run(
			`INSERT INTO tasks (id, conversation_id, kind, status, abort_requested, background, record) VALUES (5, 1, '"test.task"', 'waiting', 0, 0, ?)`,
			JSON.stringify(waiting),
		);
		await expect(
			database.run(
				`INSERT INTO tasks (id, conversation_id, kind, status, abort_requested, background, record) VALUES (6, 1, '"test.task"', 'sleeping', 0, 0, '{}')`,
			),
		).rejects.toThrow();
		await database.close();

		const storage = await openNodeSqliteStorage(path);
		await storage.close(BACKGROUND_CONTEXT);
		const migrated = await openNodeSqliteDatabase(path);
		try {
			expect(await migrated.get("SELECT version FROM durable_schema WHERE singleton = 1")).toEqual({
				version: CURRENT_SQLITE_SCHEMA_VERSION,
			});
			expect(await migrated.get("SELECT kind, status, record FROM tasks WHERE id = 5")).toEqual({
				kind: "test.task",
				status: "waiting",
				record: JSON.stringify(waiting),
			});
			await migrated.run(
				"INSERT INTO tasks (id, conversation_id, kind, status, abort_requested, background, record) VALUES (6, 1, 'test.task', 'sleeping', 0, 0, '{}')",
			);
			const indexes = await migrated.all<{ name: string }>(
				"SELECT name FROM sqlite_schema WHERE type = 'index' AND tbl_name = 'tasks' ORDER BY name",
			);
			expect(indexes.map(({ name }) => name)).toEqual([
				"tasks_by_abort_requested",
				"tasks_by_background",
				"tasks_by_conversation",
				"tasks_by_kind",
				"tasks_by_status",
			]);
			expect(await migrated.get("SELECT count(*) AS count FROM sqlite_schema WHERE name = 'tasks_v2'")).toEqual({
				count: 0,
			});
		} finally {
			await migrated.close();
		}
	});

	it("migrates a version 2 database's JSON-encoded indexed strings to plain text, under its table prefix", async () => {
		const path = await databasePath();
		const database = await openNodeSqliteDatabase(path);
		const schema = createSqliteSchema("app_");
		await applySqliteMigrationsForSchema(database, schema, createSqliteMigrations(schema).slice(0, 2));
		const task = {
			id: 2,
			conversationId: 1,
			kind: "pi.tool",
			version: 1,
			input: null,
			background: false,
			abortRequested: false,
			state: { status: "pending", checkpoint: { phase: "run" } },
		};
		await database.run(
			`INSERT INTO app_tasks (id, conversation_id, kind, status, abort_requested, background, record)
				VALUES (2, 1, '"pi.tool"', 'pending', 0, 0, ?)`,
			JSON.stringify(task),
		);
		const submission = { id: 3, conversationId: 1, requestId: "owner:1", type: "input", status: "queued" };
		await database.run(
			`INSERT INTO app_submissions (id, conversation_id, request_id, status, record) VALUES (3, 1, '"owner:1"', 'queued', ?)`,
			JSON.stringify(submission),
		);
		await database.run(
			`INSERT INTO app_submissions (id, conversation_id, request_id, status, record) VALUES (4, 1, NULL, 'queued', ?)`,
			JSON.stringify({ ...submission, id: 4, requestId: undefined }),
		);
		const singleton = { id: 5, kind: "pi.live", scope: { kind: "session" }, createdAt: 1 };
		const member = { id: 6, kind: "pi.cache", key: "c12", scope: { kind: "session" }, createdAt: 1 };
		for (const [record, family, key] of [
			[singleton, 0, '""'],
			[member, 1, '"c12"'],
		] as const) {
			await database.run(
				`INSERT INTO app_documents (id, kind, family, key_value, scope_kind, owner_id, created_at, retired_at, record)
					VALUES (?, ?, ?, ?, 'session', 0, 1, NULL, ?)`,
				record.id,
				JSON.stringify(record.kind),
				family,
				key,
				JSON.stringify(record),
			);
		}
		await database.close();

		const storage = await openNodeSqliteStorage(path, { prefix: "app_" });
		try {
			expect(await storage.scanTasks({ kind: "pi.tool" }, 10, undefined, BACKGROUND_CONTEXT)).toEqual({
				items: [task],
			});
			expect(await storage.submissionByRequest(ROOT_CONVERSATION_ID, "owner:1", BACKGROUND_CONTEXT)).toEqual(
				submission,
			);
			const session = { kind: "session" } as const;
			expect(await storage.findDocument({ kind: "pi.live", scope: session }, "current", BACKGROUND_CONTEXT)).toEqual(
				singleton,
			);
			expect(
				await storage.findDocument({ kind: "pi.cache", key: "c12", scope: session }, "current", BACKGROUND_CONTEXT),
			).toEqual(member);
		} finally {
			await storage.close(BACKGROUND_CONTEXT);
		}
		const migrated = await openNodeSqliteDatabase(path);
		try {
			expect(await migrated.all("SELECT kind FROM app_tasks")).toEqual([{ kind: "pi.tool" }]);
			expect(await migrated.all("SELECT request_id FROM app_submissions ORDER BY id")).toEqual([
				{ request_id: "owner:1" },
				{ request_id: null },
			]);
			expect(await migrated.all("SELECT kind, key_value FROM app_documents ORDER BY id")).toEqual([
				{ kind: "pi.live", key_value: "" },
				{ kind: "pi.cache", key_value: "c12" },
			]);
		} finally {
			await migrated.close();
		}
	});

	it("refuses version 3 for an encoded lone surrogate or NUL, changing nothing; an escaped backslash migrates", async () => {
		const task = (id: number, kind: string) => ({
			id,
			conversationId: 1,
			kind,
			version: 1,
			input: null,
			background: false,
			abortRequested: false,
			state: { status: "pending", checkpoint: { phase: "run" } },
		});
		const insert = (database: Awaited<ReturnType<typeof openNodeSqliteDatabase>>, id: number, kind: string) =>
			database.run(
				`INSERT INTO tasks (id, conversation_id, kind, status, abort_requested, background, record)
					VALUES (?, 1, ?, 'pending', 0, 0, ?)`,
				id,
				JSON.stringify(kind),
				JSON.stringify(task(id, kind)),
			);
		for (const kind of ["lone.\ud800", "nul.\0"]) {
			const path = await databasePath();
			const database = await openNodeSqliteDatabase(path);
			await applySqliteMigrations(database, SQLITE_MIGRATIONS.slice(0, 2));
			await insert(database, 2, kind);
			await database.close();
			await expect(openNodeSqliteStorage(path)).rejects.toThrow("a lone surrogate or NUL");
			const unchanged = await openNodeSqliteDatabase(path);
			try {
				expect(await unchanged.get("SELECT version FROM durable_schema WHERE singleton = 1")).toEqual({
					version: 2,
				});
				expect(await unchanged.all("SELECT kind FROM tasks")).toEqual([{ kind: JSON.stringify(kind) }]);
			} finally {
				await unchanged.close();
			}
		}
		// A backslash before "ud800" is text, not an escape.
		const path = await databasePath();
		const database = await openNodeSqliteDatabase(path);
		await applySqliteMigrations(database, SQLITE_MIGRATIONS.slice(0, 2));
		await insert(database, 2, "a\\ud800");
		await database.close();
		const storage = await openNodeSqliteStorage(path);
		try {
			expect((await storage.scanTasks({ kind: "a\\ud800" }, 10, undefined, BACKGROUND_CONTEXT)).items).toEqual([
				task(2, "a\\ud800"),
			]);
		} finally {
			await storage.close(BACKGROUND_CONTEXT);
		}
	});

	it("rejects a database newer than the portable core", async () => {
		const path = await databasePath();
		const database = await openNodeSqliteDatabase(path);
		await applySqliteMigrations(database);
		await database.run(
			"UPDATE durable_schema SET version = ? WHERE singleton = 1",
			CURRENT_SQLITE_SCHEMA_VERSION + 1,
		);
		await database.close();

		await expect(openNodeSqliteStorage(path)).rejects.toThrow("is newer than supported version");
	});

	it("rolls a failed migration back and preserves stored data for a successful retry", async () => {
		const path = await databasePath();
		const storage = await openNodeSqliteStorage(path);
		await commitWrites(
			storage,
			[
				{ type: "conversation", value: { id: ROOT_CONVERSATION_ID } },
				{
					type: "entry",
					value: {
						id: idFromNumber<EntryId>(2),
						conversationId: ROOT_CONVERSATION_ID,
						kind: "retained",
						data: { retained: true },
					},
				},
			],
			BACKGROUND_CONTEXT,
		);
		await storage.close(BACKGROUND_CONTEXT);

		const database = await openNodeSqliteDatabase(path);
		const nextVersion = CURRENT_SQLITE_SCHEMA_VERSION + 1;
		const failedMigrations: readonly SqliteMigration[] = [
			...SQLITE_MIGRATIONS,
			{
				version: nextVersion,
				statements: ["CREATE TABLE migration_probe (value TEXT) STRICT", "THIS IS NOT SQL"],
			},
		];
		await expect(applySqliteMigrations(database, failedMigrations)).rejects.toThrow();
		expect(await database.get("SELECT version FROM durable_schema WHERE singleton = 1")).toEqual({
			version: CURRENT_SQLITE_SCHEMA_VERSION,
		});
		expect(
			await database.get(
				"SELECT count(*) AS count FROM sqlite_schema WHERE type = 'table' AND name = 'migration_probe'",
			),
		).toEqual({ count: 0 });

		const successfulMigrations: readonly SqliteMigration[] = [
			...SQLITE_MIGRATIONS,
			{ version: nextVersion, statements: ["CREATE TABLE migration_probe (value TEXT) STRICT"] },
		];
		await applySqliteMigrations(database, successfulMigrations);
		expect(await database.get("SELECT version FROM durable_schema WHERE singleton = 1")).toEqual({
			version: nextVersion,
		});
		expect(await database.get("SELECT record, commit_seq FROM entries WHERE id = 2")).toEqual({
			record: JSON.stringify({
				id: 2,
				conversationId: ROOT_CONVERSATION_ID,
				kind: "retained",
				data: { retained: true },
			}),
			commit_seq: 1,
		});
		expect(await database.get("SELECT next_id, next_seq FROM durable_metadata WHERE singleton = 1")).toEqual({
			next_id: "3",
			next_seq: 2,
		});
		await database.close();
	});
});
