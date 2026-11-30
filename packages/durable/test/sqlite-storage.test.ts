import { mkdtemp, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { Context } from "@earendil-works/chord/context";
import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import type { JsonValue } from "@earendil-works/chord/json";
import type { SqliteDatabase, SqliteValue } from "@earendil-works/chord/sqlite";
import { registerStorageConformance } from "@earendil-works/pi-durable/testing";
import { afterEach, describe, expect, it } from "vitest";
import { COUNTS_COMPILES, compileCounting } from "../../chord/test/sqlite/helpers.ts";
import { idFromNumber } from "../src/ids.ts";
import { type SqliteStorage, SqliteStorage as SqliteStorageClass } from "../src/storage/sqlite/index.ts";
import {
	type NodeSqliteStorageOptions,
	openNodeSqliteDatabase,
	openNodeSqliteStorage,
} from "../src/storage/sqlite/node.ts";
import { commitWrites } from "../src/testing/commit-writes.ts";
import type {
	CommitResult,
	ConversationId,
	DocumentCreate,
	DocumentId,
	EntryId,
	EntryRecord,
	Id,
	Seq,
	Storage,
	StorageWrite,
	TaskId,
	TaskRecord,
} from "../src/types.ts";
import { ROOT_CONVERSATION_ID } from "../src/types.ts";

const context = BACKGROUND_CONTEXT;
const openStorages = new Set<SqliteStorage>();
const tempDirectories = new Set<string>();

afterEach(async () => {
	for (const storage of openStorages) await storage.close(context);
	openStorages.clear();
	for (const directory of tempDirectories) await rm(directory, { recursive: true, force: true });
	tempDirectories.clear();
});

async function createSqliteStorage(options: { readonly walAutoCheckpointPages?: number } = {}) {
	const directory = await mkdtemp(join(tmpdir(), "pi-durable-sqlite-"));
	tempDirectories.add(directory);
	const path = join(directory, "storage.sqlite");
	const storage = await openNodeSqliteStorage(path, options);
	openStorages.add(storage);
	return { storage, path };
}

class ReopeningStorage implements Storage {
	readonly deletesConversations = true;
	private current: SqliteStorage;
	private readonly path: string;
	private readonly options: NodeSqliteStorageOptions;
	private closed = false;

	constructor(current: SqliteStorage, path: string, options: NodeSqliteStorageOptions = {}) {
		this.current = current;
		this.path = path;
		this.options = options;
	}

	async commit(
		batches: readonly (readonly StorageWrite[])[],
		receive: (index: number, seq: Seq) => void,
		commitContext: Context,
	): Promise<CommitResult> {
		if (this.closed) return this.current.commit(batches, receive, commitContext);
		try {
			return await this.current.commit(batches, receive, commitContext);
		} finally {
			await this.current.close(context);
			this.current = await openNodeSqliteStorage(this.path, this.options);
		}
	}

	mintId<I extends Id<string>>(): Promise<I> {
		return this.current.mintId<I>();
	}
	conversation: Storage["conversation"] = (id, readContext) => this.current.conversation(id, readContext);
	scanConversations: Storage["scanConversations"] = (query, limit, cursor, readContext) =>
		this.current.scanConversations(query, limit, cursor, readContext);
	entry(id: EntryId, readContext: Context): ReturnType<Storage["entry"]>;
	entry(conversationId: ConversationId, id: EntryId, readContext: Context): ReturnType<Storage["entry"]>;
	entry(idOrConversationId: EntryId | ConversationId, idOrContext: EntryId | Context, readContext?: Context) {
		if (readContext === undefined) {
			return this.current.entry(idFromNumber<EntryId>(idOrConversationId), idOrContext as Context);
		}
		if (typeof idOrContext !== "number") throw new TypeError("Storage.entry() requires an entry ID");
		return this.current.entry(
			idFromNumber<ConversationId>(idOrConversationId),
			idFromNumber<EntryId>(idOrContext),
			readContext,
		);
	}
	findLatestHeadMarker: Storage["findLatestHeadMarker"] = (conversationId, at, readContext) =>
		this.current.findLatestHeadMarker(conversationId, at, readContext);
	scanEntries: Storage["scanEntries"] = (query, limit, cursor, readContext) =>
		this.current.scanEntries(query, limit, cursor, readContext);
	task: Storage["task"] = (id, readContext) => this.current.task(id, readContext);
	scanTasks: Storage["scanTasks"] = (query, limit, cursor, readContext) =>
		this.current.scanTasks(query, limit, cursor, readContext);
	submission: Storage["submission"] = (id, readContext) => this.current.submission(id, readContext);
	scanSubmissions: Storage["scanSubmissions"] = (query, limit, cursor, readContext) =>
		this.current.scanSubmissions(query, limit, cursor, readContext);
	submissionByRequest: Storage["submissionByRequest"] = (conversationId, requestId, readContext) =>
		this.current.submissionByRequest(conversationId, requestId, readContext);
	findDocument: Storage["findDocument"] = (address, at, readContext) =>
		this.current.findDocument(address, at, readContext);
	document: Storage["document"] = (id, at, readContext) => this.current.document(id, at, readContext);
	scanDocuments: Storage["scanDocuments"] = (query, limit, cursor, readContext) =>
		this.current.scanDocuments(query, limit, cursor, readContext);

	async close(closeContext: Parameters<Storage["close"]>[0]): Promise<void> {
		if (this.closed) return;
		this.closed = true;
		await this.current.close(closeContext);
	}
}

registerStorageConformance(
	{ describe, expect, it },
	"SqliteStorage",
	async (use) => use((await createSqliteStorage()).storage),
	{ deletesConversations: true },
);

registerStorageConformance(
	{ describe, expect, it },
	"SqliteStorage across reopen",
	async (use) => {
		const directory = await mkdtemp(join(tmpdir(), "pi-durable-sqlite-conformance-"));
		const path = join(directory, "storage.sqlite");
		const created = await openNodeSqliteStorage(path);
		await created.close(context);
		const storage = new ReopeningStorage(await openNodeSqliteStorage(path), path);
		try {
			await use(storage);
		} finally {
			await storage.close(context);
			await rm(directory, { recursive: true, force: true });
		}
	},
	{ deletesConversations: true },
);

function entry(id: EntryId, conversationId: ConversationId, data?: JsonValue): EntryRecord {
	return { id, conversationId, kind: "message", ...(data === undefined ? {} : { data }) };
}

async function createRoot(storage: Storage): Promise<Seq> {
	return commitWrites(storage, [{ type: "conversation", value: { id: ROOT_CONVERSATION_ID } }], context);
}

function pendingTask(id: TaskId<JsonValue>): TaskRecord<JsonValue, JsonValue, JsonValue> {
	return {
		id,
		conversationId: ROOT_CONVERSATION_ID,
		kind: "test.task",
		version: 1,
		input: null,
		state: { status: "pending", checkpoint: { phase: "ready" } },
		background: false,
		abortRequested: false,
	};
}

function scalar(db: DatabaseSync, sql: string): number {
	const row = db.prepare(sql).get() as { readonly value: number };
	return row.value;
}

function revisionCount(path: string, documentId: DocumentId): number {
	const db = new DatabaseSync(path, { readOnly: true });
	try {
		const row = db
			.prepare("SELECT count(*) AS count FROM document_revisions WHERE document_id = ?")
			.get(documentId) as { readonly count: number };
		return row.count;
	} finally {
		db.close();
	}
}

describe("Pico SqliteStorage", () => {
	it("persists records, sequence allocation, and global ID allocation across reopen", async () => {
		const { storage, path } = await createSqliteStorage();
		expect(await createRoot(storage)).toBe(1);
		const entryId = await storage.mintId<EntryId>();
		expect(
			await commitWrites(storage, [{ type: "entry", value: entry(entryId, ROOT_CONVERSATION_ID) }], context),
		).toBe(2);
		await storage.close(context);
		openStorages.delete(storage);

		const reopened = await openNodeSqliteStorage(path);
		openStorages.add(reopened);
		expect(await reopened.entry(entryId, context)).toEqual({
			entry: entry(entryId, ROOT_CONVERSATION_ID),
			commitSeq: 2,
		});
		expect(await reopened.mintId<EntryId>()).toBe(entryId + 1);
		expect(
			await commitWrites(
				reopened,
				[{ type: "task", value: pendingTask(await reopened.mintId<TaskId<JsonValue>>()) }],
				context,
			),
		).toBe(3);
	});

	it("namespaces tables and indexes with a prefix across reopen", async () => {
		const directory = await mkdtemp(join(tmpdir(), "pi-durable-sqlite-"));
		tempDirectories.add(directory);
		const path = join(directory, "storage.sqlite");
		const host = new DatabaseSync(path);
		try {
			host.exec("CREATE TABLE tasks (text TEXT)");
		} finally {
			host.close();
		}
		const storage = await openNodeSqliteStorage(path, { prefix: "pi_" });
		expect(await createRoot(storage)).toBe(1);
		await storage.close(context);

		const reopened = await openNodeSqliteStorage(path, { prefix: "pi_" });
		openStorages.add(reopened);
		expect(await reopened.conversation(ROOT_CONVERSATION_ID, context)).toEqual({ id: ROOT_CONVERSATION_ID });
		const database = new DatabaseSync(path);
		try {
			const names = database
				.prepare("SELECT name FROM sqlite_master WHERE type IN ('table', 'index') AND name NOT LIKE 'sqlite_%'")
				.all()
				.map((row) => String(row.name));
			expect(names.filter((name) => !name.startsWith("pi_"))).toEqual(["tasks"]);
			expect(names).toContain("pi_tasks");
		} finally {
			database.close();
		}
	});

	it("rejects an invalid prefix before creating the database", async () => {
		const directory = await mkdtemp(join(tmpdir(), "pi-durable-sqlite-"));
		tempDirectories.add(directory);
		const databaseDirectory = join(directory, "nested");
		await expect(
			openNodeSqliteStorage(join(databaseDirectory, "storage.sqlite"), { prefix: "bad-prefix" }),
		).rejects.toThrow("Invalid SQLite schema prefix");
		await expect(stat(databaseDirectory)).rejects.toMatchObject({ code: "ENOENT" });
	});

	it("rejects persisted metadata corruption on reopen", async () => {
		const { storage, path } = await createSqliteStorage();
		await storage.close(context);
		openStorages.delete(storage);
		const database = new DatabaseSync(path);
		try {
			database.exec("DELETE FROM durable_metadata");
		} finally {
			database.close();
		}
		await expect(openNodeSqliteStorage(path)).rejects.toThrow("Durable SQLite metadata is missing");
	});

	it("rejects a document whose required base is missing", async () => {
		const { storage, path } = await createSqliteStorage();
		await createRoot(storage);
		const id = await storage.mintId<DocumentId>();
		await commitWrites(
			storage,
			[
				{
					type: "document.create",
					record: { id, kind: "corrupt", scope: { kind: "session" } },
					content: { kind: "base", version: 1, value: { retained: true } },
				},
			],
			context,
		);
		const database = new DatabaseSync(path);
		try {
			database.prepare("DELETE FROM document_revisions WHERE document_id = ?").run(id);
		} finally {
			database.close();
		}
		await expect(storage.document(id, "current", context)).rejects.toThrow(
			`Document ${id} is missing a required base`,
		);
	});

	it("replays detached root replacements and follow-up edits while rejecting corrupt operations", async () => {
		const { storage, path } = await createSqliteStorage();
		await createRoot(storage);
		const id = await storage.mintId<DocumentId>();
		await commitWrites(
			storage,
			[
				{
					type: "document.create",
					record: { id, kind: "replay", scope: { kind: "session" } },
					content: { kind: "base", version: 1, value: { nested: { value: 1 }, rows: [] } },
				},
			],
			context,
		);
		await commitWrites(
			storage,
			[
				{
					type: "document.change",
					id,
					content: {
						kind: "delta",
						version: 1,
						ops: [["r", { nested: { value: 2 }, rows: [{ id: 1 }] }]],
					},
				},
			],
			context,
		);
		await commitWrites(
			storage,
			[
				{
					type: "document.change",
					id,
					content: {
						kind: "delta",
						version: 1,
						ops: [
							["s", ["nested", "value"], 3],
							["p", ["rows"], 1, 0, [{ id: 2 }]],
							["m", ["rows"], [1, 0]],
						],
					},
				},
			],
			context,
		);
		await commitWrites(
			storage,
			[
				{
					type: "document.change",
					id,
					content: { kind: "delta", version: 1, ops: [["s", ["nested", "value"], 4]] },
				},
			],
			context,
		);

		const expected = { nested: { value: 4 }, rows: [{ id: 2 }, { id: 1 }] };
		const first = (await storage.document(id, "current", context))!;
		expect(first.value).toEqual(expected);
		(first.value.nested as { value: number }).value = 99;
		(first.value.rows as Array<{ id: number }>)[0]!.id = 99;
		expect((await storage.document(id, "current", context))?.value).toEqual(expected);

		const database = new DatabaseSync(path);
		try {
			database
				.prepare(`UPDATE document_revisions SET content = ? WHERE document_id = ? AND seq =
					(SELECT max(seq) FROM document_revisions WHERE document_id = ?)`)
				.run('[["unknown"]]', id, id);
		} finally {
			database.close();
		}
		await expect(storage.document(id, "current", context)).rejects.toThrow("unknown op verb");
	});

	it("rolls SQL rows and sequence allocation back as one transaction", async () => {
		const { storage, path } = await createSqliteStorage();
		await createRoot(storage);
		const transientId = await storage.mintId<EntryId>();
		const transientTaskId = await storage.mintId<TaskId<JsonValue>>();
		const circular: { self?: unknown } = {};
		circular.self = circular;
		await expect(
			commitWrites(
				storage,
				[
					{ type: "entry", value: entry(transientId, ROOT_CONVERSATION_ID) },
					{
						type: "task",
						value: { ...pendingTask(transientTaskId), input: circular as unknown as JsonValue },
					},
				],
				context,
			),
		).rejects.toThrow("circular structure");
		expect(await storage.entry(transientId, context)).toBeUndefined();
		expect(await storage.task(transientTaskId, context)).toBeUndefined();
		const committedId = await storage.mintId<EntryId>();
		expect(
			await commitWrites(storage, [{ type: "entry", value: entry(committedId, ROOT_CONVERSATION_ID) }], context),
		).toBe(2);

		const db = new DatabaseSync(path, { readOnly: true });
		try {
			expect(scalar(db, "SELECT count(*) AS value FROM entries")).toBe(1);
			expect(scalar(db, "SELECT next_seq AS value FROM durable_metadata WHERE singleton = 1")).toBe(3);
		} finally {
			db.close();
		}
	});

	it("reconstructs recent and ancient rewindable points after reopen", async () => {
		const { storage, path } = await createSqliteStorage();
		await createRoot(storage);
		const id = await storage.mintId<DocumentId>();
		const record = {
			id,
			kind: "history",
			scope: { kind: "conversation", conversationId: ROOT_CONVERSATION_ID },
			history: "rewindable",
			fork: "asOf",
		} satisfies DocumentCreate;
		const createdAt = await commitWrites(
			storage,
			[{ type: "document.create", record, content: { kind: "base", version: 1, value: { count: 0 } } }],
			context,
		);
		let ancientAt = createdAt;
		let recentAt = createdAt;
		for (let count = 1; count <= 40; count++) {
			recentAt = await commitWrites(
				storage,
				[
					{
						type: "document.change",
						id,
						content:
							count === 20
								? { kind: "base", version: 1, value: { count } }
								: { kind: "delta", version: 1, ops: [["s", ["count"], count]] },
					},
				],
				context,
			);
			if (count === 5) ancientAt = recentAt;
		}
		await storage.close(context);
		openStorages.delete(storage);
		const reopened = await openNodeSqliteStorage(path);
		openStorages.add(reopened);
		expect((await reopened.document(id, ancientAt, context))?.value).toEqual({ count: 5 });
		expect((await reopened.document(id, recentAt, context))?.value).toEqual({ count: 40 });
	});

	it("uses indexes for exact addresses, exact scopes, entry history, and document revision tails", async () => {
		const { storage, path } = await createSqliteStorage();
		await storage.close(context);
		openStorages.delete(storage);
		const db = new DatabaseSync(path, { readOnly: true });
		try {
			const plans = [
				db
					.prepare(`EXPLAIN QUERY PLAN SELECT record FROM documents
						WHERE kind = ? AND scope_kind = ? AND owner_id = ? AND family = ? AND key_value = ?
						AND retired_at IS NULL ORDER BY created_at DESC LIMIT 1`)
					.all("kind", "session", 0, 0, ""),
				db
					.prepare(`EXPLAIN QUERY PLAN SELECT record FROM documents
						WHERE kind = ? AND scope_kind = ? AND owner_id = ? AND family = ? AND key_value = ?
						AND created_at <= ? AND (retired_at IS NULL OR retired_at > ?)
						ORDER BY created_at DESC LIMIT 1`)
					.all("kind", "conversation", 1, 0, "", 10, 10),
				db
					.prepare(`EXPLAIN QUERY PLAN SELECT record FROM documents
						WHERE scope_kind = ? AND owner_id = ? AND kind = ? AND id > ? ORDER BY id LIMIT +?`)
					.all("task", 1, "kind", 0, 10),
				db
					.prepare(`EXPLAIN QUERY PLAN SELECT record FROM entries
						WHERE conversation_id = ? AND id <= ? ORDER BY id DESC LIMIT +?`)
					.all(1, 10, 10),
				db
					.prepare(`EXPLAIN QUERY PLAN SELECT record FROM entries
						WHERE conversation_id = ? AND head IS NOT NULL AND id <= ? ORDER BY id DESC LIMIT 1`)
					.all(1, 10),
				db
					.prepare("EXPLAIN QUERY PLAN SELECT record FROM tasks WHERE status = ? AND id > ? ORDER BY id LIMIT +?")
					.all("pending", 0, 10),
				db
					.prepare(`EXPLAIN QUERY PLAN SELECT seq, kind, version, content FROM document_revisions
						WHERE document_id = ? AND kind = 'base' AND seq <= ? ORDER BY seq DESC LIMIT 1`)
					.all(1, 10),
				db
					.prepare(`EXPLAIN QUERY PLAN SELECT seq, kind, version, content FROM document_revisions
						WHERE document_id = ? AND seq > ? AND seq <= ? ORDER BY seq`)
					.all(1, 5, 10),
			];
			const details = plans.map((plan) => plan.map((row) => (row as { readonly detail: string }).detail).join("\n"));
			expect(details[0]).toContain("documents_by_address");
			expect(details[1]).toContain("documents_by_address");
			expect(details[2]).toContain("documents_by_scope_kind");
			expect(details[3]).toContain("entries_by_conversation");
			expect(details[4]).toContain("entry_heads_by_conversation");
			expect(details[5]).toContain("tasks_by_status");
			expect(details[6]).toContain("document_revisions_by_kind");
			expect(details[7]).toContain("sqlite_autoindex_document_revisions_1");
			for (const detail of details.slice(0, 3)) expect(detail).not.toContain("SCAN documents");
			expect(details[7]).not.toContain("SCAN document_revisions");
		} finally {
			db.close();
		}
	});

	// D83: with a bound `LIMIT ?`, SQLite compiled a scan's statement again at every call.
	it.skipIf(!COUNTS_COMPILES)(
		"scans of another limit compile nothing once their statements are prepared (skipped where node:sqlite has no setAuthorizer)",
		async () => {
			const { db, compiles } = compileCounting();
			const storage = await SqliteStorageClass.open(db);
			openStorages.add(storage);
			await createRoot(storage);
			const scans = (limit: number) =>
				Promise.all([
					storage.scanConversations({}, limit, undefined, context),
					storage.scanEntries({ conversationId: ROOT_CONVERSATION_ID }, limit, undefined, context),
					storage.scanEntries(
						{ conversationId: ROOT_CONVERSATION_ID, order: "ascending" },
						limit,
						undefined,
						context,
					),
					storage.scanTasks({ status: "pending" }, limit, undefined, context),
					storage.scanSubmissions({}, limit, undefined, context),
					storage.scanDocuments({ scope: { kind: "session" }, at: "current" }, limit, undefined, context),
				]);
			await scans(1);
			const before = compiles();
			const pages = await scans(5);
			expect([pages[0].items.length, compiles() - before]).toEqual([1, 0]);
		},
	);

	it("reclaims current-only revisions only after a base or retirement", async () => {
		const { storage, path } = await createSqliteStorage();
		await createRoot(storage);
		const id = await storage.mintId<DocumentId>();
		await commitWrites(
			storage,
			[
				{
					type: "document.create",
					record: { id, kind: "latest", scope: { kind: "session" } },
					content: { kind: "base", version: 1, value: { count: 0 } },
				},
			],
			context,
		);
		for (let count = 1; count <= 10; count++) {
			await commitWrites(
				storage,
				[{ type: "document.change", id, content: { kind: "delta", version: 1, ops: [["s", ["count"], count]] } }],
				context,
			);
		}
		expect(revisionCount(path, id)).toBe(11);
		const revisions = new DatabaseSync(path, { readOnly: true });
		try {
			const row = revisions
				.prepare(
					"SELECT content FROM document_revisions WHERE document_id = ? AND kind = 'delta' ORDER BY seq DESC LIMIT 1",
				)
				.get(id) as { readonly content: string };
			expect(JSON.parse(row.content)).toEqual([["s", ["count"], 10]]);
		} finally {
			revisions.close();
		}
		await commitWrites(
			storage,
			[{ type: "document.change", id, content: { kind: "base", version: 1, value: { count: 11 } } }],
			context,
		);
		expect(revisionCount(path, id)).toBe(1);
		await commitWrites(
			storage,
			[
				{
					type: "document.change",
					id,
					content: { kind: "delta", version: 1, ops: [["r", { count: 12 }]] },
				},
			],
			context,
		);
		expect(revisionCount(path, id)).toBe(2);
		await commitWrites(storage, [{ type: "document.retire", id }], context);
		expect(revisionCount(path, id)).toBe(0);
	});

	it("auto-checkpoints WAL frames and truncates the WAL on close", async () => {
		const { storage, path } = await createSqliteStorage({ walAutoCheckpointPages: 1 });
		await createRoot(storage);
		for (let index = 0; index < 20; index++) {
			await commitWrites(
				storage,
				[
					{
						type: "entry",
						value: entry(await storage.mintId<EntryId>(), ROOT_CONVERSATION_ID, {
							text: "x".repeat(32 * 1024),
							index,
						}),
					},
				],
				context,
			);
		}
		const walPath = `${path}-wal`;
		expect((await stat(walPath)).size).toBeLessThan(512 * 1024);
		const observer = new DatabaseSync(path, { readOnly: true });
		try {
			expect(scalar(observer, "SELECT count(*) AS value FROM entries")).toBe(20);
			await storage.close(context);
			openStorages.delete(storage);
			expect((await stat(walPath)).size).toBe(0);
		} finally {
			observer.close();
		}
	});

	it("reuses pages released by current-only checkpoints", async () => {
		const { storage, path } = await createSqliteStorage();
		await createRoot(storage);
		const id = await storage.mintId<DocumentId>();
		const large = "x".repeat(512 * 1024);
		await commitWrites(
			storage,
			[
				{
					type: "document.create",
					record: { id, kind: "reuse", scope: { kind: "session" } },
					content: { kind: "base", version: 1, value: { text: large } },
				},
			],
			context,
		);
		await commitWrites(
			storage,
			[{ type: "document.change", id, content: { kind: "base", version: 1, value: { text: "small" } } }],
			context,
		);
		const before = new DatabaseSync(path, { readOnly: true });
		let pagesAfterDelete: number;
		let freeAfterDelete: number;
		try {
			pagesAfterDelete = scalar(before, "SELECT page_count AS value FROM pragma_page_count() ");
			freeAfterDelete = scalar(before, "SELECT freelist_count AS value FROM pragma_freelist_count() ");
		} finally {
			before.close();
		}
		expect(freeAfterDelete).toBeGreaterThan(0);
		await commitWrites(
			storage,
			[{ type: "document.change", id, content: { kind: "base", version: 1, value: { text: large } } }],
			context,
		);
		const after = new DatabaseSync(path, { readOnly: true });
		try {
			const pagesAfterReuse = scalar(after, "SELECT page_count AS value FROM pragma_page_count() ");
			const freeAfterReuse = scalar(after, "SELECT freelist_count AS value FROM pragma_freelist_count() ");
			expect(pagesAfterReuse).toBeLessThanOrEqual(pagesAfterDelete + 2);
			expect(freeAfterReuse).toBeLessThan(freeAfterDelete);
		} finally {
			after.close();
		}
	});

	it("keeps representative row and document storage bounded", async () => {
		const { storage, path } = await createSqliteStorage();
		await createRoot(storage);
		for (let index = 0; index < 100; index++) {
			await commitWrites(
				storage,
				[
					{
						type: "entry",
						value: entry(await storage.mintId<EntryId>(), ROOT_CONVERSATION_ID, {
							index,
							text: "x".repeat(1_024),
						}),
					},
				],
				context,
			);
		}
		const documentId = await storage.mintId<DocumentId>();
		await commitWrites(
			storage,
			[
				{
					type: "document.create",
					record: {
						id: documentId,
						kind: "size.history",
						scope: { kind: "conversation", conversationId: ROOT_CONVERSATION_ID },
						history: "rewindable",
						fork: "asOf",
					},
					content: { kind: "base", version: 1, value: { count: 0 } },
				},
			],
			context,
		);
		for (let count = 1; count <= 100; count++) {
			await commitWrites(
				storage,
				[
					{
						type: "document.change",
						id: documentId,
						content: { kind: "delta", version: 1, ops: [["s", ["count"], count]] },
					},
				],
				context,
			);
		}
		await storage.close(context);
		openStorages.delete(storage);
		expect((await stat(path)).size).toBeLessThan(1024 * 1024);
	});
});

describe("SqliteStorage batches", () => {
	/** `database` whose transactions' `get` and `all` calls fail where `fail` returns a failure for the call. */
	function faultyDatabase(
		database: SqliteDatabase,
		fail: (method: "get" | "all", sql: string) => (() => Promise<never>) | undefined,
	): SqliteDatabase {
		return {
			exec: (sql) => database.exec(sql),
			run: (sql, ...params) => database.run(sql, ...params),
			runCounted: (sql, ...params) => database.runCounted(sql, ...params),
			get: (sql, ...params) => database.get(sql, ...params),
			all: (sql, ...params) => database.all(sql, ...params),
			close: () => database.close(),
			transaction: (callback) =>
				database.transaction((transaction) =>
					callback({
						exec: (sql) => transaction.exec(sql),
						run: (sql, ...params) => transaction.run(sql, ...params),
						runCounted: (sql, ...params) => transaction.runCounted(sql, ...params),
						get: <T extends object>(sql: string, ...params: SqliteValue[]) => {
							const failure = fail("get", sql);
							return failure === undefined ? transaction.get<T>(sql, ...params) : failure();
						},
						all: <T extends object>(sql: string, ...params: SqliteValue[]) => {
							const failure = fail("all", sql);
							return failure === undefined ? transaction.all<T>(sql, ...params) : failure();
						},
					}),
				),
		};
	}

	async function openDatabase(): Promise<SqliteDatabase> {
		const directory = await mkdtemp(join(tmpdir(), "pi-durable-sqlite-"));
		tempDirectories.add(directory);
		return openNodeSqliteDatabase(join(directory, "storage.sqlite"));
	}

	for (const mode of ["undefined rejection", "synchronous throw"] as const) {
		it(`rejects the whole call, the batches written before it included, when a copy's source read fails with a ${mode}`, async () => {
			// The first batch passes its checks; the second batch's copy reads its source from the database, so the first
			// is written before that read, which fails.
			let failCopy = false;
			const storage = await SqliteStorageClass.open(
				faultyDatabase(await openDatabase(), (method, sql) => {
					if (!failCopy || method !== "get" || !sql.includes("SELECT record FROM documents WHERE id = ?")) return;
					return () => {
						if (mode === "synchronous throw") throw new Error("sync driver failure");
						return Promise.reject(undefined);
					};
				}),
			);
			openStorages.add(storage);
			await commitWrites(storage, [{ type: "conversation", value: { id: ROOT_CONVERSATION_ID } }], context);
			const record = (id: DocumentId, conversationId: ConversationId): DocumentCreate => ({
				id,
				kind: "copied",
				scope: { kind: "conversation", conversationId },
				history: "rewindable",
				fork: "asOf",
			});
			const sourceId = await storage.mintId<DocumentId>();
			await commitWrites(
				storage,
				[
					{
						type: "document.create",
						record: record(sourceId, ROOT_CONVERSATION_ID),
						content: { kind: "base", version: 1, value: { n: 1 } },
					},
				],
				context,
			);
			const entryId = await storage.mintId<EntryId>();
			const childId = await storage.mintId<ConversationId>();
			const batches: StorageWrite[][] = [
				[{ type: "entry", value: { id: entryId, conversationId: ROOT_CONVERSATION_ID, kind: "note" } }],
				[
					{ type: "conversation", value: { id: childId } },
					{
						type: "document.copy",
						record: record(await storage.mintId<DocumentId>(), childId),
						source: { id: sourceId, at: "current" },
					},
				],
			];
			failCopy = true;
			const receipts: number[] = [];
			const outcome = await storage
				.commit(batches, (index) => receipts.push(index), context)
				.then(
					() => "resolved",
					() => "rejected",
				);
			failCopy = false;
			expect(outcome).toBe("rejected");
			expect(receipts).toEqual([]);
			expect(await storage.entry(entryId, context)).toBeUndefined();
			expect(await storage.conversation(childId, context)).toBeUndefined();
		});
	}

	/** How a check's read of record types fails in the database. */
	const failures: Record<string, () => Promise<never>> = {
		"an Error rejection": () => Promise.reject(new Error("disk I/O error")),
		"a synchronous throw": () => {
			throw new Error("disk I/O error");
		},
		"a primitive rejection": () => Promise.reject("disk I/O error"),
		"an undefined rejection": () => Promise.reject(undefined),
	};
	for (const [name, fail] of Object.entries(failures)) {
		it(`rejects a batch call whose check read fails in the database with ${name}, and refuses only for its own checks`, async () => {
			// A driver failure in the checks' read of record types, armed for the next batch call.
			let failCheck = false;
			const storage = await SqliteStorageClass.open(
				faultyDatabase(await openDatabase(), (_method, sql) =>
					failCheck && sql.includes("record_type") ? fail : undefined,
				),
			);
			openStorages.add(storage);
			await commitWrites(storage, [{ type: "conversation", value: { id: ROOT_CONVERSATION_ID } }], context);
			const first = await storage.mintId<EntryId>();
			const second = await storage.mintId<EntryId>();
			const batches: StorageWrite[][] = [first, second].map((id) => [
				{ type: "entry", value: { id, conversationId: ROOT_CONVERSATION_ID, kind: "note" } },
			]);
			failCheck = true;
			const receipts: number[] = [];
			const outcome = await storage
				.commit(batches, (index) => receipts.push(index), context)
				.then(
					(result) => ({ kind: "resolved", result }),
					() => ({ kind: "rejected" }),
				);
			failCheck = false;
			// Unknown outcome, rolled back whole: nothing received, nothing stored.
			expect(outcome).toEqual({ kind: "rejected" });
			expect(receipts).toEqual([]);
			expect(await storage.entry(first, context)).toBeUndefined();
			// Durable's own check still refuses, keeping the batches before it.
			const refused = await storage.commit(
				[batches[0]!, [{ type: "conversation", value: { id: ROOT_CONVERSATION_ID } }]],
				(index) => receipts.push(index),
				context,
			);
			expect(refused.stored).toBe(1);
			expect(refused.kind === "refused" && String(refused.refused)).toContain("already belongs to conversation");
			expect(receipts).toEqual([0]);
			expect(await storage.entry(first, context)).toBeDefined();
		});
	}
});
