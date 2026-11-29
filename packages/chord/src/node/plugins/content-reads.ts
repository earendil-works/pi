// The reads the watcher makes of what it tracks (decision "A base change answers restart needed", D154, D172): file
// contents and directory listings, every one through one limiter per watcher, at most `DESCRIPTORS` open at once, each
// bounded by its caller's context (a read still waiting for a descriptor when that ends is dropped, one under way
// releases its descriptor and answers nothing). A file is opened without blocking and checked to be a regular file
// before its bytes count. What a read gives is told apart: the bytes' hash (or the listing), nothing there, something
// whose bytes cannot be what ran (a pipe, a socket, a device, a directory, no access, an I/O error), or no answer for
// want of descriptors (the process is out of them elsewhere), which is never taken for a change.

import { constants, type Dirent, lstatSync } from "node:fs";
import { type FileHandle, lstat, open, readdir } from "node:fs/promises";
import { join } from "node:path";
import type { Context } from "../../context/index.ts";
import { contentHash } from "./base-inputs.ts";

/** What a read of a file's contents gave. */
export type ContentRead =
	| { readonly kind: "bytes"; readonly hash: string }
	| { readonly kind: "gone" }
	| { readonly kind: "other" }
	| { readonly kind: "unknown"; readonly error: unknown };

/**
 * What a listing of a directory gave: its entries by name, each a link's own inode (a link replaced by another one of
 * the same name is another entry) or 0, and the directory's own inode (another directory made in its place is another
 * one); nothing there; or no answer for want of descriptors.
 */
export type Listing =
	| { readonly kind: "listed"; readonly ino: number; readonly entries: Map<string, number> }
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
		return this.#run(() => listOnce(path), context);
	}

	/** Runs `read` with a descriptor of its own, or nothing once `context` ended. */
	async #run<T>(read: () => Promise<T>, context: Context): Promise<T | undefined> {
		if (ended(context) || !(await this.#admit(context))) return undefined;
		try {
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
 * Reads the file at `path`: opened without blocking (a pipe put there opens without waiting for a writer), checked to
 * be a regular file on that descriptor before its bytes count (a pipe's end of input is no empty file); the read stops
 * at `context`'s end (what it gives then counts for nothing).
 */
async function readOnce(path: string, context: Context): Promise<ContentRead> {
	let handle: FileHandle | undefined;
	try {
		handle = await open(path, constants.O_RDONLY | constants.O_NONBLOCK);
		if (!(await handle.stat()).isFile()) return { kind: "other" };
		return { kind: "bytes", hash: contentHash(await handle.readFile({ signal: context.abortSignal })) };
	} catch (error) {
		const code = codeOf(error);
		if (GONE.has(code)) return { kind: "gone" };
		if (OUT_OF_DESCRIPTORS.has(code)) return { kind: "unknown", error };
		return { kind: "other" };
	} finally {
		await handle?.close();
	}
}

/** Lists the directory at `path` (not following a link to it). */
async function listOnce(path: string): Promise<Listing> {
	try {
		const { ino } = await lstat(path);
		return { kind: "listed", ino, entries: entriesOf(path, await readdir(path, { withFileTypes: true })) };
	} catch (error) {
		return OUT_OF_DESCRIPTORS.has(codeOf(error)) ? { kind: "unknown", error } : { kind: "gone" };
	}
}

/** The entries `read` of the directory at `path` by name, each a link's own inode (0 for no link, or one gone). */
export function entriesOf(path: string, read: readonly Dirent[]): Map<string, number> {
	const entries = new Map<string, number>();
	for (const entry of read) entries.set(entry.name, entry.isSymbolicLink() ? linkIdentity(join(path, entry.name)) : 0);
	return entries;
}

/** The inode of the link at `path` itself (not its target); 0 when it is gone meanwhile. */
function linkIdentity(path: string): number {
	try {
		return lstatSync(path).ino;
	} catch {
		return 0;
	}
}

/** Whether `context` ended (its signal aborted). */
function ended(context: Context): boolean {
	return context.abortSignal?.aborted === true;
}

/** A Node error's code: a trust boundary of a kind, Node's errors carry their `code`. */
function codeOf(error: unknown): string {
	return (error as NodeJS.ErrnoException).code ?? "";
}
