// Tests of a file watcher's reads (`content-reads.ts`; decision "A base change answers restart needed"): what a read
// gives (the bytes' hash, nothing there, something that cannot be what ran: a pipe, a directory), a listing, a stat and
// a link's target, a large file hashed in steps (the whole bytes' digest, the event loop turning meanwhile), at most 8
// descriptors open at once whatever is asked, and a read still waiting when its context ends dropped, one under way
// answering nothing.
import type * as Crypto from "node:crypto";
import { randomBytes } from "node:crypto";
import type * as FsPromises from "node:fs/promises";
import { mkdir, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { BACKGROUND_CONTEXT as context, withAbortSignal } from "../../../src/context/index.ts";
import { ContentReads } from "../../../src/node/files/content-reads.ts";
import { contentHash } from "../../../src/node/plugins/base-inputs.ts";
import { waitFor } from "../../wait-for.ts";
import { makePipe } from "../pipes.ts";
import { tempRoot } from "../plugins/support.ts";

/** The sizes of the steps hashes were given (`update`), while `record` is set. */
const steps = vi.hoisted(() => ({ record: false, sizes: [] as number[] }));

vi.mock("node:crypto", async (importOriginal) => {
	const actual = await importOriginal<typeof Crypto>();
	return {
		...actual,
		createHash: (...args: Parameters<typeof Crypto.createHash>) => {
			const hash = actual.createHash(...args);
			const update = hash.update.bind(hash);
			hash.update = ((data: Uint8Array) => {
				if (steps.record) steps.sizes.push(data.byteLength);
				return update(data);
			}) as typeof hash.update;
			return hash;
		},
	};
});

/**
 * Opens held until `release`, counted: how many are open at once, how many were asked, how many `fstat`s and reads they
 * made; an `fstat` waits for `statHeld` once it has its answer and reports `statSize` when set.
 */
const opens = vi.hoisted(() => ({
	held: false,
	waiting: [] as (() => void)[],
	open: 0,
	most: 0,
	asked: 0,
	reads: 0,
	stats: 0,
	statHeld: undefined as Promise<void> | undefined,
	statSize: undefined as number | undefined,
}));

vi.mock("node:fs/promises", async (importOriginal) => {
	const actual = await importOriginal<typeof FsPromises>();
	return {
		...actual,
		open: async (path: string, flags: number) => {
			opens.asked++;
			opens.open++;
			opens.most = Math.max(opens.most, opens.open);
			if (opens.held) await new Promise<void>((resolve) => opens.waiting.push(resolve));
			const handle = await actual.open(path, flags);
			const stat = handle.stat.bind(handle);
			handle.stat = (async () => {
				opens.stats++;
				const stats = await stat();
				if (opens.statHeld !== undefined) await opens.statHeld;
				// As if the file grew after its `fstat`: the size seen then.
				return opens.statSize === undefined ? stats : Object.assign(stats, { size: opens.statSize });
			}) as typeof handle.stat;
			const read = handle.read.bind(handle) as (...args: unknown[]) => ReturnType<typeof handle.read>;
			handle.read = ((...args: unknown[]) => {
				opens.reads++;
				return read(...args);
			}) as typeof handle.read;
			const close = handle.close.bind(handle);
			handle.close = async () => {
				opens.open--;
				return close();
			};
			return handle;
		},
	};
});

/** Lets every held open go on, and stops holding. */
function release(): void {
	opens.held = false;
	for (const resolve of opens.waiting.splice(0)) resolve();
}

describe("what a read gives", () => {
	it("tells bytes, nothing there, and what cannot be what ran (a directory) apart", async () => {
		const dir = await tempRoot();
		await writeFile(join(dir, "a.ts"), "one");
		const reads = new ContentReads();
		expect(await reads.read(join(dir, "a.ts"), context)).toEqual({
			kind: "bytes",
			hash: contentHash(new TextEncoder().encode("one")),
		});
		expect(await reads.read(join(dir, "none.ts"), context)).toEqual({ kind: "gone" });
		expect(await reads.read(dir, context)).toEqual({ kind: "other" });
	});

	// Named pipes in the file system are POSIX's.
	it.skipIf(process.platform === "win32")("reads a pipe put where a file was as other, without waiting", async () => {
		const dir = await tempRoot();
		makePipe(join(dir, "pipe.ts"));
		expect(await new ContentReads().read(join(dir, "pipe.ts"), context)).toEqual({ kind: "other" });
	});

	it("reads a small file that grew since its fstat in steps, not a byte at a time (Astra 4, round 8)", async () => {
		const file = join(await tempRoot(), "grown.ts");
		const bytes = randomBytes(2048);
		await writeFile(file, bytes);
		opens.statSize = 0;
		opens.reads = 0;
		try {
			expect(await new ContentReads().read(file, context)).toEqual({ kind: "bytes", hash: contentHash(bytes) });
			// The 1-byte buffer fills, then one step reads the rest, and its short read once past the size ends it.
			expect(opens.reads).toBe(2);
		} finally {
			opens.statSize = undefined;
		}
	});

	it.each(["open", "fstat"])(
		"starts no next step of a file's read once its context ended during its %s (Astra 5, round 8)",
		async (step) => {
			const file = join(await tempRoot(), "a.ts");
			await writeFile(file, "x");
			const controller = new AbortController();
			const held = Promise.withResolvers<void>();
			Object.assign(opens, { stats: 0, reads: 0, open: 0 });
			if (step === "open") opens.held = true;
			else opens.statHeld = held.promise;
			try {
				const read = new ContentReads().read(file, withAbortSignal(controller.signal, context));
				await waitFor(() => expect(step === "open" ? opens.waiting.length : opens.stats).toBe(1));
				controller.abort(new Error("cancel Apply"));
				release();
				held.resolve();
				expect(await read).toBeUndefined();
				// Nothing after the step that was under way; the descriptor closed.
				expect([opens.stats, opens.reads, opens.open]).toEqual([step === "open" ? 0 : 1, 0, 0]);
			} finally {
				opens.statHeld = undefined;
				release();
				held.resolve();
			}
		},
	);

	it("lists a directory's names, stats without following a link, and reads a link's target", async () => {
		const dir = await tempRoot();
		await writeFile(join(dir, "a.ts"), "");
		await mkdir(join(dir, "target"));
		await symlink(join(dir, "target"), join(dir, "link"), "dir");
		const reads = new ContentReads();
		const listing = await reads.list(dir, context);
		expect(listing?.kind === "listed" ? [...listing.names].sort() : listing).toEqual(["a.ts", "link", "target"]);
		expect(await reads.list(join(dir, "none"), context)).toEqual({ kind: "gone" });
		const stat = await reads.stat(join(dir, "link"), context);
		expect(stat?.kind === "stats" && stat.stats.isSymbolicLink()).toBe(true);
		expect(await reads.stat(join(dir, "none"), context)).toEqual({ kind: "gone" });
		expect(await reads.readlink(join(dir, "link"), context)).toEqual({ kind: "link", target: join(dir, "target") });
		expect(await reads.readlink(join(dir, "a.ts"), context)).toEqual({ kind: "gone" });
	});

	it("hashes a large file in steps: the digest of its whole bytes, the event loop turning meanwhile (Fable, round 5)", async () => {
		const file = join(await tempRoot(), "big.wasm");
		const bytes = randomBytes(4 * 2 ** 20 + 123);
		await writeFile(file, bytes);
		let turns = 0;
		let running = true;
		const tick = () => {
			turns++;
			if (running) setImmediate(tick);
		};
		setImmediate(tick);
		steps.record = true;
		steps.sizes = [];
		const read = await new ContentReads().read(file, context);
		steps.record = false;
		running = false;
		expect(read).toEqual({ kind: "bytes", hash: contentHash(bytes) });
		// 64 KiB a step, each hashed after its own read: the event loop turns between them.
		expect([Math.max(...steps.sizes), steps.sizes.length]).toEqual([64 * 1024, 65]);
		expect(turns).toBeGreaterThan(32);
		// A file read to its end in as many reads as it takes, no more: a short read is its end (Fable, round 6).
		const small = join(await tempRoot(), "small.ts");
		await writeFile(small, "export {};");
		const steady = join(await tempRoot(), "steady.wasm");
		await writeFile(steady, randomBytes(2 * 64 * 1024));
		opens.reads = 0;
		await new ContentReads().read(small, context);
		const readsOfSmall = opens.reads;
		opens.reads = 0;
		await new ContentReads().read(steady, context);
		expect([readsOfSmall, opens.reads]).toEqual([1, 3]);
		const empty = join(await tempRoot(), "empty.ts");
		await writeFile(empty, "");
		expect(await new ContentReads().read(empty, context)).toEqual({
			kind: "bytes",
			hash: contentHash(new Uint8Array()),
		});
	});
});

describe("the limiter", () => {
	it("keeps at most 8 open at once; a read waiting when its context ends is dropped, one open answers nothing", async () => {
		const dir = await tempRoot();
		const files = Array.from({ length: 32 }, (_, index) => join(dir, `f${index}.ts`));
		for (const file of files) await writeFile(file, "x");
		Object.assign(opens, { held: true, open: 0, most: 0, asked: 0 });
		const reads = new ContentReads();
		const controller = new AbortController();
		const all = files.map((file) => reads.read(file, withAbortSignal(controller.signal, context)));
		await waitFor(() => expect(opens.asked).toBe(8));
		controller.abort(new Error("cancel Apply"));
		// The 24 waiting ones leave at once, the 8 admitted ones still held: no read waits for a descriptor it won't use.
		expect(await Promise.all(all.slice(8))).toEqual(files.slice(8).map(() => undefined));
		release();
		expect(await Promise.all(all)).toEqual(files.map(() => undefined));
		// Only the 8 admitted ones ever opened; each closed again.
		expect([opens.asked, opens.most, opens.open]).toEqual([8, 8, 0]);
	});

	it("runs a discovery call with a descriptor of its own: it waits behind 8 reads, and none starts once its context ended (D207)", async () => {
		const dir = await tempRoot();
		const files = Array.from({ length: 8 }, (_, index) => join(dir, `f${index}.ts`));
		for (const file of files) await writeFile(file, "x");
		Object.assign(opens, { held: true, open: 0, most: 0, asked: 0 });
		const reads = new ContentReads();
		const held = files.map((file) => reads.read(file, context));
		await waitFor(() => expect(opens.asked).toBe(8));
		const calls: string[] = [];
		const performed = reads.perform(async () => {
			calls.push("ran");
			return 1;
		}, context);
		const controller = new AbortController();
		const dropped = reads.perform(
			async () => {
				calls.push("dropped one ran");
				return 2;
			},
			withAbortSignal(controller.signal, context),
		);
		await new Promise((resolve) => setTimeout(resolve, 20));
		expect(calls).toEqual([]);
		controller.abort(new Error("closed"));
		await expect(dropped).rejects.toThrow("closed");
		release();
		await Promise.all(held);
		expect(await performed).toBe(1);
		expect(calls).toEqual(["ran"]);
		const ended = new AbortController();
		ended.abort(new Error("ended"));
		await expect(
			reads.perform(async () => calls.push("late"), withAbortSignal(ended.signal, context)),
		).rejects.toThrow("ended");
		expect(calls).toEqual(["ran"]);
	});
});
