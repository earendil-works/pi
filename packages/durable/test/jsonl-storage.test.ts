import { mkdtemp, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import type { Context } from "@earendil-works/chord/context";
import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import type { JsonValue } from "@earendil-works/chord/json";
import { registerStorageConformance } from "@earendil-works/pi-durable/testing";
import { afterEach, describe, expect, it } from "vitest";
import { err, FileError, type FileSystem, type Result } from "../src/env/index.ts";
import { NodeExecutionEnv } from "../src/env/node.ts";
import { idFromNumber } from "../src/ids.ts";
import { JsonlStorage, type JsonlStorageOptions, JsonlStorageReadOnlyError } from "../src/storage/jsonl/index.ts";
import { openNodeJsonlStorage } from "../src/storage/jsonl/node.ts";
import { commitWrites } from "../src/testing/commit-writes.ts";
import type {
	CommitResult,
	ConversationId,
	DocumentCreate,
	DocumentId,
	EntryId,
	Id,
	Seq,
	Storage,
	StorageWrite,
	TaskId,
	TaskRecord,
} from "../src/types.ts";
import { ROOT_CONVERSATION_ID } from "../src/types.ts";

const context = BACKGROUND_CONTEXT;
type StoredTask = TaskRecord<JsonValue, JsonValue, JsonValue>;
const tempDirectories = new Set<string>();
const openStorages = new Set<JsonlStorage>();

afterEach(async () => {
	for (const storage of openStorages) await storage.close(context);
	openStorages.clear();
	for (const directory of tempDirectories) await rm(directory, { recursive: true, force: true });
	tempDirectories.clear();
});

async function tempDirectory(prefix = "pi-durable-jsonl-"): Promise<string> {
	const directory = await mkdtemp(join(tmpdir(), prefix));
	tempDirectories.add(directory);
	return directory;
}

async function openStorage(
	directory: string,
	fs: FileSystem = new NodeExecutionEnv({ cwd: directory }),
	options: JsonlStorageOptions = {},
): Promise<JsonlStorage> {
	const storage = await JsonlStorage.open(directory, fs, context, options);
	openStorages.add(storage);
	return storage;
}

async function createStorage(): Promise<JsonlStorage> {
	return openStorage(await tempDirectory());
}

class ReopeningStorage implements Storage {
	private current: JsonlStorage;
	private readonly directory: string;
	private closed = false;

	constructor(current: JsonlStorage, directory: string) {
		this.current = current;
		this.directory = directory;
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
			this.current = await JsonlStorage.open(this.directory, new NodeExecutionEnv({ cwd: this.directory }), context);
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

	async close(closeContext: Context): Promise<void> {
		if (this.closed) return;
		this.closed = true;
		await this.current.close(closeContext);
	}
}

registerStorageConformance({ describe, expect, it }, "JsonlStorage", async (use) => use(await createStorage()));

registerStorageConformance({ describe, expect, it }, "JsonlStorage across reopen", async (use) => {
	const directory = await tempDirectory("pi-durable-jsonl-conformance-");
	const current = await JsonlStorage.open(directory, new NodeExecutionEnv({ cwd: directory }), context);
	const storage = new ReopeningStorage(current, directory);
	try {
		await use(storage);
	} finally {
		await storage.close(context);
	}
});

function pendingTask(id: TaskId<JsonValue>, phase = "ready"): StoredTask {
	return {
		id,
		conversationId: ROOT_CONVERSATION_ID,
		kind: "test.task",
		version: 1,
		input: null,
		state: { status: "pending", checkpoint: { phase } },
		background: false,
		abortRequested: false,
	};
}

function terminalTask(id: TaskId<JsonValue>): StoredTask {
	return {
		id,
		conversationId: ROOT_CONVERSATION_ID,
		kind: "test.task",
		version: 1,
		input: null,
		state: { status: "terminal", outcome: { status: "completed", result: null } },
		background: false,
		abortRequested: false,
	};
}

async function createRoot(storage: Storage): Promise<void> {
	await commitWrites(storage, [{ type: "conversation", value: { id: ROOT_CONVERSATION_ID } }], context);
}

function sessionDocument(id: DocumentId, kind = "test.document"): DocumentCreate {
	return { id, kind, scope: { kind: "session" } };
}

type Failure = {
	readonly operation: "append" | "flush" | "write" | "rename" | "remove";
	readonly call: number;
	readonly mode: "before" | "after" | "short";
};

class InstrumentedEnv extends NodeExecutionEnv {
	readonly operations: string[] = [];
	private failure: Failure | undefined;
	private appendCalls = 0;
	private flushCalls = 0;
	private writeCalls = 0;
	private renameCalls = 0;
	private removeCalls = 0;

	fail(failure: Failure): void {
		this.failure = failure;
		this.resetObservations();
	}

	clear(): void {
		this.failure = undefined;
		this.resetObservations();
	}

	private resetObservations(): void {
		this.appendCalls = 0;
		this.flushCalls = 0;
		this.writeCalls = 0;
		this.renameCalls = 0;
		this.removeCalls = 0;
		this.operations.length = 0;
	}

	override async appendFile(
		path: string,
		content: string | Uint8Array,
		appendContext: Context,
	): Promise<Result<void, FileError>> {
		this.appendCalls++;
		this.operations.push(`append:${basename(path)}`);
		const failure = this.failure;
		if (failure?.operation !== "append" || failure.call !== this.appendCalls) {
			return super.appendFile(path, content, appendContext);
		}
		if (failure.mode === "before") return err(new FileError("unknown", "injected append failure", path));
		if (failure.mode === "short") {
			const bytes = typeof content === "string" ? new TextEncoder().encode(content) : content;
			const partial = bytes.subarray(0, Math.max(1, Math.floor(bytes.length / 2)));
			const written = await super.appendFile(path, partial, appendContext);
			if (!written.ok) return written;
			return err(new FileError("unknown", "injected short append", path));
		}
		const written = await super.appendFile(path, content, appendContext);
		if (!written.ok) return written;
		return err(new FileError("unknown", "injected post-append failure", path));
	}

	/** The directories flushed, in order. */
	readonly flushedDirs: string[] = [];

	override async flushDir(path: string, flushContext: Context): Promise<Result<void, FileError>> {
		this.operations.push("flushDir");
		this.flushedDirs.push(path);
		return super.flushDir(path, flushContext);
	}

	override async flushFile(path: string, flushContext: Context): Promise<Result<void, FileError>> {
		this.flushCalls++;
		this.operations.push(`flush:${basename(path)}`);
		const failure = this.failure;
		if (failure?.operation !== "flush" || failure.call !== this.flushCalls) {
			return super.flushFile(path, flushContext);
		}
		if (failure.mode === "after") {
			const flushed = await super.flushFile(path, flushContext);
			if (!flushed.ok) return flushed;
		}
		return err(new FileError("unknown", "injected flush failure", path));
	}

	override async writeFile(
		path: string,
		content: string | Uint8Array,
		writeContext: Context,
	): Promise<Result<void, FileError>> {
		this.writeCalls++;
		this.operations.push(`write:${basename(path)}`);
		const failure = this.failure;
		if (failure?.operation !== "write" || failure.call !== this.writeCalls) {
			return super.writeFile(path, content, writeContext);
		}
		if (failure.mode === "before") return err(new FileError("unknown", "injected write failure", path));
		if (failure.mode === "short") {
			const bytes = typeof content === "string" ? new TextEncoder().encode(content) : content;
			const partial = bytes.subarray(0, Math.max(1, Math.floor(bytes.length / 2)));
			const written = await super.writeFile(path, partial, writeContext);
			if (!written.ok) return written;
			return err(new FileError("unknown", "injected short write", path));
		}
		const written = await super.writeFile(path, content, writeContext);
		if (!written.ok) return written;
		return err(new FileError("unknown", "injected post-write failure", path));
	}

	override async renameFile(
		sourcePath: string,
		destinationPath: string,
		renameContext: Context,
	): Promise<Result<void, FileError>> {
		this.renameCalls++;
		this.operations.push(`rename:${basename(sourcePath)}->${basename(destinationPath)}`);
		const failure = this.failure;
		if (failure?.operation !== "rename" || failure.call !== this.renameCalls) {
			return super.renameFile(sourcePath, destinationPath, renameContext);
		}
		if (failure.mode === "after") {
			const renamed = await super.renameFile(sourcePath, destinationPath, renameContext);
			if (!renamed.ok) return renamed;
		}
		return err(new FileError("unknown", "injected rename failure", sourcePath));
	}

	override async remove(
		path: string,
		options: { recursive?: boolean; force?: boolean } | undefined,
		removeContext: Context,
	): Promise<Result<void, FileError>> {
		this.removeCalls++;
		this.operations.push(`remove:${basename(path)}`);
		const failure = this.failure;
		if (failure?.operation !== "remove" || failure.call !== this.removeCalls) {
			return super.remove(path, options, removeContext);
		}
		if (failure.mode === "after") {
			const removed = await super.remove(path, options, removeContext);
			if (!removed.ok) return removed;
		}
		return err(new FileError("unknown", "injected remove failure", path));
	}
}

async function readLines(path: string): Promise<string[]> {
	const text = await readFile(path, "utf8");
	return text === "" ? [] : text.trimEnd().split("\n");
}

/** Every file of `directory` with its bytes, to show an open wrote nothing. */
async function directoryBytes(directory: string): Promise<Record<string, string>> {
	const files: Record<string, string> = {};
	for (const name of (await readdir(directory)).sort()) {
		files[name] = (await readFile(join(directory, name))).toString("base64");
	}
	return files;
}

async function fileExists(path: string): Promise<boolean> {
	try {
		await stat(path);
		return true;
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
		throw error;
	}
}

describe("Pico JsonlStorage publication and recovery", () => {
	it("opens through the Node adapter", async () => {
		const storage = await openNodeJsonlStorage(await tempDirectory(), context);
		openStorages.add(storage);
		await createRoot(storage);
		expect(await storage.conversation(ROOT_CONVERSATION_ID, context)).toEqual({ id: ROOT_CONVERSATION_ID });
	});

	it("publishes every commit before reclaiming current-only document and terminal-task sidecars", async () => {
		const directory = await tempDirectory();
		const storage = await openStorage(directory);
		await createRoot(storage);
		const taskId = await storage.mintId<TaskId<JsonValue>>();
		const documentId = await storage.mintId<DocumentId>();
		await commitWrites(storage, [{ type: "task", value: pendingTask(taskId) }], context);
		await commitWrites(
			storage,
			[
				{
					type: "document.create",
					record: sessionDocument(documentId),
					content: { kind: "base", version: 1, value: { count: 0 } },
				},
			],
			context,
		);
		await commitWrites(
			storage,
			[{ type: "document.change", id: documentId, content: { kind: "delta", version: 1, ops: [] } }],
			context,
		);
		await commitWrites(
			storage,
			[
				{
					type: "document.change",
					id: documentId,
					content: { kind: "base", version: 1, value: { count: 1 } },
				},
			],
			context,
		);
		expect(await readLines(join(directory, `task-${taskId}.jsonl`))).toHaveLength(1);
		expect(await readLines(join(directory, `doc-${documentId}.jsonl`))).toHaveLength(1);

		await commitWrites(storage, [{ type: "document.retire", id: documentId }], context);
		await commitWrites(storage, [{ type: "task", value: terminalTask(taskId) }], context);

		expect(await readLines(join(directory, "main.jsonl"))).toHaveLength(7);
		expect(await fileExists(join(directory, `task-${taskId}.jsonl`))).toBe(false);
		expect(await fileExists(join(directory, `doc-${documentId}.jsonl`))).toBe(false);
		const markerTypes = (await readLines(join(directory, "main.jsonl"))).map(
			(line) => (JSON.parse(line) as { readonly type: string }).type,
		);
		expect(markerTypes).toEqual(["commit", "commit", "commit", "commit", "commit", "commit", "commit"]);
	});

	it("orders multiple live-task replacements in one sidecar by commit ordinal", async () => {
		const directory = await tempDirectory();
		const storage = await openStorage(directory);
		await createRoot(storage);
		const taskId = await storage.mintId<TaskId<JsonValue>>();
		await commitWrites(
			storage,
			[
				{ type: "task", value: pendingTask(taskId, "first") },
				{ type: "task", value: pendingTask(taskId, "second") },
			],
			context,
		);
		expect(await readLines(join(directory, `task-${taskId}.jsonl`))).toHaveLength(2);

		const reopened = await openStorage(directory);
		expect(await reopened.task(taskId, context)).toEqual(pendingTask(taskId, "second"));
	});

	it("removes a complete-plus-torn unconfirmed multi-record sidecar append", async () => {
		const directory = await tempDirectory();
		const env = new InstrumentedEnv({ cwd: directory });
		const storage = await openStorage(directory, env);
		await createRoot(storage);
		const taskId = await storage.mintId<TaskId<JsonValue>>();
		env.fail({ operation: "append", call: 1, mode: "short" });
		await expect(
			commitWrites(
				storage,
				[
					{ type: "task", value: pendingTask(taskId, "first") },
					{ type: "task", value: pendingTask(taskId, `second-${"x".repeat(512)}`) },
				],
				context,
			),
		).rejects.toThrow("poisoned");
		const partial = await readFile(join(directory, `task-${taskId}.jsonl`));
		expect(partial.at(-1)).not.toBe(0x0a);
		expect([...partial].filter((byte) => byte === 0x0a)).toHaveLength(1);

		const reopened = await openStorage(directory);
		expect(await reopened.task(taskId, context)).toBeUndefined();
		expect((await stat(join(directory, `task-${taskId}.jsonl`))).size).toBe(0);
	});

	it("poisons the storage when an append fails after its batches applied, before a waiting read goes on (review)", async () => {
		const directory = await tempDirectory();
		const gate = Promise.withResolvers<void>();
		class FailingJoin extends NodeExecutionEnv {
			fail = false;
			override async joinPath(parts: string[], callContext: Context): Promise<Result<string, FileError>> {
				if (!this.fail) return super.joinPath(parts, callContext);
				await gate.promise;
				return err(new FileError("unknown", "injected path resolution failure"));
			}
		}
		const fs = new FailingJoin({ cwd: directory });
		const storage = await JsonlStorage.open(directory, fs, context);
		fs.fail = true;
		const conversationId = idFromNumber<ConversationId>(100);
		const committing = storage.commit(
			[
				[{ type: "conversation", value: { id: conversationId } }],
				[
					{
						type: "document.create",
						record: { id: idFromNumber<DocumentId>(101), kind: "state", scope: { kind: "session" } },
						content: { kind: "base", version: 1, value: {} },
					},
				],
			],
			() => {},
			context,
		);
		// Started while the batches are in memory and the append waits.
		const read = storage.conversation(conversationId, context);
		gate.resolve();
		await expect(committing).rejects.toThrow("poisoned");
		await expect(read).rejects.toThrow("poisoned");
		await storage.close(context);
		const reopened = await openStorage(directory);
		expect(await reopened.conversation(conversationId, context)).toBeUndefined();
		await reopened.close(context);
	});

	it("serializes the complete candidate before I/O and leaves preparation failures usable", async () => {
		const directory = await tempDirectory();
		const env = new InstrumentedEnv({ cwd: directory });
		const storage = await openStorage(directory, env);
		await createRoot(storage);
		env.clear();
		const id = await storage.mintId<EntryId>();
		await expect(
			commitWrites(
				storage,
				[
					{
						type: "entry",
						value: {
							id,
							conversationId: ROOT_CONVERSATION_ID,
							kind: "bad",
							data: 1n as unknown as JsonValue,
						},
					},
				],
				context,
			),
		).rejects.toThrow();
		expect(env.operations).toEqual([]);
		expect(await storage.entry(id, context)).toBeUndefined();
		expect(
			await commitWrites(
				storage,
				[{ type: "entry", value: { id, conversationId: ROOT_CONVERSATION_ID, kind: "good" } }],
				context,
			),
		).toBe(2);
	});

	for (const failure of [
		{ operation: "append", call: 1, mode: "before" },
		{ operation: "append", call: 1, mode: "after" },
		{ operation: "append", call: 1, mode: "short" },
		{ operation: "append", call: 2, mode: "before" },
		{ operation: "append", call: 2, mode: "after" },
		{ operation: "append", call: 3, mode: "before" },
		{ operation: "append", call: 3, mode: "short" },
		{ operation: "append", call: 3, mode: "after" },
	] as const satisfies readonly Failure[]) {
		it(`poisons after ${failure.mode} failure at append ${failure.call} and recovers only confirmed state`, async () => {
			const directory = await tempDirectory();
			const env = new InstrumentedEnv({ cwd: directory });
			const storage = await openStorage(directory, env);
			await createRoot(storage);
			const firstId = await storage.mintId<DocumentId>();
			const secondId = await storage.mintId<DocumentId>();
			env.fail(failure);
			await expect(
				commitWrites(
					storage,
					[
						{
							type: "document.create",
							record: sessionDocument(firstId, "first"),
							content: { kind: "base", version: 1, value: { text: "α" } },
						},
						{
							type: "document.create",
							record: sessionDocument(secondId, "second"),
							content: { kind: "base", version: 1, value: { text: "β" } },
						},
					],
					context,
				),
			).rejects.toThrow("poisoned");
			await expect(storage.document(firstId, "current", context)).rejects.toThrow("poisoned");

			const reopened = await openStorage(directory);
			const markerSurvived = failure.call === 3 && failure.mode === "after";
			expect(await reopened.document(firstId, "current", context)).toEqual(
				markerSurvived ? expect.objectContaining({ value: { text: "α" } }) : undefined,
			);
			expect(await reopened.document(secondId, "current", context)).toEqual(
				markerSurvived ? expect.objectContaining({ value: { text: "β" } }) : undefined,
			);
		});
	}

	for (const failure of [
		{ operation: "flush", call: 1, mode: "before" },
		{ operation: "flush", call: 1, mode: "after" },
		{ operation: "flush", call: 2, mode: "before" },
		{ operation: "flush", call: 2, mode: "after" },
	] as const satisfies readonly Failure[]) {
		it(`poisons after ${failure.mode} failure at flush ${failure.call} and never writes a marker`, async () => {
			const directory = await tempDirectory();
			const env = new InstrumentedEnv({ cwd: directory });
			const storage = await openStorage(directory, env, { fsync: true });
			await createRoot(storage);
			const firstId = await storage.mintId<DocumentId>();
			const secondId = await storage.mintId<DocumentId>();
			env.fail(failure);
			await expect(
				commitWrites(
					storage,
					[
						{
							type: "document.create",
							record: sessionDocument(firstId, "flush.first"),
							content: { kind: "base", version: 1, value: {} },
						},
						{
							type: "document.create",
							record: sessionDocument(secondId, "flush.second"),
							content: { kind: "base", version: 1, value: {} },
						},
					],
					context,
				),
			).rejects.toThrow("poisoned");
			const reopened = await openStorage(directory);
			expect(await reopened.document(firstId, "current", context)).toBeUndefined();
			expect(await reopened.document(secondId, "current", context)).toBeUndefined();
		});
	}

	it("puts a new store's directories and main.jsonl on disk at its first writable open with fsync", async () => {
		const base = await tempDirectory();
		const directory = join(base, "a", "b", "store");
		const env = new InstrumentedEnv({ cwd: base });
		await openStorage(directory, env, { fsync: true });
		// Without these flushes the directories the open made, and main.jsonl, had their names only in memory; a
		// reclamation could then destroy records on the strength of markers in a file a power loss removes.
		expect(env.flushedDirs).toEqual([join(base, "a", "b"), join(base, "a"), base, directory]);
		expect(env.operations.slice(-2)).toEqual(["append:main.jsonl", "flushDir"]);
		expect(await readdir(directory)).toContain("main.jsonl");
		// Again: nothing made, only the storage directory itself flushed.
		env.flushedDirs.length = 0;
		await openStorage(directory, env, { fsync: true });
		expect(env.flushedDirs).toEqual([directory]);
	});

	it("poisons when the directory flush fails and never writes a marker for the new sidecar", async () => {
		const directory = await tempDirectory();
		const failing = new (class extends InstrumentedEnv {
			failDir = false;
			override async flushDir(path: string, flushContext: Context): Promise<Result<void, FileError>> {
				if (this.failDir) return err(new FileError("unknown", "injected directory flush failure", path));
				return super.flushDir(path, flushContext);
			}
		})({ cwd: directory });
		const storage = await openStorage(directory, failing, { fsync: true });
		await createRoot(storage);
		const id = await storage.mintId<DocumentId>();
		failing.failDir = true;
		await expect(
			commitWrites(
				storage,
				[
					{
						type: "document.create",
						record: sessionDocument(id, "dir.flush"),
						content: { kind: "base", version: 1, value: {} },
					},
				],
				context,
			),
		).rejects.toThrow("poisoned");
		const reopened = await openStorage(directory);
		expect(await reopened.document(id, "current", context)).toBeUndefined();
	});

	it("orders publication flushes exactly and flushes main only to authorize reclamation", async () => {
		for (const fsync of [false, true]) {
			const directory = await tempDirectory();
			const env = new InstrumentedEnv({ cwd: directory });
			const storage = await openStorage(directory, env, { fsync });
			await createRoot(storage);
			const firstId = await storage.mintId<DocumentId>();
			const secondId = await storage.mintId<DocumentId>();
			env.clear();
			await commitWrites(
				storage,
				[
					{
						type: "document.create",
						record: sessionDocument(secondId, "second"),
						content: { kind: "base", version: 1, value: {} },
					},
					{
						type: "document.create",
						record: sessionDocument(firstId, "first"),
						content: { kind: "base", version: 1, value: {} },
					},
				],
				context,
			);
			// New sidecars: their names flushed with the directory before the marker (#12683).
			const expected = [
				`append:doc-${secondId}.jsonl`,
				`append:doc-${firstId}.jsonl`,
				...(fsync ? [`flush:doc-${secondId}.jsonl`, `flush:doc-${firstId}.jsonl`, "flushDir"] : []),
				"append:main.jsonl",
			];
			expect(env.operations).toEqual(expected);

			env.clear();
			await commitWrites(
				storage,
				[
					{
						type: "document.change",
						id: firstId,
						content: { kind: "base", version: 1, value: { checkpoint: true } },
					},
				],
				context,
			);
			expect(env.operations).toEqual([
				`append:doc-${firstId}.jsonl`,
				...(fsync ? [`flush:doc-${firstId}.jsonl`] : []),
				"append:main.jsonl",
				...(fsync ? ["flush:main.jsonl"] : []),
				`write:doc-${firstId}.jsonl.reclaim`,
				...(fsync ? [`flush:doc-${firstId}.jsonl.reclaim`] : []),
				`rename:doc-${firstId}.jsonl.reclaim->doc-${firstId}.jsonl`,
			]);

			// The first append after the rename flushes the directory before its marker: the renamed name may not be on
			// disk yet, and the marker would confirm records only the new file holds (#12683).
			env.clear();
			await commitWrites(
				storage,
				[{ type: "document.change", id: firstId, content: { kind: "delta", version: 1, ops: [] } }],
				context,
			);
			expect(env.operations).toEqual([
				`append:doc-${firstId}.jsonl`,
				...(fsync ? [`flush:doc-${firstId}.jsonl`, "flushDir"] : []),
				"append:main.jsonl",
			]);
			// Then not again.
			env.clear();
			await commitWrites(
				storage,
				[{ type: "document.change", id: firstId, content: { kind: "delta", version: 1, ops: [] } }],
				context,
			);
			expect(env.operations).toEqual([
				`append:doc-${firstId}.jsonl`,
				...(fsync ? [`flush:doc-${firstId}.jsonl`] : []),
				"append:main.jsonl",
			]);

			env.clear();
			await commitWrites(
				storage,
				[
					{
						type: "entry",
						value: {
							id: await storage.mintId<EntryId>(),
							conversationId: ROOT_CONVERSATION_ID,
							kind: "main-only",
						},
					},
				],
				context,
			);
			expect(env.operations).toEqual(["append:main.jsonl"]);

			const taskId = await storage.mintId<TaskId<JsonValue>>();
			await commitWrites(storage, [{ type: "task", value: pendingTask(taskId) }], context);
			env.clear();
			await commitWrites(storage, [{ type: "task", value: terminalTask(taskId) }], context);
			expect(env.operations).toEqual([
				"append:main.jsonl",
				...(fsync ? ["flush:main.jsonl"] : []),
				`remove:task-${taskId}.jsonl`,
			]);
		}
	});

	for (const failure of [
		{ operation: "write", call: 1, mode: "before" },
		{ operation: "write", call: 1, mode: "short" },
		{ operation: "write", call: 1, mode: "after" },
		{ operation: "rename", call: 1, mode: "before" },
		{ operation: "rename", call: 1, mode: "after" },
	] as const satisfies readonly Failure[]) {
		it(`recovers a committed base across reclaim ${failure.operation} ${failure.mode}`, async () => {
			const directory = await tempDirectory();
			const env = new InstrumentedEnv({ cwd: directory });
			const storage = await openStorage(directory, env);
			await createRoot(storage);
			const id = await storage.mintId<DocumentId>();
			await commitWrites(
				storage,
				[
					{
						type: "document.create",
						record: sessionDocument(id),
						content: { kind: "base", version: 1, value: { count: 0 } },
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
						content: { kind: "delta", version: 1, ops: [["s", ["count"], 1]] },
					},
				],
				context,
			);

			env.fail(failure);
			await expect(
				commitWrites(
					storage,
					[
						{
							type: "document.change",
							id,
							content: { kind: "base", version: 1, value: { count: 2 } },
						},
					],
					context,
				),
			).resolves.toBe(4);
			expect((await storage.document(id, "current", context))?.value).toEqual({ count: 2 });
			await storage.close(context);

			const reopened = await openStorage(directory);
			expect((await reopened.document(id, "current", context))?.value).toEqual({ count: 2 });
			expect(await readLines(join(directory, `doc-${id}.jsonl`))).toHaveLength(1);
			expect((await readdir(directory)).filter((name) => name.endsWith(".reclaim"))).toEqual([]);
		});
	}

	for (const mode of ["before", "after"] as const) {
		it(`recovers document-retirement reclamation across remove ${mode}`, async () => {
			const directory = await tempDirectory();
			const env = new InstrumentedEnv({ cwd: directory });
			const storage = await openStorage(directory, env);
			await createRoot(storage);
			const taskId = await storage.mintId<TaskId<JsonValue>>();
			const id = await storage.mintId<DocumentId>();
			await commitWrites(
				storage,
				[
					{ type: "task", value: pendingTask(taskId) },
					{
						type: "document.create",
						record: { id, kind: "task.document", scope: { kind: "task", taskId } },
						content: { kind: "base", version: 1, value: { count: 1 } },
					},
				],
				context,
			);
			env.fail({ operation: "remove", call: 1, mode });
			await expect(commitWrites(storage, [{ type: "document.retire", id }], context)).resolves.toBe(3);
			expect(await storage.document(id, "current", context)).toBeUndefined();
			await storage.close(context);

			const reopened = await openStorage(directory);
			expect(await reopened.document(id, "current", context)).toBeUndefined();
			expect(await reopened.task(taskId, context)).toEqual(pendingTask(taskId));
			expect(await fileExists(join(directory, `doc-${id}.jsonl`))).toBe(false);
			expect((await readdir(directory)).filter((name) => name.endsWith(".reclaim"))).toEqual([]);
		});
	}

	for (const mode of ["before", "after"] as const) {
		it(`defers reclamation after authorizing-main flush ${mode} failure`, async () => {
			const directory = await tempDirectory();
			const env = new InstrumentedEnv({ cwd: directory });
			const storage = await openStorage(directory, env, { fsync: true });
			await createRoot(storage);
			const id = await storage.mintId<DocumentId>();
			await commitWrites(
				storage,
				[
					{
						type: "document.create",
						record: sessionDocument(id),
						content: { kind: "base", version: 1, value: { count: 0 } },
					},
				],
				context,
			);
			env.fail({ operation: "flush", call: 2, mode });
			await expect(
				commitWrites(
					storage,
					[
						{
							type: "document.change",
							id,
							content: { kind: "base", version: 1, value: { count: 2 } },
						},
					],
					context,
				),
			).resolves.toBe(3);
			expect(env.operations).toEqual([
				`append:doc-${id}.jsonl`,
				`flush:doc-${id}.jsonl`,
				"append:main.jsonl",
				"flush:main.jsonl",
			]);
			expect((await storage.document(id, "current", context))?.value).toEqual({ count: 2 });
			expect(await readLines(join(directory, `doc-${id}.jsonl`))).toHaveLength(2);
			await storage.close(context);

			const recoveryEnv = new InstrumentedEnv({ cwd: directory });
			recoveryEnv.fail({ operation: "flush", call: 1, mode });
			const deferred = await openStorage(directory, recoveryEnv, { fsync: true });
			expect((await deferred.document(id, "current", context))?.value).toEqual({ count: 2 });
			// The open makes sure of main.jsonl, then flushes the directory once, so the names it listed are on disk (#12683).
			expect(recoveryEnv.operations).toEqual(["append:main.jsonl", "flushDir", "flush:main.jsonl"]);
			expect(await readLines(join(directory, `doc-${id}.jsonl`))).toHaveLength(2);
			await deferred.close(context);

			const reclaimed = await openStorage(directory, new NodeExecutionEnv({ cwd: directory }), { fsync: true });
			expect((await reclaimed.document(id, "current", context))?.value).toEqual({ count: 2 });
			expect(await readLines(join(directory, `doc-${id}.jsonl`))).toHaveLength(1);
		});
	}

	for (const mode of ["before", "after"] as const) {
		it(`keeps a committed base usable after reclaim-temp flush ${mode} failure`, async () => {
			const directory = await tempDirectory();
			const env = new InstrumentedEnv({ cwd: directory });
			const storage = await openStorage(directory, env, { fsync: true });
			await createRoot(storage);
			const id = await storage.mintId<DocumentId>();
			await commitWrites(
				storage,
				[
					{
						type: "document.create",
						record: sessionDocument(id),
						content: { kind: "base", version: 1, value: { count: 0 } },
					},
				],
				context,
			);
			env.fail({ operation: "flush", call: 3, mode });
			await expect(
				commitWrites(
					storage,
					[
						{
							type: "document.change",
							id,
							content: { kind: "base", version: 1, value: { count: 2 } },
						},
					],
					context,
				),
			).resolves.toBe(3);
			env.clear();
			await commitWrites(
				storage,
				[
					{
						type: "document.change",
						id,
						content: { kind: "delta", version: 1, ops: [["s", ["count"], 3]] },
					},
				],
				context,
			);
			await storage.close(context);

			const reopened = await openStorage(directory, new NodeExecutionEnv({ cwd: directory }), { fsync: true });
			expect((await reopened.document(id, "current", context))?.value).toEqual({ count: 3 });
			expect(await readLines(join(directory, `doc-${id}.jsonl`))).toHaveLength(2);
		});
	}

	for (const mode of ["before", "after"] as const) {
		it(`recovers terminal-task reclamation across remove ${mode}`, async () => {
			const directory = await tempDirectory();
			const env = new InstrumentedEnv({ cwd: directory });
			const storage = await openStorage(directory, env);
			await createRoot(storage);
			const id = await storage.mintId<TaskId<JsonValue>>();
			await commitWrites(storage, [{ type: "task", value: pendingTask(id) }], context);
			env.fail({ operation: "remove", call: 1, mode });
			await expect(commitWrites(storage, [{ type: "task", value: terminalTask(id) }], context)).resolves.toBe(3);
			expect(await storage.task(id, context)).toEqual(terminalTask(id));
			await storage.close(context);

			const reopened = await openStorage(directory);
			expect(await reopened.task(id, context)).toEqual(terminalTask(id));
			expect(await fileExists(join(directory, `task-${id}.jsonl`))).toBe(false);
			expect((await readdir(directory)).filter((name) => name.endsWith(".reclaim"))).toEqual([]);
		});
	}

	it("appends later deltas to the replacement sidecar after a current-only base", async () => {
		const directory = await tempDirectory();
		const storage = await openStorage(directory);
		await createRoot(storage);
		const id = await storage.mintId<DocumentId>();
		await commitWrites(
			storage,
			[
				{
					type: "document.create",
					record: sessionDocument(id),
					content: { kind: "base", version: 1, value: { count: 0 } },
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
					content: { kind: "base", version: 1, value: { count: 10 } },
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
					content: { kind: "delta", version: 1, ops: [["s", ["count"], 11]] },
				},
			],
			context,
		);
		expect(await readLines(join(directory, `doc-${id}.jsonl`))).toHaveLength(2);
		const reopened = await openStorage(directory);
		expect((await reopened.document(id, "current", context))?.value).toEqual({ count: 11 });
	});

	it("never reclaims rewindable document history, including after a base and retirement", async () => {
		const directory = await tempDirectory();
		const storage = await openStorage(directory);
		await createRoot(storage);
		const id = await storage.mintId<DocumentId>();
		const record = {
			id,
			kind: "rewindable",
			scope: { kind: "conversation" as const, conversationId: ROOT_CONVERSATION_ID },
			history: "rewindable" as const,
			fork: "asOf" as const,
		};
		const createdAt = await commitWrites(
			storage,
			[{ type: "document.create", record, content: { kind: "base", version: 1, value: { count: 0 } } }],
			context,
		);
		const changedAt = await commitWrites(
			storage,
			[
				{
					type: "document.change",
					id,
					content: { kind: "delta", version: 1, ops: [["s", ["count"], 1]] },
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
					content: { kind: "base", version: 1, value: { count: 2 } },
				},
			],
			context,
		);
		await commitWrites(storage, [{ type: "document.retire", id }], context);

		expect(await readLines(join(directory, `doc-${id}.jsonl`))).toHaveLength(3);
		const reopened = await openStorage(directory);
		expect((await reopened.document(id, createdAt, context))?.value).toEqual({ count: 0 });
		expect((await reopened.document(id, changedAt, context))?.value).toEqual({ count: 1 });
		expect(await reopened.document(id, "current", context)).toBeUndefined();
		expect(await readLines(join(directory, `doc-${id}.jsonl`))).toHaveLength(3);
	});

	it("reclaims retired task-, session-, and latest-conversation document sidecars", async () => {
		const directory = await tempDirectory();
		const storage = await openStorage(directory);
		await createRoot(storage);
		const taskId = await storage.mintId<TaskId<JsonValue>>();
		const sessionId = await storage.mintId<DocumentId>();
		const latestId = await storage.mintId<DocumentId>();
		const taskDocumentId = await storage.mintId<DocumentId>();
		const createdAt = await commitWrites(
			storage,
			[
				{ type: "task", value: pendingTask(taskId) },
				{
					type: "document.create",
					record: sessionDocument(sessionId, "session"),
					content: { kind: "base", version: 1, value: {} },
				},
				{
					type: "document.create",
					record: {
						id: latestId,
						kind: "latest",
						scope: { kind: "conversation", conversationId: ROOT_CONVERSATION_ID },
						history: "latest",
						fork: "current",
					},
					content: { kind: "base", version: 1, value: {} },
				},
				{
					type: "document.create",
					record: { id: taskDocumentId, kind: "task", scope: { kind: "task", taskId } },
					content: { kind: "base", version: 1, value: {} },
				},
			],
			context,
		);
		const retiredAt = await commitWrites(
			storage,
			[
				{ type: "document.retire", id: sessionId },
				{ type: "document.retire", id: latestId },
				{ type: "document.retire", id: taskDocumentId },
				{ type: "task", value: terminalTask(taskId) },
			],
			context,
		);
		for (const file of [
			`doc-${sessionId}.jsonl`,
			`doc-${latestId}.jsonl`,
			`doc-${taskDocumentId}.jsonl`,
			`task-${taskId}.jsonl`,
		]) {
			expect(await fileExists(join(directory, file))).toBe(false);
		}

		const reopened = await openStorage(directory);
		expect(await reopened.task(taskId, context)).toEqual(terminalTask(taskId));
		expect(await reopened.document(sessionId, "current", context)).toBeUndefined();
		expect(await reopened.document(latestId, "current", context)).toBeUndefined();
		expect(await reopened.document(taskDocumentId, "current", context)).toBeUndefined();
		expect(
			await reopened.findDocument({ kind: "session", scope: { kind: "session" } }, createdAt, context),
		).toMatchObject({ id: sessionId, createdAt, retiredAt });
		expect(
			await reopened.findDocument({ kind: "session", scope: { kind: "session" } }, retiredAt, context),
		).toBeUndefined();
	});

	it("truncates torn UTF-8 tails at exact byte offsets and reuses the unconfirmed sequence", async () => {
		const directory = await tempDirectory();
		const storage = await openStorage(directory);
		await createRoot(storage);
		const documentId = await storage.mintId<DocumentId>();
		await commitWrites(
			storage,
			[
				{
					type: "document.create",
					record: sessionDocument(documentId),
					content: { kind: "base", version: 1, value: { text: "kept" } },
				},
			],
			context,
		);
		const sidecarPath = join(directory, `doc-${documentId}.jsonl`);
		const mainPath = join(directory, "main.jsonl");
		const sidecarSize = (await stat(sidecarPath)).size;
		const mainSize = (await stat(mainPath)).size;
		const torn = new TextEncoder().encode('{"text":"€');
		await writeFile(sidecarPath, torn.subarray(0, torn.length - 1), { flag: "a" });
		await writeFile(mainPath, torn.subarray(0, torn.length - 1), { flag: "a" });

		const reopened = await openStorage(directory);
		expect((await stat(sidecarPath)).size).toBe(sidecarSize);
		expect((await stat(mainPath)).size).toBe(mainSize);
		expect(
			await commitWrites(
				reopened,
				[{ type: "document.change", id: documentId, content: { kind: "delta", version: 1, ops: [] } }],
				context,
			),
		).toBe(3);
	});

	it("removes complete unconfirmed sidecar tails without resurrecting terminal tasks", async () => {
		const directory = await tempDirectory();
		const storage = await openStorage(directory);
		await createRoot(storage);
		const taskId = await storage.mintId<TaskId<JsonValue>>();
		await commitWrites(storage, [{ type: "task", value: pendingTask(taskId) }], context);
		await commitWrites(storage, [{ type: "task", value: terminalTask(taskId) }], context);
		const sidecarPath = join(directory, `task-${taskId}.jsonl`);
		expect(await fileExists(sidecarPath)).toBe(false);
		await writeFile(
			sidecarPath,
			`${JSON.stringify({
				format: 1,
				type: "record",
				seq: 4,
				ordinal: 0,
				payload: { type: "task", value: pendingTask(taskId, "stale") },
			})}\n`,
			{ flag: "a" },
		);

		const reopened = await openStorage(directory);
		expect(await fileExists(sidecarPath)).toBe(false);
		expect(await reopened.task(taskId, context)).toEqual(terminalTask(taskId));
		const next = await reopened.mintId<ConversationId>();
		expect(await commitWrites(reopened, [{ type: "conversation", value: { id: next } }], context)).toBe(4);
	});

	it("fails open when confirmed sidecar data is missing", async () => {
		const directory = await tempDirectory();
		const storage = await openStorage(directory);
		await createRoot(storage);
		const documentId = await storage.mintId<DocumentId>();
		await commitWrites(
			storage,
			[
				{
					type: "document.create",
					record: sessionDocument(documentId),
					content: { kind: "base", version: 1, value: {} },
				},
			],
			context,
		);
		await writeFile(join(directory, `doc-${documentId}.jsonl`), "");
		await expect(JsonlStorage.open(directory, new NodeExecutionEnv({ cwd: directory }), context)).rejects.toThrow(
			"Missing confirmed sidecar record",
		);
	});

	it("rejects a confirmed record after an unconfirmed sidecar record", async () => {
		const directory = await tempDirectory();
		const storage = await openStorage(directory);
		await createRoot(storage);
		const documentId = await storage.mintId<DocumentId>();
		await commitWrites(
			storage,
			[
				{
					type: "document.create",
					record: sessionDocument(documentId),
					content: { kind: "base", version: 1, value: { count: 0 } },
				},
			],
			context,
		);
		await commitWrites(
			storage,
			[
				{
					type: "document.change",
					id: documentId,
					content: { kind: "delta", version: 1, ops: [["s", ["count"], 1]] },
				},
			],
			context,
		);
		const path = join(directory, `doc-${documentId}.jsonl`);
		const [first, second] = await readLines(path);
		const unconfirmed = JSON.stringify({
			format: 1,
			type: "record",
			seq: 2,
			ordinal: 999,
			payload: { type: "document", id: documentId, content: { kind: "delta", version: 1, ops: [] } },
		});
		await writeFile(path, `${first}\n${unconfirmed}\n${second}\n`);
		await expect(JsonlStorage.open(directory, new NodeExecutionEnv({ cwd: directory }), context)).rejects.toThrow(
			"Confirmed record follows an unconfirmed tail",
		);
	});

	it("rejects non-increasing main commit sequences", async () => {
		const directory = await tempDirectory();
		const storage = await openStorage(directory);
		await createRoot(storage);
		const path = join(directory, "main.jsonl");
		await writeFile(path, await readFile(path), { flag: "a" });

		await expect(JsonlStorage.open(directory, new NodeExecutionEnv({ cwd: directory }), context)).rejects.toThrow(
			"Commit sequence does not strictly increase",
		);
	});

	it("rejects structurally invalid confirmed document content", async () => {
		const directory = await tempDirectory();
		const storage = await openStorage(directory);
		await createRoot(storage);
		const documentId = await storage.mintId<DocumentId>();
		await commitWrites(
			storage,
			[
				{
					type: "document.create",
					record: sessionDocument(documentId),
					content: { kind: "base", version: 1, value: {} },
				},
			],
			context,
		);
		const path = join(directory, `doc-${documentId}.jsonl`);
		const record = JSON.parse((await readFile(path, "utf8")).trim()) as {
			payload: { content: Record<string, unknown> };
		};
		delete record.payload.content.value;
		await writeFile(path, `${JSON.stringify(record)}\n`);

		await expect(JsonlStorage.open(directory, new NodeExecutionEnv({ cwd: directory }), context)).rejects.toThrow(
			"Invalid document content",
		);
	});

	it("rejects malformed complete main and sidecar lines", async () => {
		const mainDirectory = await tempDirectory();
		const mainStorage = await openStorage(mainDirectory);
		await createRoot(mainStorage);
		await writeFile(join(mainDirectory, "main.jsonl"), "{bad}\n", { flag: "a" });
		await expect(
			JsonlStorage.open(mainDirectory, new NodeExecutionEnv({ cwd: mainDirectory }), context),
		).rejects.toThrow("Malformed complete main.jsonl");

		const sidecarDirectory = await tempDirectory();
		const sidecarStorage = await openStorage(sidecarDirectory);
		await createRoot(sidecarStorage);
		await writeFile(join(sidecarDirectory, "doc-99.jsonl"), "{bad}\n");
		await expect(
			JsonlStorage.open(sidecarDirectory, new NodeExecutionEnv({ cwd: sidecarDirectory }), context),
		).rejects.toThrow("Malformed complete doc-99.jsonl");
	});
});

describe("JsonlStorage batches", () => {
	it("appends a batch's markers in one write and recovers a shorter prefix from a torn one", async () => {
		const directory = await tempDirectory();
		const storage = await openStorage(directory);
		await createRoot(storage);
		const documentId = await storage.mintId<DocumentId>();
		await commitWrites(
			storage,
			[
				{
					type: "document.create",
					record: sessionDocument(documentId),
					content: { kind: "base", version: 1, value: { n: 0 } },
				},
			],
			context,
		);
		const mainPath = join(directory, "main.jsonl");
		const before = (await readFile(mainPath, "utf8")).length;
		const entries = [
			await storage.mintId<EntryId>(),
			await storage.mintId<EntryId>(),
			await storage.mintId<EntryId>(),
		];
		const batches: StorageWrite[][] = entries.map((id, index) => [
			{ type: "entry", value: { id, conversationId: ROOT_CONVERSATION_ID, kind: "note" } },
			{
				type: "document.change",
				id: documentId,
				content: { kind: "delta", version: 1, ops: [["s", ["n"], index + 1]] },
			},
		]);
		// Reads wait for the append: a read started while it runs sees every batch durable.
		const result = storage.commit(batches, () => {}, context);
		const read = storage.entry(entries[2]!, context);
		expect(await result).toEqual({ kind: "stored", stored: 3 });
		expect(await read).toBeDefined();
		const main = await readFile(mainPath, "utf8");
		const markers = main
			.slice(before)
			.split("\n")
			.filter((line) => line.length > 0);
		expect(markers).toHaveLength(3);
		await storage.close(context);
		openStorages.delete(storage);

		// Torn inside the last marker: the two complete ones survive, and the third's sidecar record is unconfirmed.
		const tornAt = main.length - Math.floor(markers[2]!.length / 2);
		await writeFile(mainPath, main.slice(0, tornAt));
		const reopened = await openStorage(directory);
		expect(await reopened.entry(entries[0]!, context)).toBeDefined();
		expect(await reopened.entry(entries[1]!, context)).toBeDefined();
		expect(await reopened.entry(entries[2]!, context)).toBeUndefined();
		expect((await reopened.document(documentId, "current", context))?.value).toEqual({ n: 2 });
		const seq = await commitWrites(
			reopened,
			[{ type: "document.change", id: documentId, content: { kind: "delta", version: 1, ops: [["s", ["n"], 9]] } }],
			context,
		);
		expect(seq).toBe(5);
		const again = await openStorage(directory);
		expect((await again.document(documentId, "current", context))?.value).toEqual({ n: 9 });
	});
});

// #11939: a viewer opens a directory another process drives without repairing or reclaiming anything.
describe("JsonlStorage read-only open", () => {
	it("skips torn lines, unconfirmed tails, and due reclamation in memory without writing", async () => {
		const directory = await tempDirectory();
		const env = new InstrumentedEnv({ cwd: directory });
		const storage = await openStorage(directory, env);
		await createRoot(storage);
		const liveId = await storage.mintId<TaskId<JsonValue>>();
		const endedId = await storage.mintId<TaskId<JsonValue>>();
		await commitWrites(
			storage,
			[
				{ type: "task", value: pendingTask(liveId) },
				{ type: "task", value: pendingTask(endedId) },
			],
			context,
		);
		// The terminal task's sidecar stays behind: its reclamation is due at the next writable open.
		env.fail({ operation: "remove", call: 1, mode: "before" });
		await commitWrites(storage, [{ type: "task", value: terminalTask(endedId) }], context);
		env.clear();
		expect(await fileExists(join(directory, `task-${endedId}.jsonl`))).toBe(true);
		const unconfirmed = JSON.stringify({
			format: 1,
			type: "record",
			seq: 4,
			ordinal: 0,
			payload: { type: "task", value: pendingTask(liveId, "unconfirmed") },
		});
		await writeFile(join(directory, `task-${liveId}.jsonl`), `${unconfirmed}\n{"format":1`, { flag: "a" });
		await writeFile(join(directory, "main.jsonl"), '{"format":1,"type":"commit"', { flag: "a" });
		await writeFile(join(directory, `task-${liveId}.jsonl.reclaim`), "leftover");
		const before = await directoryBytes(directory);

		const viewer = await openStorage(directory, new NodeExecutionEnv({ cwd: directory }), { readOnly: true });
		expect(await viewer.task(liveId, context)).toEqual(pendingTask(liveId));
		expect(await viewer.task(endedId, context)).toEqual(terminalTask(endedId));
		await expect(
			commitWrites(viewer, [{ type: "task", value: pendingTask(liveId, "next") }], context),
		).rejects.toBeInstanceOf(JsonlStorageReadOnlyError);
		expect(await directoryBytes(directory)).toEqual(before);

		// A writable open still repairs the same files.
		await openStorage(directory);
		expect(await directoryBytes(directory)).not.toEqual(before);
		expect(await fileExists(join(directory, `task-${endedId}.jsonl`))).toBe(false);
		expect(await fileExists(join(directory, `task-${liveId}.jsonl.reclaim`))).toBe(false);
	});

	it("keeps a torn-only main file", async () => {
		const directory = await tempDirectory();
		await writeFile(join(directory, "main.jsonl"), '{"format":1,"type":"commit"');
		const viewer = await openStorage(directory, new NodeExecutionEnv({ cwd: directory }), { readOnly: true });
		expect(await viewer.conversation(ROOT_CONVERSATION_ID, context)).toBeUndefined();
		expect((await stat(join(directory, "main.jsonl"))).size).toBe(27);
	});

	it("creates no missing directory", async () => {
		const directory = join(await tempDirectory(), "missing");
		await expect(
			JsonlStorage.open(directory, new NodeExecutionEnv({ cwd: directory }), context, { readOnly: true }),
		).rejects.toThrow("directory listing");
		expect(await fileExists(directory)).toBe(false);
	});

	it("retries a recovery that raced a writer's commit, and fails on corruption at once", async () => {
		const directory = await tempDirectory();
		const writer = await openStorage(directory);
		await createRoot(writer);
		const taskId = await writer.mintId<TaskId<JsonValue>>();
		await commitWrites(writer, [{ type: "task", value: pendingTask(taskId) }], context);

		// The writer ends the task between the viewer's read of main.jsonl and of the task's sidecar, so the sidecar the
		// viewer's markers need is reclaimed when it reads it.
		const env = new RacingEnv(directory, `task-${taskId}.jsonl`, () =>
			commitWrites(writer, [{ type: "task", value: terminalTask(taskId) }], context),
		);
		const viewer = await openStorage(directory, env, { readOnly: true });
		expect(await viewer.task(taskId, context)).toEqual(terminalTask(taskId));
		expect(env.mainReads).toBe(2);

		// Missing confirmed data while main.jsonl stays the same is corruption: no retry.
		const brokenId = await writer.mintId<TaskId<JsonValue>>();
		await commitWrites(writer, [{ type: "task", value: pendingTask(brokenId) }], context);
		await writeFile(join(directory, `task-${brokenId}.jsonl`), "");
		const counting = new RacingEnv(directory, "none", async () => {});
		await expect(JsonlStorage.open(directory, counting, context, { readOnly: true })).rejects.toThrow(
			"Missing confirmed sidecar record",
		);
		expect(counting.mainReads).toBe(1);
	});
});

/** Runs `race` once, right before the first read of `file`, and counts reads of main.jsonl. */
class RacingEnv extends NodeExecutionEnv {
	mainReads = 0;
	private readonly file: string;
	private race: (() => Promise<unknown>) | undefined;

	constructor(directory: string, file: string, race: () => Promise<unknown>) {
		super({ cwd: directory });
		this.file = file;
		this.race = race;
	}

	override async readBinaryFile(path: string, readContext: Context): Promise<Result<Uint8Array, FileError>> {
		if (basename(path) === "main.jsonl") this.mainReads++;
		if (basename(path) === this.file && this.race !== undefined) {
			const race = this.race;
			this.race = undefined;
			await race();
		}
		return super.readBinaryFile(path, readContext);
	}
}
