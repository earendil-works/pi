// The reads the watcher makes of what it tracks (decision "A base change answers restart needed", D154, D172): file
// contents and directory listings, and the plugins component's discovery calls (D207), every one through one limiter
// per watcher, at most `DESCRIPTORS` open at once, each bounded by its caller's context (a read still waiting for a
// descriptor when that ends is dropped, one under way releases its descriptor and answers nothing). A file is opened
// without blocking and checked to be a regular file before its bytes count. What a read gives is told apart: the bytes'
// hash (or the listing), nothing there, something whose bytes cannot be what ran (a pipe, a socket, a device, a
// directory, no access, an I/O error), or no answer for want of descriptors (the process is out of them elsewhere),
// which is never taken for a change.

import { createHash } from "node:crypto";
import { type BigIntStats, constants, type Dirent, readlinkSync } from "node:fs";
import { type FileHandle, lstat, open, readdir, readlink } from "node:fs/promises";
import { join } from "node:path";
import type { Context } from "../../context/index.ts";

/** What a read of a file's contents gave. */
export type ContentRead =
	| { readonly kind: "bytes"; readonly hash: string }
	| { readonly kind: "gone" }
	| { readonly kind: "other" }
	| { readonly kind: "unknown"; readonly error: unknown };

/**
 * What a listing of a directory gave: its identity (`identityOf`: another directory made in its place is another one),
 * its entries by name, each a link's target (a link pointed elsewhere, also unlinked and made again, which may reuse its
 * inode, is another entry) or "" for anything else, and the names of its entries that are directories (not links);
 * nothing there; or no answer for want of descriptors.
 */
export type Listing =
	| {
			readonly kind: "listed";
			readonly identity: string;
			readonly entries: Map<string, string>;
			readonly directories: ReadonlySet<string>;
	  }
	| { readonly kind: "gone" }
	| { readonly kind: "unknown"; readonly error: unknown };

/**
 * How many reads are open at once: reads run on libuv's threadpool (4 threads by default), so more than about twice
 * the pool in flight adds no throughput while each holds a descriptor; 8 keeps the pool busy and stays far below any
 * descriptor limit (macOS's soft limit 256, Linux's 1,024). Every path is still read, 8 at a time.
 */
const DESCRIPTORS = 8;

/** Errors that say nothing is at the path. */
const GONE = new Set(["ENOENT", "ENOTDIR"]);

/** Errors that say the process has no descriptor to spare: no answer, not a change. */
const OUT_OF_DESCRIPTORS = new Set(["EMFILE", "ENFILE"]);

/** One watcher's reads, at most `DESCRIPTORS` at once. */
export class ContentReads {
	#open = 0;
	/** The reads waiting for a descriptor, in order: each takes it, or leaves when its context ended. */
	readonly #waiting = new Set<() => void>();

	/**
	 * Reads the file at `path` once a descriptor is free; `undefined` when `context` ended first (while it waited, or
	 * while it read: what it read then counts for nothing).
	 */
	read(path: string, context: Context): Promise<ContentRead | undefined> {
		return this.#run(() => readOnce(path, context), context);
	}

	/** Lists the directory at `path` once a descriptor is free; `undefined` when `context` ended first. */
	list(path: string, context: Context): Promise<Listing | undefined> {
		return this.#run(() => listOnce(path, context), context);
	}

	/**
	 * Runs `call` (one filesystem call of discovery's, D207) once a descriptor is free, with it; rejects with `context`'s
	 * reason once that ended (while it waited, before it started, or by its end): no call starts after it.
	 */
	async perform<T>(call: () => Promise<T>, context: Context): Promise<T> {
		const done = await this.#run(async () => ({ value: await call() }), context);
		// Nothing only once the context ended: its reason, as `throwIfAborted` throws it.
		if (done === undefined) throw context.abortSignal?.reason;
		return done.value;
	}

	/** Runs `read` with a descriptor of its own, or nothing once `context` ended (before or once admitted). */
	async #run<T>(read: () => Promise<T | undefined>, context: Context): Promise<T | undefined> {
		if (ended(context) || !(await this.#admit(context))) return undefined;
		try {
			// Ended while it was admitted (its turn came after a close or an abort): it starts nothing.
			if (ended(context)) return undefined;
			const result = await read();
			return ended(context) ? undefined : result;
		} finally {
			this.#release();
		}
	}

	/** Takes a descriptor (waiting for one); `false` when `context` ended while it waited. */
	async #admit(context: Context): Promise<boolean> {
		if (this.#open < DESCRIPTORS) {
			this.#open++;
			return true;
		}
		const signal = context.abortSignal;
		return new Promise<boolean>((resolve) => {
			const take = () => {
				signal?.removeEventListener("abort", leave);
				resolve(true);
			};
			const leave = () => {
				this.#waiting.delete(take);
				resolve(false);
			};
			this.#waiting.add(take);
			signal?.addEventListener("abort", leave, { once: true });
		});
	}

	/** Hands the descriptor to the next waiting read, or frees it. */
	#release(): void {
		const [next] = this.#waiting;
		if (next === undefined) {
			this.#open--;
			return;
		}
		this.#waiting.delete(next);
		next();
	}
}

/**
 * How much of a file one step reads and hashes: the event loop gets a turn between steps, so a large file (an asset of
 * many MiB) never holds it for its whole hash, and a read keeps at most this much of it in memory.
 */
const CHUNK = 64 * 1024;

/**
 * Reads the file at `path`: opened without blocking (a pipe put there opens without waiting for a writer), checked to
 * be a regular file on that descriptor before its bytes count (a pipe's end of input is no empty file), hashed as it is
 * read in steps of `CHUNK` (the digest `contentHash` gives the whole bytes); `undefined` once `context` ended (checked
 * after each step: none starts after it; the descriptor is closed whatever happens).
 */
async function readOnce(path: string, context: Context): Promise<ContentRead | undefined> {
	let handle: FileHandle | undefined;
	try {
		handle = await open(path, constants.O_RDONLY | constants.O_NONBLOCK);
		if (ended(context)) return undefined;
		const stats = await handle.stat();
		if (ended(context)) return undefined;
		if (!stats.isFile()) return { kind: "other" };
		// A small file takes a buffer of its size (one more byte finds its end), a large one a step's.
		let buffer = Buffer.allocUnsafe(Math.min(stats.size + 1, CHUNK));
		const hash = createHash("sha256");
		let total = 0;
		for (;;) {
			const { bytesRead } = await handle.read(buffer, 0, buffer.length, null);
			if (ended(context)) return undefined;
			hash.update(buffer.subarray(0, bytesRead));
			total += bytesRead;
			// The end: a read of nothing, or a short read once every byte the file had at its `fstat` is in (a small file
			// in one read). A short read before that is a partial read: it reads on.
			if (bytesRead === 0 || (bytesRead < buffer.length && total >= stats.size))
				return { kind: "bytes", hash: hash.digest("hex") };
			// A small file's buffer filled: it grew since its `fstat`; the rest is read a step at a time.
			if (bytesRead === buffer.length && buffer.length < CHUNK) buffer = Buffer.allocUnsafe(CHUNK);
		}
	} catch (error) {
		const code = codeOf(error);
		if (GONE.has(code)) return { kind: "gone" };
		if (outOfDescriptors(error)) return { kind: "unknown", error };
		return { kind: "other" };
	} finally {
		await handle?.close();
	}
}

/** What a link gone between its listing and its `readlink` is seen as: a target no link names. */
const GONE_LINK = "\u0000gone";

/**
 * Lists the directory at `path`, never through a link: a link (or anything but a directory) there is no directory, gone
 * for the watcher. `undefined` once `context` ended (checked before each step: none starts after it).
 */
async function listOnce(path: string, context: Context): Promise<Listing | undefined> {
	try {
		const stats = await lstat(path, { bigint: true });
		if (ended(context)) return undefined;
		if (!stats.isDirectory()) return { kind: "gone" };
		const identity = identityOf(stats);
		const read = await readdir(path, { withFileTypes: true });
		if (ended(context)) return undefined;
		const links = read.filter((entry) => entry.isSymbolicLink());
		const targets = await Promise.all(links.map((link) => readlink(join(path, link.name)).catch(() => GONE_LINK)));
		const directories = new Set(read.filter((entry) => entry.isDirectory()).map(({ name }) => name));
		const entries = entriesOf(read, new Map(links.map((link, index) => [link.name, targets[index]!])));
		return { kind: "listed", identity, entries, directories };
	} catch (error) {
		return outOfDescriptors(error) ? { kind: "unknown", error } : { kind: "gone" };
	}
}

/**
 * The entries `read` of the directory at `path` by name, each a link's target, read now ("" for anything else): for a
 * listing made synchronously (the watcher's walk when it starts tracking a tree).
 */
export function entriesNow(path: string, read: readonly Dirent[]): Map<string, string> {
	const targets = new Map<string, string>();
	for (const entry of read) if (entry.isSymbolicLink()) targets.set(entry.name, linkTargetNow(join(path, entry.name)));
	return entriesOf(read, targets);
}

/** The entries `read` by name, each its link target in `targets` or "". */
function entriesOf(read: readonly Dirent[], targets: ReadonlyMap<string, string>): Map<string, string> {
	const entries = new Map<string, string>();
	for (const entry of read) entries.set(entry.name, targets.get(entry.name) ?? "");
	return entries;
}

/** The target of the link at `path`; `GONE_LINK` when it is gone meanwhile. */
function linkTargetNow(path: string): string {
	try {
		return readlinkSync(path);
	} catch {
		return GONE_LINK;
	}
}

/**
 * The identity of a directory from its stats (`lstat`, as bigints): its inode and birth time. An inode is reused at once
 * by a directory made again; its birth time is new.
 */
export function identityOf(stats: BigIntStats): string {
	return `${stats.ino}:${stats.birthtimeNs}`;
}

/** Whether `error` says the process has no descriptor to spare (no answer, not a change). */
export function outOfDescriptors(error: unknown): boolean {
	return OUT_OF_DESCRIPTORS.has(codeOf(error));
}

/** Whether `context` ended (its signal aborted). */
function ended(context: Context): boolean {
	return context.abortSignal?.aborted === true;
}

/** A Node error's code: a trust boundary of a kind, Node's errors carry their `code`. */
function codeOf(error: unknown): string {
	return (error as NodeJS.ErrnoException).code ?? "";
}
