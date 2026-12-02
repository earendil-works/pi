// One session store's uploads (`uploader.ts`), on a real store with its outbox on and a real folder remote: commits go
// up soon after they are made and the bookmark follows; a failure is retried; the relay's refusals become states (no
// target: paused `no_target`; an invalid target: stopped `invalid_target`, nothing tried after); a target emptied
// starts over from the whole store; `stop` uploads nothing more, `close` what is left.

import assert from "node:assert/strict";
import { mkdir, mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { openNodeSqliteDatabase } from "@earendil-works/chord/sqlite/node";
import {
	BACKGROUND_CONTEXT as context,
	createHost,
	defineFacet,
	defineTable,
	int,
	local,
	method,
	openStore,
	type P3Principal,
	PluginError,
	Server,
	sqliteBackend,
} from "@earendil-works/p3/v1";
import { FileSystemSyncRemote, NodeExecutionEnv } from "@earendil-works/p3/v1/server";
import type { SessionSyncUploader } from "@earendil-works/p3/v1/worker";
import { eventually } from "../../../test/until.ts";
import { type BackupStatus, INVALID_TARGET, NO_TARGET } from "../contract.ts";
import { BackupUploader } from "../uploader.ts";

/** A table the test writes: one row per commit. */
const Rows = defineTable("uploader-test.rows", { version: 1, columns: { n: int() }, key: ["n"] });

/** The object owning `Rows`: `add` commits one row. */
const Writer = local("uploader-test.writer", { version: 1, params: {}, members: { add: method(int()) } });

/** A remote and how many slots were asked of it. */
type Counted = { readonly remote: SessionSyncUploader; readonly calls: () => number };

/** What a test gets: a store with its outbox on, the target folder, the bookmarks, the reports. */
type World = {
	/** Commits row `n` to the store; the store's sequence after it (a head is a sequence, not a row). */
	commit(n: number): Promise<number>;
	/** The folder remote, counting its slots. */
	folder(): Counted;
	readonly target: string;
	readonly bookmark: string;
	readonly reports: BackupStatus[];
	/** An uploader of the store to `remote`, with short delays. */
	uploader(remote: SessionSyncUploader): BackupUploader;
};

/** A store with its outbox on and a writer of `Rows`: `add` commits one row; `close` closes both. */
async function storeWithWriter() {
	const store = await openStore(sqliteBackend(await openNodeSqliteDatabase(":memory:")), context, { outbox: true });
	const host = createHost<P3Principal>({
		address: Server(),
		principal: { kind: "server" },
		store,
		onError: (error) => assert.fail(error.kind),
	});
	const writer = defineFacet((h) =>
		h.serve(Writer, (_params, self) => {
			const rows = self.table(Rows);
			return {
				add: async (n, ctx) =>
					self.tx(async (tx) => {
						tx.put(rows, { n });
						return null;
					}, ctx),
			};
		}),
	);
	await host.load([{ name: "uploader-test", facet: writer }], context);
	const rows = await host.get(Writer, {}, context);
	return {
		store,
		add: async (n: number) => {
			await rows.add(n, context);
			return store.lastSeq;
		},
		close: async () => {
			await host.close(context);
			await store.close(context);
		},
	};
}

/** Runs `test` on a store of its own and a folder of its own, both removed after. */
async function withStore(test: (world: World) => Promise<void>): Promise<void> {
	const dir = await mkdtemp(join(tmpdir(), "p3-backup-uploader-"));
	const target = join(dir, "target");
	await mkdir(target);
	const opened = await storeWithWriter();
	const { store } = opened;
	const files = new NodeExecutionEnv({ cwd: dir });
	const uploaders: BackupUploader[] = [];
	try {
		const reports: BackupStatus[] = [];
		await test({
			commit: opened.add,
			folder: () => {
				const remote = new FileSystemSyncRemote(files, target);
				let calls = 0;
				return {
					remote: {
						putBatch: (...args) => {
							calls++;
							return remote.putBatch(...args);
						},
					},
					calls: () => calls,
				};
			},
			target,
			bookmark: join(dir, "backup", "t1", "s1.json"),
			reports,
			uploader: (remote) => {
				const made = new BackupUploader({
					store,
					session: "s1",
					device: "dev-a",
					remote,
					bookmarks: join(dir, "backup", "t1"),
					files,
					report: (status) => reports.push(status),
					describe: async () => {},
					intervalMs: 20,
					urgentMs: 5,
				});
				uploaders.push(made);
				return made;
			},
		});
	} finally {
		for (const made of uploaders) await made.stop();
		await opened.close();
		await rm(dir, { recursive: true, force: true });
	}
}

/** Waits for a report of `kind` with the head at least `head`. */
function reported(world: World, kind: string, head = 0): Promise<BackupStatus | undefined> {
	return eventually(
		() => world.reports.at(-1),
		(status) => status?.state.kind === kind && (status.syncedHead ?? 0) >= head,
	);
}

/** A remote failing every slot with `error`, counting them. */
function failing(error: Error): Counted {
	let calls = 0;
	return {
		remote: {
			putBatch: () => {
				calls++;
				return Promise.reject(error);
			},
		},
		calls: () => calls,
	};
}

describe("a store's uploads", () => {
	it("send what was committed, report synced with the head, and keep the bookmark", async () => {
		await withStore(async (world) => {
			await world.commit(1);
			const head = await world.commit(2);
			world.uploader(world.folder().remote);
			await reported(world, "synced", head);
			assert.equal(JSON.parse(await readFile(world.bookmark, "utf8")).syncedHead, head);
			assert.ok((await readdir(join(world.target, "s1", "slots"))).length >= 1);
		});
	});

	it("retry a failure, then report synced", async () => {
		await withStore(async (world) => {
			const head = await world.commit(1);
			const folder = world.folder();
			let first = true;
			world.uploader({
				putBatch: (...args) => {
					if (!first) return folder.remote.putBatch(...args);
					first = false;
					return Promise.reject(new Error("offline"));
				},
			});
			await reported(world, "synced", head);
			assert.ok(world.reports.some(({ state }) => state.kind === "retrying" && state.error === "offline"));
		});
	});

	it("pause for no target, and stop for good on an invalid one", async () => {
		await withStore(async (world) => {
			await world.commit(1);
			world.uploader(failing(new PluginError(NO_TARGET, "no target chosen")).remote);
			const paused = await reported(world, "paused");
			assert.deepEqual(paused?.state, { kind: "paused", reason: "no_target" });
		});
		await withStore(async (world) => {
			await world.commit(1);
			const invalid = failing(new PluginError(INVALID_TARGET, "target unusable"));
			const uploader = world.uploader(invalid.remote);
			const stopped = await reported(world, "stopped");
			assert.deepEqual(stopped?.state, { kind: "stopped", reason: "invalid_target", error: "target unusable" });
			// Nothing is tried after: not on a commit, not on the scheduler's backoff.
			const calls = invalid.calls();
			await world.commit(2);
			uploader.committed(true);
			await new Promise((resolve) => setTimeout(resolve, 100));
			assert.equal(invalid.calls(), calls);
		});
	});

	it("start over from the whole store when the target was emptied", async () => {
		await withStore(async (world) => {
			await world.commit(1);
			const before = await world.commit(2);
			const uploader = world.uploader(world.folder().remote);
			await reported(world, "synced", before);
			// The backup deleted at the target: the bookmark still says `before`, the target holds nothing.
			await rm(join(world.target, "s1"), { recursive: true });
			const head = await world.commit(3);
			uploader.committed(true);
			await reported(world, "synced", head);
			assert.ok((await readdir(join(world.target, "s1", "slots"))).length >= 1);
		});
	});

	it("upload nothing more once stopped, and what is left when closed", async () => {
		await withStore(async (world) => {
			const synced = await world.commit(1);
			const folder = world.folder();
			const first = world.uploader(folder.remote);
			await reported(world, "synced", synced);
			await first.stop();
			const calls = folder.calls();
			const head = await world.commit(2);
			first.committed(true);
			await new Promise((resolve) => setTimeout(resolve, 100));
			assert.equal(folder.calls(), calls);
			// A new uploader, closed at once (the worker stopping): what is left goes before close resolves.
			const second = world.uploader(folder.remote);
			await second.close();
			assert.equal(JSON.parse(await readFile(world.bookmark, "utf8")).syncedHead, head);
		});
	});

	it("upload a store whose history diverged as a copy, with its metadata, and keep uploading the copy", async () => {
		await withStore(async (world) => {
			// Device A backs the session up first.
			await world.commit(1);
			const a = world.uploader(world.folder().remote);
			await reported(world, "synced");
			await a.stop();
			// Device B continued the same session elsewhere: another store, other commits, its own bookmarks.
			const b = await anotherDevice(world);
			try {
				await b.commit(10);
				const synced = await b.upload();
				const names = (await readdir(world.target)).sort();
				assert.equal(names.length, 2);
				const copyName = names.find((name) => name !== "s1")!;
				assert.match(copyName, /^s1\.[0-9a-f]{8}$/);
				const copy = copyName.slice(3);
				const pointer = JSON.parse(await readFile(join(b.bookmarks, "s1.copy"), "utf8"));
				assert.deepEqual({ copy: pointer.copy, copyOf: pointer.copyOf }, { copy, copyOf: "s1" });
				assert.deepEqual(b.described, [{ copy, at: pointer.at }]);
				assert.equal(synced.state.kind, "synced");
				// B's next commit goes to its copy; A's history stays as A left it.
				const before = (await readdir(join(world.target, copyName, "slots"))).length;
				const slotsOfA = await readdir(join(world.target, "s1", "slots"));
				await b.commit(11);
				await b.upload();
				assert.ok((await readdir(join(world.target, copyName, "slots"))).length > before);
				assert.deepEqual(await readdir(join(world.target, "s1", "slots")), slotsOfA);
				// B started again: the pointer names the copy, so no other copy is made.
				await b.commit(12);
				await b.upload();
				assert.equal((await readdir(world.target)).length, 2);
				assert.equal(b.described.length, 1);
			} finally {
				await b.close();
			}
		});
	});
});

/** Another device's store of the same session, sharing the world's target: B in a divergence. */
async function anotherDevice(world: World) {
	const opened = await storeWithWriter();
	const bookmarks = join(world.target, "..", "device-b", "backup", "t1");
	const described: { copy: string; at: string }[] = [];
	const files = new NodeExecutionEnv({ cwd: world.target });
	const folder = new FileSystemSyncRemote(files, world.target);
	let reports: BackupStatus[] = [];
	return {
		bookmarks,
		described,
		commit: (n: number) => opened.add(n),
		/** One uploader run until synced (a new uploader each time: a worker started again), then stopped. */
		upload: async (): Promise<BackupStatus> => {
			reports = [];
			const uploader = new BackupUploader({
				store: opened.store,
				session: "s1",
				device: "dev-b",
				remote: folder,
				bookmarks,
				files,
				report: (status) => reports.push(status),
				describe: async (copy, at) => {
					described.push({ copy, at });
					await folder.putMeta(`s1.${copy}`, { copyOf: "s1", reason: "diverged", from: "dev-b", at }, context);
				},
				intervalMs: 20,
				urgentMs: 5,
			});
			try {
				const last = await eventually(
					() => reports.at(-1),
					(status) => status?.state.kind === "synced" && status.syncedHead === opened.store.lastSeq,
				);
				return last!;
			} finally {
				await uploader.stop();
			}
		},
		close: opened.close,
	};
}
