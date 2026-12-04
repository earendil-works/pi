// What backup costs (ERNDL-1155): a session's store with its outbox on, its uploads into a folder, and the server's
// relay. One process, a SQLite file per store, a folder target in the temporary folder. Measured:
// - a commit with the outbox off and on, alternating (medians of 200 commits of a 1 KiB row, min and max beside them):
//   the outbox's cost on every turn of a backed-up session;
// - one store's upload of 32 MiB of commits (128 rows of 256 KiB) into the folder through `BackupUploader`: the time to
//   synced, MiB/s, and the heap's peak over its start while it uploads (sampled every 5 ms, after GC);
// - 10 uploads of 8 MiB at once through the relay's `StreamedUpload` (chunks of 1 MiB, each taken by the folder
//   before the next is sent): the heap's peak over the start, which the design bounds by one chunk per upload.
// Run from apps/p3 with Node 26:
//   node --expose-gc --conditions=source --disable-warning=ExperimentalWarning bench/backup.ts

import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openNodeSqliteDatabase } from "@earendil-works/chord/sqlite/node";
import {
	type ChordStore,
	BACKGROUND_CONTEXT as context,
	createHost,
	defineFacet,
	defineTable,
	type Host,
	int,
	local,
	method,
	obj,
	openStore,
	type P3Principal,
	Server,
	sqliteBackend,
	str,
} from "@earendil-works/p3/v1";
import {
	FileSyncStateStore,
	FileSystemSyncRemote,
	FlushScheduler,
	NodeExecutionEnv,
	uploadSession,
} from "@earendil-works/p3/v1/server";
import type { BackupStatus } from "../plugins/backup/contract.ts";
import { StreamedUpload } from "../plugins/backup/streamed-upload.ts";
import { BackupUploader } from "../plugins/backup/uploader.ts";

/** A session's rows: one per commit. */
const Rows = defineTable("bench-backup.rows", { version: 1, columns: { n: int(), text: str() }, key: ["n"] });

/** The object owning `Rows`: `add` commits one row of `bytes` bytes. */
const Writer = local("bench-backup.writer", {
	version: 1,
	params: {},
	members: { add: method(obj({ n: int(), bytes: int() })) },
});

const COMMITS = 200;
const MiB = 1024 * 1024;

/** A store in `dir` with or without its outbox, its host and its writer. */
async function opened(dir: string, outbox: boolean) {
	const store = await openStore(sqliteBackend(await openNodeSqliteDatabase(join(dir, `${outbox}.sqlite`))), context, {
		outbox,
	});
	const host = createHost<P3Principal>({
		address: Server(),
		principal: { kind: "server" },
		store,
		onError: (error) => console.error("bench:", error),
	});
	const writer = defineFacet((h) =>
		h.serve(Writer, (_params, self) => {
			const rows = self.table(Rows);
			return {
				add: async ({ n, bytes }, ctx) =>
					self.tx(async (tx) => {
						tx.put(rows, { n, text: "x".repeat(bytes) });
						return null;
					}, ctx),
			};
		}),
	);
	await host.load([{ name: "bench-backup", facet: writer }], context);
	const rows = await host.get(Writer, {}, context);
	const add = (n: number, bytes: number) => rows.add({ n, bytes }, context);
	return { store, host, add };
}

/** Closes what `opened` opened. */
async function closed({ store, host }: { store: ChordStore; host: Host<P3Principal> }): Promise<void> {
	await host.close(context);
	await store.close(context);
}

/** The median, min and max of `xs`, in ms. */
function stats(xs: readonly number[]): string {
	const sorted = xs.toSorted((a, b) => a - b);
	const ms = (x: number) => x.toFixed(3);
	return `${ms(sorted[Math.floor(sorted.length / 2)]!)} ms (${ms(sorted[0]!)} to ${ms(sorted.at(-1)!)})`;
}

/** The heap used after GC, in bytes. */
async function heap(): Promise<number> {
	for (let i = 0; i < 3; i++) {
		globalThis.gc?.();
		await new Promise((resolve) => setImmediate(resolve));
	}
	return process.memoryUsage().heapUsed;
}

/** What `work` adds, in MiB: the heap's and the resident memory's peaks over before it, and the heap after GC. */
type Peaks = { readonly heap: number; readonly rss: number; readonly kept: number };

/** Runs `work`, sampling the heap and the resident memory every 5 ms. */
async function peakOver(work: () => Promise<void>): Promise<Peaks> {
	const base = await heap();
	const baseRss = process.memoryUsage().rss;
	let peak = base;
	let peakRss = baseRss;
	const timer = setInterval(() => {
		const { heapUsed, rss } = process.memoryUsage();
		peak = Math.max(peak, heapUsed);
		peakRss = Math.max(peakRss, rss);
	}, 5);
	try {
		await work();
	} finally {
		clearInterval(timer);
	}
	return { heap: (peak - base) / MiB, rss: (peakRss - baseRss) / MiB, kept: ((await heap()) - base) / MiB };
}

/** `peaks` as the bench prints them. */
const shown = (peaks: Peaks) =>
	`heap peak +${peaks.heap.toFixed(1)} MiB, resident peak +${peaks.rss.toFixed(1)} MiB, kept after GC +${peaks.kept.toFixed(1)} MiB`;

/** A commit's time with the outbox off and on, alternating runs of `COMMITS`. */
async function commitCost(dir: string): Promise<void> {
	const times: Record<"off" | "on", number[]> = { off: [], on: [] };
	const stores = { off: await opened(dir, false), on: await opened(dir, true) };
	for (let n = 0; n < COMMITS; n++) {
		for (const mode of n % 2 === 0 ? (["off", "on"] as const) : (["on", "off"] as const)) {
			const t0 = performance.now();
			await stores[mode].add(n, 1024);
			times[mode].push(performance.now() - t0);
		}
	}
	console.log(`a commit of a 1 KiB row: outbox off ${stats(times.off)}; on ${stats(times.on)}`);
	await closed(stores.off);
	await closed(stores.on);
}

/** One store's upload of 32 MiB into the folder: time, throughput, and the heap's peak. */
async function upload(dir: string): Promise<void> {
	const session = await opened(dir, true);
	for (let n = 0; n < 128; n++) await session.add(n, 256 * 1024);
	const target = join(dir, "target");
	await mkdir(target, { recursive: true });
	const files = new NodeExecutionEnv({ cwd: dir });
	let last: BackupStatus | undefined;
	let uploader: BackupUploader | undefined;
	const t0 = performance.now();
	const peak = await peakOver(async () => {
		uploader = new BackupUploader({
			sync: { uploadSession, FlushScheduler, FileSyncStateStore },
			store: session.store,
			session: "s1",
			device: "bench",
			remote: new FileSystemSyncRemote(files, target),
			bookmarks: join(dir, "backup", "t1"),
			files,
			report: (status) => {
				last = status;
			},
			// One store, alone at the target: it never diverges, so it never makes a copy.
			describe: async () => {},
			intervalMs: 1,
			urgentMs: 1,
		});
		while (!(last?.state.kind === "synced" && last.syncedHead === session.store.lastSeq)) {
			await new Promise((resolve) => setTimeout(resolve, 2));
		}
	});
	const seconds = (performance.now() - t0) / 1000;
	console.log(
		`an upload of 32 MiB: ${seconds.toFixed(2)} s to synced, ${(32 / seconds).toFixed(1)} MiB/s; ${shown(peak)}`,
	);
	await uploader?.stop();
	await closed(session);
}

/** 10 uploads of 8 MiB at once through `StreamedUpload`: the heap's peak. */
async function relay(dir: string): Promise<void> {
	const target = join(dir, "relay");
	await mkdir(target, { recursive: true });
	const remote = new FileSystemSyncRemote(new NodeExecutionEnv({ cwd: dir }), target);
	const chunk = new Uint8Array(MiB).fill(7);
	const peak = await peakOver(async () => {
		await Promise.all(
			Array.from({ length: 10 }, async (_, i) => {
				const session = `s${i}`;
				const upload = new StreamedUpload(session, (body) =>
					remote.putBatch(session, 0, 1, "bench", body, context),
				);
				await upload.ready;
				for (let part = 0; part < 8; part++) await upload.push(chunk);
				await upload.end();
			}),
		);
	});
	console.log(`10 uploads of 8 MiB at once through the relay: ${shown(peak)}`);
}

if (globalThis.gc === undefined) throw new Error("bench: run with --expose-gc");
const dir = await mkdtemp(join(tmpdir(), "p3-bench-backup-"));
try {
	await commitCost(dir);
	await upload(dir);
	await relay(dir);
} finally {
	await rm(dir, { recursive: true, force: true });
}
