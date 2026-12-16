// The sync protocol over stores with an outbox: slots created once, uploads from the outbox, pulls through
// `applyBatch()`, archives for stores whose outbox does not reach back, folds into snapshots. The stores hold a plain
// table: sync knows nothing of what a store keeps.
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BACKGROUND_CONTEXT, type Context } from "../../src/context/index.ts";
import { int, opt, str } from "../../src/contracts/index.ts";
import { openNodeSqliteDatabase } from "../../src/sqlite/node.ts";
import { type Backend, sqliteBackend } from "../../src/store/backend.ts";
import type { StagedWrite } from "../../src/store/step.ts";
import { type ChordStore, openStore, type Store } from "../../src/store/store.ts";
import { defineTable } from "../../src/store/table.ts";
import { TableChanges } from "../../src/store/table-changes.ts";
import { TableHandle } from "../../src/store/table-handle.ts";
import { prepareTables } from "../../src/store/table-migration.ts";
import {
	type BatchInfo,
	decodeBatch,
	encodeBatch,
	encodeSnapshot,
	FileSyncStateStore,
	FileSystemSyncRemote,
	FlushScheduler,
	foldSession,
	HistoryUnavailableError,
	LOG_START,
	LogFormatError,
	OutboxUnavailableError,
	pullSession,
	readOutbox,
	remoteHead,
	remoteHistory,
	type Seq,
	type SessionSyncMaintenance,
	type SyncFileSystem,
	type SyncState,
	type SyncStateStore,
	UnsyncedCommitsError,
	uploadSession,
} from "../../src/sync/index.ts";
import { tableOwner } from "../support.ts";
import { nodeFiles } from "./node-files.ts";

const context = BACKGROUND_CONTEXT;
const SESSION = "session-1";
const directories: string[] = [];
const stores: Store[] = [];

afterEach(async () => {
	for (const store of stores.splice(0)) await store.close(context);
	for (const directory of directories.splice(0)) await rm(directory, { recursive: true, force: true });
});

async function remote(files: SyncFileSystem = nodeFiles): Promise<FileSystemSyncRemote> {
	const directory = await mkdtemp(join(tmpdir(), "chord-sync-"));
	directories.push(directory);
	return new FileSystemSyncRemote(files, directory);
}

/**
 * `nodeFiles` recording the operations that put a file or a name on disk, with their paths below the latest remote's
 * root (`.` for the root itself).
 */
function recordingFiles(operations: string[]): SyncFileSystem {
	const below = (path: string) => relative(directories.at(-1)!, path) || ".";
	return {
		...nodeFiles,
		createDir: (path, options, ctx) => {
			operations.push(`createDir ${below(path)}`);
			return nodeFiles.createDir(path, options, ctx);
		},
		flushFile: (path, ctx) => {
			operations.push(`flushFile ${below(path)}`);
			return nodeFiles.flushFile(path, ctx);
		},
		renameFile: (source, destination, ctx) => {
			operations.push(`rename ${below(destination)}`);
			return nodeFiles.renameFile(source, destination, ctx);
		},
		flushDir: (path, ctx) => {
			operations.push(`flushDir ${below(path)}`);
			return nodeFiles.flushDir(path, ctx);
		},
	};
}

/** `nodeFiles` counting the readers it opens and closes: a body left open shows without waiting for GC. */
function countingFiles(): { readonly files: SyncFileSystem; readonly readers: { opened: number; closed: number } } {
	const readers = { opened: 0, closed: 0 };
	const files: SyncFileSystem = {
		...nodeFiles,
		openBinaryReader: async (path, options, ctx) => {
			const result = await nodeFiles.openBinaryReader(path, options, ctx);
			if (!result.ok) return result;
			readers.opened++;
			const reader = result.value;
			const close = (closeContext: Context) => {
				readers.closed++;
				return reader.close(closeContext);
			};
			return { ok: true, value: { ...reader, close } };
		},
	};
	return { files, readers };
}

/** A backend over the SQLite file at `path`, `:memory:` by default. */
async function backend(path = ":memory:"): Promise<Backend> {
	return sqliteBackend(await openNodeSqliteDatabase(path));
}

/** A store with its outbox on. */
async function sessionStore(path = ":memory:"): Promise<Store> {
	return openStore(await backend(path), context, { outbox: true });
}

/** The table every copy writes: a counter per id. */
const Counts = defineTable("counts", {
	version: 1,
	columns: { id: str(), n: int(), pad: opt(str()) },
	key: ["id"],
});
const TABLE = "app.sync:counts";
const OPEN = { admit: () => true, adopt: () => {} };

/** One batch of the test's history: rows to put. */
type Rows = readonly { readonly id: string; readonly n: number; readonly pad?: string }[];

/** Commits each batch of rows to `store`, preparing the table first (its creation is a commit of its own). */
async function commitAll(store: Store, batches: readonly Rows[]): Promise<void> {
	const chord = store as ChordStore;
	await prepareTables([{ definition: Counts, table: TABLE }], chord, OPEN, "app.sync", context);
	const handle = new TableHandle(Counts, TABLE, chord, tableOwner());
	for (const rows of batches) {
		const staged: StagedWrite[] = [];
		const changes = new TableChanges(handle, staged);
		for (const row of rows) changes.put(row);
		await chord.commit(staged, OPEN, context);
	}
}

/** What a copy holds, as one comparable value: every part of its export. */
async function reads(store: Store): Promise<unknown[]> {
	const parts: unknown[] = [];
	for await (const part of store.export(context)) parts.push(part);
	return parts;
}

class MemoryState implements SyncStateStore {
	readonly states = new Map<string, SyncState>();
	async get(sessionId: string, _context: Context): Promise<SyncState | undefined> {
		return this.states.get(sessionId);
	}
	async set(sessionId: string, state: SyncState, _context: Context): Promise<void> {
		this.states.set(sessionId, state);
	}
	async delete(sessionId: string, _context: Context): Promise<void> {
		this.states.delete(sessionId);
	}
}

/** `store` with some methods replaced: the remote keeps private fields, so the rest stay bound to it. */
function overriding(store: FileSystemSyncRemote, overrides: Partial<SessionSyncMaintenance>): SessionSyncMaintenance {
	return new Proxy(store, {
		get(target, property) {
			const own = (overrides as Record<PropertyKey, unknown>)[property];
			if (own !== undefined) return own;
			const value = Reflect.get(target, property, target);
			return typeof value === "function" ? value.bind(target) : value;
		},
	});
}

const tracked = (store: Store): Store => {
	stores.push(store);
	return store;
};

/**
 * One device with its copy of a session, which it continues as its own. A copy starts empty: its first pull restores
 * it into a fresh backend, or its first commit opens a store with an outbox.
 */
function device(name: string, remoteStore: FileSystemSyncRemote) {
	const state = new MemoryState();
	const copies = new Map<string, Store>();
	const self = {
		name,
		state,
		/** The copy's store, opened on first use. */
		async store(sessionId = SESSION): Promise<Store> {
			let store = copies.get(sessionId);
			if (store === undefined) {
				store = tracked(await sessionStore());
				copies.set(sessionId, store);
			}
			return store;
		},
		has: (sessionId = SESSION) => copies.has(sessionId),
		async commit(batches: readonly Rows[], sessionId = SESSION): Promise<void> {
			await commitAll(await self.store(sessionId), batches);
		},
		async upload(sessionId = SESSION) {
			return uploadSession({
				sessionId,
				device: name,
				source: await self.store(sessionId),
				store: remoteStore,
				state,
				context,
			});
		},
		async pull(sessionId = SESSION): Promise<Seq> {
			const existing = copies.get(sessionId);
			const result = await pullSession({
				sessionId,
				store: remoteStore,
				local:
					existing === undefined
						? { kind: "empty", backend: await backend() }
						: { kind: "store", store: existing },
				state,
				context,
			});
			if (existing === undefined) copies.set(sessionId, tracked(result.store));
			return result.head;
		},
		/** Drops the copy, as a host does before restoring it fresh. */
		async forget(sessionId = SESSION): Promise<void> {
			const store = copies.get(sessionId);
			copies.delete(sessionId);
			await state.delete(sessionId, context);
			if (store !== undefined) {
				stores.splice(stores.indexOf(store), 1);
				await store.close(context);
			}
		},
		/** Renames a copy: the new session id has no remote history, so no sync state either. */
		rename(from: string, to: string): void {
			const store = copies.get(from)!;
			copies.delete(from);
			copies.set(to, store);
			state.states.delete(from);
		},
	};
	return self;
}

/** Ten batches of rows: new ids and updates of earlier ones. */
function seedBatches(): Rows[] {
	return [
		[{ id: "a", n: 1 }],
		[
			{ id: "b", n: 1 },
			{ id: "c", n: 1 },
		],
		[{ id: "a", n: 2 }],
		[{ id: "d", n: 1 }],
		[{ id: "b", n: 2 }],
		[{ id: "e", n: 1 }],
		[{ id: "a", n: 3 }],
		[{ id: "f", n: 1 }],
		[
			{ id: "g", n: 1 },
			{ id: "c", n: 2 },
		],
		[{ id: "h", n: 1 }],
	];
}

/** One row a single device adds. */
const entry = (id: number): Rows => [{ id: `x${id}`, n: id }];

const slot = (after: number, to: number, device: string): BatchInfo => ({
	after: after,
	to: to,
	device,
});

describe("batches", () => {
	it("round-trip outbox commits through gzip JSON lines", async () => {
		const store = tracked(await sessionStore());
		await commitAll(store, seedBatches());
		const commits = await readOutbox(store, LOG_START, 1000, context);
		expect(commits.length).toBeGreaterThan(0);
		const decoded = [];
		for await (const commit of decodeBatch(encodeBatch(commits))) decoded.push(commit);
		expect(decoded).toEqual(commits);
	});
});

describe("remoteHistory", () => {
	const listing = {
		batches: [{ ...slot(0, 4, "a"), folded: true as const }, slot(4, 10, "a"), slot(10, 12, "b")],
		snapshots: [4],
	};

	it("restores from the newest snapshot along the chain of slots", () => {
		expect(remoteHistory(listing)).toEqual({ snapshot: 4, batches: [slot(4, 10, "a"), slot(10, 12, "b")], head: 12 });
		expect(remoteHead(listing)).toBe(12);
		expect(remoteHistory({ batches: [], snapshots: [] })).toEqual({ batches: [], head: 0 });
	});

	it("continues a copy from its head, also from inside a batch", () => {
		expect(remoteHistory(listing, 4)).toEqual({
			batches: [slot(4, 10, "a"), slot(10, 12, "b")],
			head: 12,
		});
		expect(remoteHistory(listing, 7)).toEqual({
			batches: [slot(4, 10, "a"), slot(10, 12, "b")],
			head: 12,
		});
		expect(remoteHistory(listing, 12)).toEqual({ batches: [], head: 12 });
	});

	it("restores from the newest archive slot along the chain, past an older snapshot; a copy gets the chain as it is", () => {
		const archived = { ...slot(10, 12, "b"), archive: true as const };
		const withArchive = { ...listing, batches: [...listing.batches.slice(0, 2), archived, slot(12, 15, "b")] };
		expect(remoteHistory(withArchive)).toEqual({ batches: [archived, slot(12, 15, "b")], head: 15 });
		expect(remoteHistory(withArchive, 4)).toEqual({
			batches: [slot(4, 10, "a"), archived, slot(12, 15, "b")],
			head: 15,
		});
	});
});

describe("syncing a session between devices", () => {
	it("uploads what was committed since the last upload, trims the outbox, and uploads nothing when nothing was", async () => {
		const store = await remote();
		const laptop = device("laptop", store);
		const batches = seedBatches();
		await laptop.commit(batches.slice(0, 4));
		const four = (await laptop.store()).lastSeq;
		expect(await laptop.upload()).toEqual({ type: "uploaded", head: four });
		expect((await laptop.store()).outbox!.floor).toBe(four);
		expect(await laptop.upload()).toEqual({ type: "idle" });
		await laptop.commit(batches.slice(4));
		const ten = (await laptop.store()).lastSeq;
		expect(await laptop.upload()).toEqual({ type: "uploaded", head: ten });
		expect((await store.list(SESSION, context)).batches).toEqual([
			slot(0, four, "laptop"),
			slot(four, ten, "laptop"),
		]);
	});

	it("hands a session back and forth: each device continues it as its own", async () => {
		const store = await remote();
		const laptop = device("laptop", store);
		const phone = device("phone", store);
		const batches = seedBatches();
		await laptop.commit(batches.slice(0, 5));
		await laptop.upload();

		expect(await phone.pull()).toBe((await laptop.store()).lastSeq);
		expect(await reads(await phone.store())).toEqual(await reads(await laptop.store()));
		await phone.commit(batches.slice(5, 7));
		expect((await phone.upload()).type).toBe("uploaded");

		await laptop.pull();
		expect(await reads(await laptop.store())).toEqual(await reads(await phone.store()));
		await laptop.commit(batches.slice(7));
		expect((await laptop.upload()).type).toBe("uploaded");
		await phone.pull();
		expect(await reads(await phone.store())).toEqual(await reads(await laptop.store()));
		expect((await store.list(SESSION, context)).batches.map((batch) => batch.device)).toEqual([
			"laptop",
			"phone",
			"laptop",
		]);
	});

	it("keeps a copy that only pulls in step, with nothing left to upload", async () => {
		const store = await remote();
		const laptop = device("laptop", store);
		const viewer = device("viewer", store);
		for (const writes of seedBatches()) {
			await laptop.commit([writes]);
			await laptop.upload();
			await viewer.pull();
		}
		expect(await reads(await viewer.store())).toEqual(await reads(await laptop.store()));
		expect(await viewer.upload()).toEqual({ type: "idle" });
	});

	for (const [first, second] of [
		["phone", "laptop"],
		["laptop", "phone"],
	] as const) {
		it(`lets the ${first} keep the session when both continued it and the ${first} uploaded first`, async () => {
			const store = await remote();
			const devices = { laptop: device("laptop", store), phone: device("phone", store) };
			const batches = seedBatches();
			await devices.laptop.commit(batches.slice(0, 5));
			await devices.laptop.upload();
			await devices.phone.pull();
			const shared = (await devices.laptop.store()).lastSeq;
			// Both continue without hearing from each other.
			await devices.laptop.commit(batches.slice(5, 7));
			await devices.phone.commit([entry(100)]);

			const winner = devices[first];
			const loser = devices[second];
			expect((await winner.upload()).type).toBe("uploaded");
			expect(await loser.upload()).toEqual({ type: "diverged", at: shared });
			await expect(loser.pull()).rejects.toThrow(UnsyncedCommitsError);

			// The loser's copy becomes a new session, uploaded whole as an archive (its outbox was trimmed through
			// `shared`); the session restores fresh on that device.
			loser.rename(SESSION, "fork-1");
			const forked = await loser.store("fork-1");
			expect(await loser.upload("fork-1")).toEqual({ type: "uploaded", head: forked.lastSeq });
			expect((await store.list("fork-1", context)).batches[0]).toMatchObject({ after: 0, archive: true });
			const fork = device(second, store);
			await fork.pull("fork-1");
			expect(await reads(await fork.store("fork-1"))).toEqual(await reads(forked));
			await loser.pull();
			expect(await reads(await loser.store())).toEqual(await reads(await winner.store()));
		});
	}

	it("goes on after an upload whose response was lost", async () => {
		const store = await remote();
		const laptop = device("laptop", store);
		const replica = device("replica", store);
		const batches = seedBatches();
		await laptop.commit(batches.slice(0, 5));
		await laptop.upload();
		const five = (await laptop.store()).lastSeq;
		const bookmark = await laptop.state.get(SESSION, context);
		expect(bookmark?.syncedHead).toBe(five);
		await laptop.commit(batches.slice(5, 7));
		const seven = (await laptop.store()).lastSeq;
		// The remote creates the slot, but its response is lost: no sync state is written, nothing is trimmed.
		const lossy: SessionSyncMaintenance = overriding(store, {
			putBatch: async (...args: Parameters<FileSystemSyncRemote["putBatch"]>) => {
				await store.putBatch(...args);
				throw new Error("response lost");
			},
		});
		await expect(
			uploadSession({
				sessionId: SESSION,
				device: "laptop",
				source: await laptop.store(),
				store: lossy,
				state: laptop.state,
				context,
			}),
		).rejects.toThrow("response lost");
		expect(await laptop.state.get(SESSION, context)).toEqual(bookmark);
		await laptop.commit(batches.slice(7));
		const ten = (await laptop.store()).lastSeq;
		expect(await laptop.upload()).toEqual({ type: "uploaded", head: ten });
		expect((await store.list(SESSION, context)).batches).toEqual([
			slot(0, five, "laptop"),
			slot(five, seven, "laptop"),
			slot(seven, ten, "laptop"),
		]);
		await replica.pull();
		expect(await reads(await replica.store())).toEqual(await reads(await laptop.store()));
	});

	it("reports a remote that lost the session's history as remote_empty, and starts over from a full copy", async () => {
		const laptop = device("laptop", await remote());
		await laptop.commit(seedBatches().slice(0, 4));
		await laptop.upload();
		const synced = (await laptop.store()).lastSeq;
		await laptop.commit(seedBatches().slice(4));
		// The remote's copy was deleted while the bookmark still says `synced`.
		const emptied = await remote();
		const upload = () =>
			laptop.store().then((source) =>
				uploadSession({
					sessionId: SESSION,
					device: "laptop",
					source,
					store: emptied,
					state: laptop.state,
					context,
				}),
			);
		expect(await upload()).toEqual({ type: "remote_empty", at: synced });
		// The host forgets the bookmark: the next upload is the whole store, as an archive (the outbox was trimmed).
		await laptop.state.delete(SESSION, context);
		const source = await laptop.store();
		expect(await upload()).toEqual({ type: "uploaded", head: source.lastSeq });
		expect((await emptied.list(SESSION, context)).batches).toEqual([
			{ ...slot(0, source.lastSeq, "laptop"), archive: true },
		]);
		const replica = device("replica", emptied);
		await replica.pull();
		expect(await reads(await replica.store())).toEqual(await reads(source));
	});

	it("reports a slot the remote refuses for good, keeping its bookmark and outbox", async () => {
		const store = await remote();
		const laptop = device("laptop", store);
		await laptop.commit(seedBatches().slice(0, 3));
		const refusing = overriding(store, {
			putBatch: async () => ({ type: "refused", reason: "next_id_regression" }),
		});
		const source = await laptop.store();
		expect(
			await uploadSession({
				sessionId: SESSION,
				device: "laptop",
				source,
				store: refusing,
				state: laptop.state,
				context,
			}),
		).toEqual({ type: "refused", reason: "next_id_regression" });
		expect(await laptop.state.get(SESSION, context)).toBeUndefined();
		expect(source.outbox!.floor).toBe(0);
		// Nothing was written: the remote that accepts takes the same slot.
		expect((await laptop.upload()).type).toBe("uploaded");
	});

	it("refuses to upload a copy that lost uploaded commits, and pulls them back", async () => {
		const store = await remote();
		const batches = seedBatches();
		const laptop = device("laptop", store);
		await laptop.commit(batches.slice(0, 7));
		await laptop.upload();
		const uploaded = (await laptop.store()).lastSeq;
		// A power loss kept only the first commits: a store that holds less than the sync state says.
		const survived = tracked(await sessionStore());
		await commitAll(survived, batches.slice(0, 5));
		const upload = () =>
			uploadSession({ sessionId: SESSION, device: "laptop", source: survived, store, state: laptop.state, context });
		expect(await upload()).toEqual({ type: "behind", head: survived.lastSeq, syncedHead: uploaded });

		await pullSession({
			sessionId: SESSION,
			store,
			local: { kind: "store", store: survived },
			state: laptop.state,
			context,
		});
		expect(await reads(survived)).toEqual(await reads(await laptop.store()));
		await commitAll(survived, batches.slice(7));
		expect((await upload()).type).toBe("uploaded");
	});

	it("creates slots only where the history ends", async () => {
		const store = await remote();
		const batches = seedBatches();
		const laptop = device("laptop", store);
		await laptop.commit(batches.slice(0, 5));
		await laptop.upload();
		const head = (await laptop.store()).lastSeq;
		// A copy that believes it shares 1 with the remote: no slot starts there, and the history ends further on.
		const desktop = device("desktop", store);
		await desktop.commit(batches.slice(0, 2));
		await desktop.state.set(SESSION, { syncedHead: 1 }, context);
		const commits = await readOutbox(await desktop.store(), 1, 100, context);
		expect(
			await store.putBatch(SESSION, 1, commits.at(-1)!.seq, "desktop", await encodeBatch(commits), context),
		).toEqual({ type: "not_head", head });
		expect(await desktop.upload()).toEqual({ type: "diverged", at: 1 });
		expect((await store.list(SESSION, context)).batches).toEqual([slot(0, head, "laptop")]);
	});

	it("resumes a pull that stopped inside a batch", async () => {
		const store = await remote();
		const laptop = device("laptop", store);
		await laptop.commit(seedBatches().slice(0, 3));
		await laptop.upload();
		await laptop.commit(seedBatches().slice(3));
		await laptop.upload();

		// The viewer applied the first batch, then lost the connection while reading the second.
		const viewer = device("viewer", store);
		const flaky: SessionSyncMaintenance = overriding(store, {
			getBatch: async (sessionId: string, after: Seq, ctx: Context) => {
				if (after > 0) throw new Error("connection lost");
				return store.getBatch(sessionId, after, ctx);
			},
		});
		const local = tracked(await openStore(await backend(), context, { outbox: true }));
		await expect(
			pullSession({
				sessionId: SESSION,
				store: flaky,
				local: { kind: "store", store: local },
				state: viewer.state,
				context,
			}),
		).rejects.toThrow("connection lost");
		expect(local.lastSeq).toBeGreaterThan(0);
		// The commits past what it shares are the remote's, not its own: nothing to upload, and the pull resumes.
		expect(
			await uploadSession({
				sessionId: SESSION,
				device: "viewer",
				source: local,
				store,
				state: viewer.state,
				context,
			}),
		).toEqual({ type: "idle" });
		await pullSession({
			sessionId: SESSION,
			store,
			local: { kind: "store", store: local },
			state: viewer.state,
			context,
		});
		expect(await reads(local)).toEqual(await reads(await laptop.store()));
	});

	it("counts nothing as the remote's after a pull that failed while reading a body", async () => {
		const store = await remote();
		const laptop = device("laptop", store);
		await laptop.commit(seedBatches().slice(0, 3));
		await laptop.upload();
		await laptop.commit(seedBatches().slice(3));
		await laptop.upload();

		// The viewer applied the first batch; the second body failed once it was being read.
		const viewer = device("viewer", store);
		const failing: SessionSyncMaintenance = overriding(store, {
			getBatch: async (sessionId: string, after: Seq, ctx: Context) => {
				if (after === 0) return store.getBatch(sessionId, after, ctx);
				return {
					[Symbol.asyncIterator]: () => ({
						next: () => Promise.reject(new Error("connection lost")),
					}),
				};
			},
		});
		const local = tracked(await openStore(await backend(), context, { outbox: true }));
		await expect(
			pullSession({
				sessionId: SESSION,
				store: failing,
				local: { kind: "store", store: local },
				state: viewer.state,
				context,
			}),
		).rejects.toThrow("connection lost");
		const pulled = local.lastSeq;
		expect(await viewer.state.get(SESSION, context)).toEqual({ syncedHead: pulled });
		// Reviewers' reproduction (Astra, Fable, 2026-11-27): a commit of the viewer's own counted as the remote's, the
		// upload answered idle, and the next pull trimmed it without uploading it.
		await commitAll(local, seedBatches().slice(0, 1));
		expect(
			await uploadSession({
				sessionId: SESSION,
				device: "viewer",
				source: local,
				store,
				state: viewer.state,
				context,
			}),
		).toEqual({ type: "diverged", at: pulled });
	});

	it("answers behind when the store lost uploaded commits and committed again past the bookmark", async () => {
		const store = await remote();
		const laptop = device("laptop", store);
		const batches = seedBatches();
		await laptop.commit(batches.slice(0, 6));
		await laptop.upload();
		const six = (await laptop.store()).lastSeq;
		// Reviewer's reproduction (Fable, 2026-11-27): a power loss under synchronous = NORMAL brought the store back
		// with its first four commits and the outbox untrimmed; the copy then committed three others, past the
		// bookmark, and the upload sent the last of them on top of the remote's sixth, which the copy no longer had.
		const lost = tracked(await openStore(await backend(), context, { outbox: true }));
		await commitAll(lost, batches.slice(0, 4));
		await commitAll(lost, [[{ id: "y", n: 9 }], [{ id: "z", n: 9 }], [{ id: "w", n: 9 }]]);
		expect(lost.lastSeq).toBeGreaterThan(six);
		expect(
			await uploadSession({
				sessionId: SESSION,
				device: "laptop",
				source: lost,
				store,
				state: laptop.state,
				context,
			}),
		).toEqual({ type: "behind", head: lost.lastSeq, syncedHead: six });
	});

	it("refuses a batch body that does not end at its slot's end, applying nothing past it", async () => {
		const laptop = device("laptop", await remote());
		await laptop.commit(seedBatches().slice(0, 3));
		const commits = await readOutbox(await laptop.store(), 0, 100, context);
		for (const [to, body] of [
			// Reviewer's reproduction (Astra, 2026-11-27): a slot advertised as ending at the first commit held two, and
			// the restore ended at the second, history the remote's slots do not have.
			[commits[0]!.seq, commits.slice(0, 2)],
			// A body that stops before its slot's end.
			[commits[2]!.seq, commits.slice(0, 2)],
		] as const) {
			const store = await remote();
			await store.putBatch(SESSION, 0, to, "laptop", encodeBatch(body), context);
			const local = tracked(await openStore(await backend(), context, { outbox: true }));
			await expect(
				pullSession({
					sessionId: SESSION,
					store,
					local: { kind: "store", store: local },
					state: new MemoryState(),
					context,
				}),
			).rejects.toThrow(LogFormatError);
			// No commit past the slot's end reached the copy.
			expect(local.lastSeq).toBeLessThanOrEqual(to);
		}
	});

	it("refuses a store archive that does not end at its slot's end", async () => {
		const laptop = device("laptop", await remote());
		await laptop.commit(seedBatches().slice(0, 3));
		const source = await laptop.store();
		const store = await remote();
		await store.putBatch(SESSION, 0, source.lastSeq - 1, "laptop", encodeSnapshot(source.export(context)), context, {
			archive: true,
		});
		await expect(
			pullSession({
				sessionId: SESSION,
				store,
				local: { kind: "empty", backend: await backend() },
				state: new MemoryState(),
				context,
			}),
		).rejects.toThrow(LogFormatError);
	});

	it("folds the history into a snapshot that restores the session, and keeps its slots taken", async () => {
		const store = await remote();
		const laptop = device("laptop", store);
		const stale = device("stale", store);
		const replica = device("replica", store);
		for (const [index, writes] of seedBatches().entries()) {
			await laptop.commit([writes]);
			await laptop.upload();
			if (index === 3) await stale.pull();
		}
		const head = (await laptop.store()).lastSeq;
		expect(await foldSession({ sessionId: SESSION, store, scratch: await backend(), context })).toBe(head);
		expect((await store.list(SESSION, context)).snapshots).toEqual([head]);

		await replica.pull();
		expect(await reads(await replica.store())).toEqual(await reads(await laptop.store()));
		// A copy behind the fold cannot continue through folded batches: it restores instead.
		const at = (await stale.store()).lastSeq;
		await expect(stale.pull()).rejects.toThrow(HistoryUnavailableError);
		// Nor can it take a folded slot: its own commits are a different history.
		await stale.commit([entry(300)]);
		expect(await stale.upload()).toEqual({ type: "diverged", at });
		await stale.forget();
		await stale.pull();
		expect(await reads(await stale.store())).toEqual(await reads(await laptop.store()));

		// Uploads go on after the fold, and the replica follows them; so does a second fold and a fresh restore.
		await laptop.commit([entry(100), entry(101)]);
		await laptop.upload();
		await laptop.commit([entry(102)]);
		await laptop.upload();
		await replica.pull();
		expect(await reads(await replica.store())).toEqual(await reads(await laptop.store()));
		expect(await foldSession({ sessionId: SESSION, store, scratch: await backend(), context })).toBe(
			(await laptop.store()).lastSeq,
		);
		const restored = device("restored", store);
		await restored.pull();
		expect(await reads(await restored.store())).toEqual(await reads(await laptop.store()));
	});

	it("reports a batch that vanished while folding", async () => {
		const store = await remote();
		const laptop = device("laptop", store);
		for (const writes of seedBatches().slice(0, 3)) {
			await laptop.commit([writes]);
			await laptop.upload();
		}
		const vanishing: SessionSyncMaintenance = overriding(store, {
			getBatch: async () => undefined,
		});
		await expect(
			foldSession({ sessionId: SESSION, store: vanishing, scratch: await backend(), context }),
		).rejects.toThrow(HistoryUnavailableError);
	});

	it("refuses a store without an outbox", async () => {
		const store = await remote();
		const plain = tracked(await openStore(await backend(), context));
		await expect(
			uploadSession({
				sessionId: SESSION,
				device: "laptop",
				source: plain,
				store,
				state: new MemoryState(),
				context,
			}),
		).rejects.toThrow(OutboxUnavailableError);
	});

	it("uploads an archive first for a session whose outbox was turned on late", async () => {
		const store = await remote();
		const directory = await mkdtemp(join(tmpdir(), "chord-sync-late-"));
		directories.push(directory);
		const file = join(directory, "session.sqlite");
		const before = await openStore(await backend(file), context);
		await commitAll(before, seedBatches().slice(0, 4));
		await before.close(context);
		// Reopening with the outbox turns it on from the current head: the earlier commits are not in it.
		const source = tracked(await openStore(await backend(file), context, { outbox: true }));
		expect(source.outbox!.floor).toBe(source.lastSeq);
		await commitAll(source, seedBatches().slice(4));
		const state = new MemoryState();
		expect(await uploadSession({ sessionId: SESSION, device: "laptop", source, store, state, context })).toEqual({
			type: "uploaded",
			head: source.lastSeq,
		});
		expect((await store.list(SESSION, context)).batches).toEqual([
			{ ...slot(0, source.lastSeq, "laptop"), archive: true },
		]);
		const replica = device("replica", store);
		await replica.pull();
		expect(await reads(await replica.store())).toEqual(await reads(source));
	});

	it("goes on from a full state after the outbox was turned off and on again", async () => {
		const store = await remote();
		const directory = await mkdtemp(join(tmpdir(), "chord-sync-gap-"));
		directories.push(directory);
		const file = join(directory, "session.sqlite");
		const state = new MemoryState();
		const upload = (source: Store) =>
			uploadSession({ sessionId: SESSION, device: "laptop", source, store, state, context });
		const first = await openStore(await backend(file), context, { outbox: true });
		await commitAll(first, seedBatches().slice(0, 4));
		const synced = first.lastSeq;
		expect(await upload(first)).toEqual({ type: "uploaded", head: synced });
		await first.close(context);
		// A replica in step with the remote now.
		const replica = device("replica", store);
		await replica.pull();

		// Off: the outbox's commits are dropped, and the store commits on without one.
		const off = await openStore(await backend(file), context, { outbox: false });
		await commitAll(off, seedBatches().slice(4, 7));
		await off.close(context);
		// On again: the outbox starts at the store's head, past what the remote holds.
		const source = tracked(await openStore(await backend(file), context, { outbox: true }));
		expect(source.outbox!.floor).toBeGreaterThan(synced);
		expect(await upload(source)).toEqual({ type: "uploaded", head: source.lastSeq });
		expect((await store.list(SESSION, context)).batches.at(-1)).toEqual({
			...slot(synced, source.lastSeq, "laptop"),
			archive: true,
		});

		// Commits after it are batches again.
		const archived = source.lastSeq;
		await commitAll(source, seedBatches().slice(7));
		expect(await upload(source)).toEqual({ type: "uploaded", head: source.lastSeq });
		expect((await store.list(SESSION, context)).batches.at(-1)).toEqual(slot(archived, source.lastSeq, "laptop"));

		// A restore starts from the archive slot; a copy behind it cannot apply it and restores fresh.
		const fresh = device("fresh", store);
		await fresh.pull();
		expect(await reads(await fresh.store())).toEqual(await reads(source));
		await expect(replica.pull()).rejects.toThrow(HistoryUnavailableError);

		// Folding covers every slot, also those before the archive slot, and restores the same.
		expect(await foldSession({ sessionId: SESSION, store, scratch: await backend(), context })).toBe(source.lastSeq);
		expect((await store.list(SESSION, context)).batches.every((batch) => batch.folded === true)).toBe(true);
		const folded = device("folded", store);
		await folded.pull();
		expect(await reads(await folded.store())).toEqual(await reads(source));
	});

	it("finds its own slots when its sync state is lost, and goes on from a full state after them", async () => {
		const store = await remote();
		const directory = await mkdtemp(join(tmpdir(), "chord-sync-lost-"));
		directories.push(directory);
		const file = join(directory, "session.sqlite");
		const first = await openStore(await backend(file), context, { outbox: true });
		await commitAll(first, seedBatches().slice(0, 4));
		const upload = (source: Store, state: MemoryState) =>
			uploadSession({ sessionId: SESSION, device: "laptop", source, store, state, context });
		await upload(first, new MemoryState());
		await first.close(context);
		const off = await openStore(await backend(file), context, { outbox: false });
		await commitAll(off, seedBatches().slice(4));
		await off.close(context);
		const source = tracked(await openStore(await backend(file), context, { outbox: true }));
		// No sync state: the archive at 0 finds this device's slot, and the next archive goes after it.
		expect(await upload(source, new MemoryState())).toEqual({ type: "uploaded", head: source.lastSeq });
		const fresh = device("fresh", store);
		await fresh.pull();
		expect(await reads(await fresh.store())).toEqual(await reads(source));
	});
});

describe("remote bodies", () => {
	it("closes a body's file at its end, and on return() also before the first read", async () => {
		const { files, readers } = countingFiles();
		const store = await remote(files);
		const source = tracked(await sessionStore());
		await commitAll(source, seedBatches().slice(0, 2));
		await uploadSession({ sessionId: SESSION, device: "laptop", source, store, state: new MemoryState(), context });

		const read = (await store.getBatch(SESSION, LOG_START, context))!;
		let commits = 0;
		for await (const _ of decodeBatch(read)) commits++;
		expect(commits).toBeGreaterThan(0);
		expect(readers).toEqual({ opened: 1, closed: 1 });

		const unread = (await store.getBatch(SESSION, LOG_START, context))!;
		expect(readers).toEqual({ opened: 2, closed: 1 });
		await unread[Symbol.asyncIterator]().return!();
		await unread[Symbol.asyncIterator]().return!();
		expect(readers).toEqual({ opened: 2, closed: 2 });
		expect(await unread[Symbol.asyncIterator]().next()).toEqual({ done: true, value: undefined });
	});

	it("closes a body a pull read and then refused", async () => {
		const { files, readers } = countingFiles();
		const store = await remote(files);
		const laptop = device("laptop", store);
		await laptop.commit(seedBatches().slice(0, 2));
		await laptop.upload();
		const replica = device("replica", store);
		await replica.pull();
		// An archive slot after the replica's head: a full state, which does not apply on top of its store.
		const head = remoteHead(await store.list(SESSION, context));
		await store.putBatch(SESSION, head, head + 1, "laptop", encodeBatch([]), context, { archive: true });

		await expect(replica.pull()).rejects.toThrow(HistoryUnavailableError);
		expect(readers.opened).toBeGreaterThan(1);
		expect(readers.closed).toBe(readers.opened);
	});
});

// Each test moves megabytes through gzip and SQLite: about 2 s on a CI runner, over 5 s when the suite loads it.
describe("upload cost", () => {
	/** Counts the reads of `store`'s outbox from now on. */
	function countReads(store: Store): { count: number } {
		const reads = { count: 0 };
		const outbox = store.outbox!;
		const read = outbox.read.bind(outbox);
		outbox.read = (after, limit, ctx) => {
			reads.count++;
			return read(after, limit, ctx);
		};
		return reads;
	}

	it("reads a small batch once and encodes each commit once, also over several pages", async () => {
		// Reviewers (Opus, Fable, 2026-11-27): each commit was stringified up to five times and the outbox read twice.
		const small = device("laptop", await remote());
		await small.commit(seedBatches().slice(0, 5));
		const reads = countReads(await small.store());
		await small.upload();
		// The batch's read (its lines in hand, no second read for the body), the fingerprint's, the one finding nothing left.
		expect(reads.count).toBe(3);

		const many = device("laptop", await remote());
		const commits = 250;
		await many.commit(Array.from({ length: commits }, (_, i) => entry(i)));
		const stringify = vi.spyOn(JSON, "stringify");
		try {
			await many.upload();
			// Each commit encoded once (the range's read is the body's), plus the slot and head files and the
			// fingerprint's line. Reading the range again for the body held each batch twice (apps/p3/bench/backup.ts).
			expect(stringify.mock.calls.length).toBeLessThanOrEqual(commits + 10);
		} finally {
			stringify.mockRestore();
		}
	});

	it("reads at most ten large commits before it knows their size", async () => {
		// A first read of 100 commits of 256 KiB held about 200 MiB for a moment (apps/p3/bench/backup.ts).
		const big = device("laptop", await remote());
		await big.commit(Array.from({ length: 40 }, (_, n) => [{ id: `big${n}`, n, pad: "x".repeat(256 * 1024) }]));
		const store = await big.store();
		const outbox = store.outbox!;
		const read = outbox.read.bind(outbox);
		const limits: number[] = [];
		outbox.read = (after, limit, ctx) => {
			limits.push(limit);
			return read(after, limit, ctx);
		};
		expect(await big.upload()).toEqual({ type: "uploaded", head: store.lastSeq });
		expect(Math.max(...limits)).toBeLessThanOrEqual(10);
	});
});

describe("bounded memory", { timeout: 30_000 }, () => {
	/** Rows of `size` characters each, one per commit: about `count * size` bytes of history. */
	function bigBatches(count: number, size: number): Rows[] {
		return Array.from({ length: count }, (_, index) => [{ id: `big${index}`, n: index, pad: "x".repeat(size) }]);
	}

	it("ends a batch at BATCH_BYTES, so a large history uploads in several slots", async () => {
		const store = await remote();
		const laptop = device("laptop", store);
		// 24 commits of ~1 MB: about three batches of BATCH_BYTES (8 MB).
		await laptop.commit(bigBatches(24, 1024 * 1024));
		expect(await laptop.upload()).toEqual({ type: "uploaded", head: (await laptop.store()).lastSeq });
		const slots = (await store.list(SESSION, context)).batches;
		expect(slots.length).toBeGreaterThanOrEqual(3);
		for (const [index, slot] of slots.entries()) if (index > 0) expect(slot.after).toBe(slots[index - 1]!.to);
		const replica = device("replica", store);
		await replica.pull();
		expect(await reads(await replica.store())).toEqual(await reads(await laptop.store()));
	});

	it("applies a large batch in chunks of APPLY_BYTES, and a pull stopped between them resumes", async () => {
		const store = await remote();
		const laptop = device("laptop", store);
		// 6 commits of ~1 MB in one batch: about two apply chunks of APPLY_BYTES (4 MB).
		await laptop.commit(bigBatches(6, 1024 * 1024));
		await laptop.upload();
		expect((await store.list(SESSION, context)).batches).toHaveLength(1);
		const viewer = device("viewer", store);
		const local = tracked(await sessionStore());
		const chord = local as ChordStore;
		let applied = 0;
		const apply = chord.replay.bind(chord);
		chord.replay = ((...args: Parameters<ChordStore["replay"]>) => {
			if (++applied === 2) return Promise.reject(new Error("power cut"));
			return apply(...args);
		}) as ChordStore["replay"];
		const pull = () =>
			pullSession({
				sessionId: SESSION,
				store,
				local: { kind: "store", store: local },
				state: viewer.state,
				context,
			});
		await expect(pull()).rejects.toThrow("power cut");
		const midway = local.lastSeq;
		expect(midway).toBeGreaterThan(0);
		expect(midway).toBeLessThan((await laptop.store()).lastSeq);
		await pull();
		// The first chunk was applied, the second refused, then the resumed pull applied the rest in more chunks.
		expect(applied).toBeGreaterThanOrEqual(3);
		expect(await reads(local)).toEqual(await reads(await laptop.store()));
	});
});

describe("host pieces", () => {
	it("lists sessions and keeps the last metadata written", async () => {
		const store = await remote();
		expect(await store.sessions(undefined, context)).toEqual({ sessions: [], cursor: "", more: false });
		const laptop = device("laptop", store);
		await laptop.commit([entry(1)], "s2");
		await laptop.upload("s2");
		await store.putMeta("s1", { title: "first" }, context);
		await store.putMeta("s1", { title: "renamed", origin: "laptop" }, context);
		expect((await store.sessions(undefined, context)).sessions).toEqual([
			{ id: "s1", head: LOG_START, meta: { title: "renamed", origin: "laptop" } },
			{
				id: "s2",
				head: (await laptop.store("s2")).lastSeq,
				meta: undefined,
				headDevice: "laptop",
				headAt: expect.any(Number),
			},
		]);
		expect(await store.getMeta("s1", context)).toEqual({ title: "renamed", origin: "laptop" });
		expect(await store.getMeta("s2", context)).toBeUndefined();
	});

	it("refuses session IDs that leave the root", async () => {
		const store = await remote();
		for (const id of ["..", "../x", "a/b", "", ".hidden"]) {
			await expect(store.list(id, context)).rejects.toThrow("Invalid session ID");
		}
	});

	it("keeps sync state in files", async () => {
		const directory = await mkdtemp(join(tmpdir(), "chord-sync-state-"));
		directories.push(directory);
		const state = new FileSyncStateStore(nodeFiles, join(directory, "sync"));
		expect(await state.get(SESSION, context)).toBeUndefined();
		await state.set(SESSION, { syncedHead: 3, syncedHash: "ab", pulling: 7 }, context);
		expect(await state.get(SESSION, context)).toEqual({ syncedHead: 3, syncedHash: "ab", pulling: 7 });
		await state.set(SESSION, {}, context);
		expect(await state.get(SESSION, context)).toEqual({});
		await state.delete(SESSION, context);
		expect(await state.get(SESSION, context)).toBeUndefined();
	});

	it("reads a state file it cannot read as lost; flushes a new one before renaming it into place, its directory after", async () => {
		const directory = await mkdtemp(join(tmpdir(), "chord-sync-state-"));
		directories.push(directory);
		const operations: string[] = [];
		const files: SyncFileSystem = {
			...nodeFiles,
			flushFile: (path, ctx) => {
				operations.push("flush");
				return nodeFiles.flushFile(path, ctx);
			},
			renameFile: (source, destination, ctx) => {
				operations.push("rename");
				return nodeFiles.renameFile(source, destination, ctx);
			},
			flushDir: (path, ctx) => {
				operations.push("flushDir");
				return nodeFiles.flushDir(path, ctx);
			},
		};
		const state = new FileSyncStateStore(files, directory);
		// Reviewers' reproduction (Opus, 2026-11-27): an empty file, as a power loss after the rename leaves one, made
		// every get throw, so every upload of the session failed for good.
		for (const torn of ["", '{"syncedHead":', "[]", '{"syncedHead":"3"}', '{"pulling":-1}', '{"syncedHash":3}']) {
			await writeFile(join(directory, `${SESSION}.json`), torn);
			expect(await state.get(SESSION, context)).toBeUndefined();
		}
		await state.set(SESSION, { syncedHead: 3 }, context);
		expect(operations).toEqual(["flush", "rename", "flushDir"]);
		expect(await state.get(SESSION, context)).toEqual({ syncedHead: 3 });
	});
});

describe("the directory remote", () => {
	/** A body of a few bytes: these tests look at slots, not at what they hold. */
	async function* bytes(): AsyncGenerator<Uint8Array> {
		yield new Uint8Array([1, 2, 3]);
	}

	it("creates a slot once when two uploads of a session race for it", async () => {
		const store = await remote();
		const [laptop, desktop] = await Promise.all([
			store.putBatch(SESSION, 0, 5, "laptop", bytes(), context),
			store.putBatch(SESSION, 0, 7, "desktop", bytes(), context),
		]);
		expect(laptop).toEqual({ type: "created" });
		expect(desktop).toEqual({ type: "exists", to: 5, device: "laptop" });
		expect((await store.list(SESSION, context)).batches).toEqual([slot(0, 5, "laptop")]);
	});

	it("finds the head from its file, also when the file is behind or missing", async () => {
		const store = await remote();
		await store.putBatch(SESSION, 0, 5, "laptop", bytes(), context);
		await store.putBatch(SESSION, 5, 9, "laptop", bytes(), context);
		expect(await store.putBatch(SESSION, 3, 12, "laptop", bytes(), context)).toEqual({ type: "not_head", head: 9 });
		const root = directories.at(-1)!;
		const head = join(root, SESSION, "head.json");
		// Written after each slot: where the history ends, and the device and time of the slot that ends it.
		expect(JSON.parse(await readFile(head, "utf8"))).toEqual({ head: 9, device: "laptop", at: expect.any(Number) });
		// A crash between a slot and the head file: the file names the slot before.
		await writeFile(head, JSON.stringify({ head: 5 }));
		expect(await store.putBatch(SESSION, 3, 12, "laptop", bytes(), context)).toEqual({ type: "not_head", head: 9 });
		// A directory written before head files.
		await rm(head);
		expect((await store.sessions(undefined, context)).sessions.map((session) => session.head)).toEqual([9]);
		expect(await store.putBatch(SESSION, 9, 12, "laptop", bytes(), context)).toEqual({ type: "created" });
	});

	it("lists each session with its head slot's device and time; a head file without them names the device", async () => {
		const store = await remote();
		const before = Date.now();
		await store.putBatch(SESSION, 0, 5, "laptop", bytes(), context);
		await store.putBatch(SESSION, 5, 9, "desktop", bytes(), context);
		const [listed] = (await store.sessions(undefined, context)).sessions;
		expect(listed).toMatchObject({ id: SESSION, head: 9, headDevice: "desktop" });
		expect(listed!.headAt).toBeGreaterThanOrEqual(before);
		expect(listed!.headAt).toBeLessThanOrEqual(Date.now());
		// A head file from before it named the device and time: the device from the slot that ends the history, no time.
		await writeFile(join(directories.at(-1)!, SESSION, "head.json"), JSON.stringify({ head: 9 }));
		expect((await store.sessions(undefined, context)).sessions).toEqual([
			{ id: SESSION, head: 9, meta: undefined, headDevice: "desktop" },
		]);
		// A crash between a slot and the head file: the slot past the file gives its device, and no time.
		await writeFile(
			join(directories.at(-1)!, SESSION, "head.json"),
			JSON.stringify({ head: 5, device: "laptop", at: 1 }),
		);
		expect((await store.sessions(undefined, context)).sessions).toEqual([
			{ id: SESSION, head: 9, meta: undefined, headDevice: "desktop" },
		]);
	});

	it("reads a head file it did not write as missing, and a device of another shape as none", async () => {
		const store = await remote();
		await store.putBatch(SESSION, 0, 5, "laptop", bytes(), context);
		const head = join(directories.at(-1)!, SESSION, "head.json");
		// Not a head file: the chain from the start finds the head and its slot's device.
		for (const torn of ["", "{}", '{"head":"5"}', "[]"]) {
			await writeFile(head, torn);
			expect((await store.sessions(undefined, context)).sessions).toEqual([
				{ id: SESSION, head: 5, meta: undefined, headDevice: "laptop" },
			]);
		}
		// A device of another shape: the slot's, and no time (the time is that device's).
		await writeFile(head, JSON.stringify({ head: 5, device: 7, at: 1 }));
		expect((await store.sessions(undefined, context)).sessions).toEqual([
			{ id: SESSION, head: 5, meta: undefined, headDevice: "laptop" },
		]);
	});

	it("keeps the last of two descriptions written at once, whole", async () => {
		const store = await remote();
		// Reviewers' reproduction (Astra, Fable, 2026-11-27): both appended into one temporary file, one call failed and
		// meta.json held both objects glued together, which getMeta could not parse.
		await Promise.all([
			store.putMeta(SESSION, { title: "a".repeat(10) }, context),
			store.putMeta(SESSION, { title: "b".repeat(10) }, context),
		]);
		// Written one at a time, in call order: the last call's description wins.
		expect(await store.getMeta(SESSION, context)).toEqual({ title: "b".repeat(10) });
		expect((await store.sessions(undefined, context)).sessions.map((session) => session.id)).toEqual([SESSION]);
	});

	it("flushes every file before its rename and its directory after; makes a session's directories once", async () => {
		const operations: string[] = [];
		const store = await remote(recordingFiles(operations));
		const slot = (after: number) => String(after).padStart(16, "0");
		/** A file's flush, its rename, its directory's flush. */
		const written = (directory: string, name: string) => [
			`flushFile ${join(directory, `${name}.tmp`)}`,
			`rename ${join(directory, name)}`,
			`flushDir ${directory}`,
		];
		await store.putBatch(SESSION, 0, 5, "laptop", bytes(), context);
		expect(operations).toEqual([
			`createDir ${join(SESSION, "slots")}`,
			`createDir ${join(SESSION, "batches")}`,
			// The directories' names, then the session's: before anything is answered created.
			`flushDir ${SESSION}`,
			"flushDir .",
			...written(join(SESSION, "batches"), `${slot(0)}.batch`),
			...written(join(SESSION, "slots"), `${slot(0)}.json`),
			...written(SESSION, "head.json"),
		]);
		operations.length = 0;
		await store.putBatch(SESSION, 5, 9, "laptop", bytes(), context);
		expect(operations).toEqual([
			...written(join(SESSION, "batches"), `${slot(5)}.batch`),
			...written(join(SESSION, "slots"), `${slot(5)}.json`),
			...written(SESSION, "head.json"),
		]);
	});

	it("makes a session's directories again after a crash before their names were flushed", async () => {
		const operations: string[] = [];
		const recording = recordingFiles(operations);
		let crashed = false;
		const store = await remote({
			...recording,
			flushDir: (path, ctx) => {
				if (crashed) return recording.flushDir(path, ctx);
				crashed = true;
				return Promise.resolve({ ok: false, error: new Error("crashed") });
			},
		});
		await expect(store.putBatch(SESSION, 0, 5, "laptop", bytes(), context)).rejects.toThrow("crashed");
		// The directories exist, the head file does not: their names may not be on disk.
		operations.length = 0;
		expect(await store.putBatch(SESSION, 0, 5, "laptop", bytes(), context)).toEqual({ type: "created" });
		expect(operations.slice(0, 4)).toEqual([
			`createDir ${join(SESSION, "slots")}`,
			`createDir ${join(SESSION, "batches")}`,
			`flushDir ${SESSION}`,
			"flushDir .",
		]);
	});

	it("makes a session's snapshots directory at a snapshot, also in a session written without one", async () => {
		const operations: string[] = [];
		const store = await remote(recordingFiles(operations));
		await store.putBatch(SESSION, 0, 5, "laptop", bytes(), context);
		// A session whose directories were made before this one was made with them (2026-11-27 to this change).
		await rm(join(directories.at(-1)!, SESSION, "snapshots"), { recursive: true, force: true });
		operations.length = 0;
		await store.putSnapshot(SESSION, 5, bytes(), context);
		expect(operations).toEqual([
			`createDir ${join(SESSION, "snapshots")}`,
			`flushDir ${SESSION}`,
			`flushFile ${join(SESSION, "snapshots", `${"5".padStart(16, "0")}.batch.tmp`)}`,
			`rename ${join(SESSION, "snapshots", `${"5".padStart(16, "0")}.batch`)}`,
			`flushDir ${join(SESSION, "snapshots")}`,
		]);
		expect((await store.list(SESSION, context)).snapshots).toEqual([5]);
	});

	it("never makes its root or a session's directory: a write into a missing one fails", async () => {
		const store = await remote();
		const root = directories.at(-1)!;
		await store.putBatch(SESSION, 0, 5, "laptop", bytes(), context);
		// The root gone, as a drive unplugged: nothing is written below where it was mounted.
		await rm(root, { recursive: true, force: true });
		await expect(store.putBatch("session-2", 0, 5, "laptop", bytes(), context)).rejects.toMatchObject({
			code: "not_found",
		});
		await expect(store.putMeta("session-3", { title: "t" }, context)).rejects.toMatchObject({ code: "not_found" });
		await expect(store.putSnapshot(SESSION, 5, bytes(), context)).rejects.toMatchObject({ code: "not_found" });
		expect(existsSync(root)).toBe(false);
	});

	it("writes a description before the session's first slot", async () => {
		const operations: string[] = [];
		const store = await remote(recordingFiles(operations));
		await store.putMeta(SESSION, { title: "first" }, context);
		expect(await store.getMeta(SESSION, context)).toEqual({ title: "first" });
		expect(operations).toEqual([
			`createDir ${join(SESSION, "slots")}`,
			`createDir ${join(SESSION, "batches")}`,
			`flushDir ${SESSION}`,
			"flushDir .",
			`flushFile ${join(SESSION, "meta.json.tmp")}`,
			`rename ${join(SESSION, "meta.json")}`,
			`flushDir ${SESSION}`,
		]);
	});
});

describe("FlushScheduler", () => {
	function clock() {
		let now = 0;
		const timers: { at: number; callback: () => void; armed: boolean }[] = [];
		return {
			now: () => now,
			setTimer: (callback: () => void, delayMs: number) => {
				const timer = { at: now + delayMs, callback, armed: true };
				timers.push(timer);
				return () => {
					timer.armed = false;
				};
			},
			/** Fire due timers at their own times, letting each callback's promises settle before the next. */
			async advance(ms: number) {
				const end = now + ms;
				while (true) {
					const next = timers.filter((item) => item.armed && item.at <= end).sort((a, b) => a.at - b.at)[0];
					if (next === undefined) break;
					now = next.at;
					next.armed = false;
					next.callback();
					await new Promise((resolve) => setTimeout(resolve, 0));
				}
				now = end;
			},
		};
	}

	it("flushes some time after a commit, sooner after an urgent one, once per window", async () => {
		const time = clock();
		const flushes: number[] = [];
		const scheduler = new FlushScheduler({
			...time,
			flush: async () => void flushes.push(time.now()),
			onError: (error) => {
				throw error;
			},
		});
		scheduler.notify(false);
		scheduler.notify(false);
		await time.advance(4000);
		expect(flushes).toEqual([]);
		scheduler.notify(true);
		await time.advance(200);
		expect(flushes).toEqual([4200]);
		await time.advance(5000);
		expect(flushes).toEqual([4200]);
		await scheduler.close();
		expect(flushes).toEqual([4200, 9200]);
	});

	it("keeps the urgency of commits that arrived during a flush", async () => {
		const time = clock();
		let release: () => void = () => {};
		const flushes: number[] = [];
		const scheduler = new FlushScheduler({
			...time,
			flush: () => {
				flushes.push(time.now());
				return new Promise<void>((resolve) => {
					release = resolve;
				});
			},
			onError: (error) => {
				throw error;
			},
		});
		scheduler.notify(false);
		await time.advance(5000);
		scheduler.notify(false);
		scheduler.notify(true);
		release();
		await new Promise((resolve) => setTimeout(resolve, 0));
		await time.advance(200);
		expect(flushes).toEqual([5000, 5200]);
	});

	it("retries a failed flush with backoff until it succeeds, without another commit", async () => {
		const time = clock();
		const attempts: number[] = [];
		const errors: unknown[] = [];
		const scheduler = new FlushScheduler({
			...time,
			flush: async () => {
				attempts.push(time.now());
				if (attempts.length < 3) throw new Error("offline");
			},
			onError: (error) => errors.push(error),
		});
		scheduler.notify(true);
		await time.advance(5000);
		expect(attempts).toEqual([200, 1200, 3200]);
		expect(errors).toHaveLength(2);
		await time.advance(60_000);
		expect(attempts).toHaveLength(3);
	});

	it("keeps backing off while commits keep coming, until a flush succeeds", async () => {
		const time = clock();
		const attempts: number[] = [];
		let online = false;
		const scheduler = new FlushScheduler({
			...time,
			flush: async () => {
				attempts.push(time.now());
				if (!online) throw new Error("offline");
			},
			onError: () => {},
		});
		// Reviewer's reproduction (Fable, 2026-11-27): an urgent commit every 100 ms made 300 attempts in a minute.
		for (let at = 0; at < 60_000; at += 100) {
			scheduler.notify(true);
			await time.advance(100);
		}
		// The first after 200 ms, then 1, 2, 4, 8 and 16 seconds after each failure (32 more would pass the minute).
		expect(attempts).toEqual([200, 1200, 3200, 7200, 15_200, 31_200]);
		online = true;
		await time.advance(60_000);
		// The retry succeeded; commits flush at their own delays again.
		const flushed = attempts.length;
		scheduler.notify(true);
		await time.advance(200);
		expect(attempts).toHaveLength(flushed + 1);
	});
});
