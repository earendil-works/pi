// The reads of file contents the watcher compares (decision "A base change answers restart needed", D154): every one
// through one limiter per watcher, at most `DESCRIPTORS` open at once, each opened without blocking and checked to be
// a regular file before its bytes count. What a read gives is told apart: the bytes' hash, nothing there, something
// whose bytes cannot be what ran (a pipe, a socket, a device, a directory, no access, an I/O error), or no answer for
// want of descriptors (the process is out of them elsewhere), which is never taken for a change.

import { constants } from "node:fs";
import { type FileHandle, open } from "node:fs/promises";
import { contentHash } from "./base-inputs.ts";

/** What a read of a file's contents gave. */
export type ContentRead =
	| { readonly kind: "bytes"; readonly hash: string }
	| { readonly kind: "gone" }
	| { readonly kind: "other" }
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

/** One watcher's reads of file contents, at most `DESCRIPTORS` at once. */
export class ContentReads {
	#open = 0;
	/** The reads waiting for a descriptor, in order. */
	readonly #waiting: (() => void)[] = [];

	/** Reads the file at `path` once a descriptor is free. */
	async read(path: string): Promise<ContentRead> {
		if (this.#open === DESCRIPTORS) await new Promise<void>((resolve) => this.#waiting.push(resolve));
		else this.#open++;
		try {
			return await readOnce(path);
		} finally {
			// The descriptor goes to the next waiting read, or is free.
			const next = this.#waiting.shift();
			if (next === undefined) this.#open--;
			else next();
		}
	}
}

/**
 * Reads the file at `path`: opened without blocking (a pipe put there opens without waiting for a writer), checked to
 * be a regular file on that descriptor before its bytes count (a pipe's end of input is no empty file).
 */
async function readOnce(path: string): Promise<ContentRead> {
	let handle: FileHandle | undefined;
	try {
		handle = await open(path, constants.O_RDONLY | constants.O_NONBLOCK);
		if (!(await handle.stat()).isFile()) return { kind: "other" };
		return { kind: "bytes", hash: contentHash(await handle.readFile()) };
	} catch (error) {
		// A trust boundary of a kind: Node's errors carry their `code`.
		const code = (error as NodeJS.ErrnoException).code ?? "";
		if (GONE.has(code)) return { kind: "gone" };
		if (OUT_OF_DESCRIPTORS.has(code)) return { kind: "unknown", error };
		return { kind: "other" };
	} finally {
		await handle?.close();
	}
}
