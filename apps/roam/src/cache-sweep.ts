// What a start clears out of a Pi's cache directory, once it serves: nobody waits for it, and what a stop leaves goes at
// the next start.
// - `node/`: the workers' compile cache until 2026-12-23. The workers gave its name on to every command they ran
//   (`NODE_COMPILE_CACHE`), so whatever Node program an agent started kept its code there: over a million files on one Pi.
// - `workers/`, the workers' compile cache since: Node keeps each of its versions a folder of its own there, and one that
//   no longer runs is never read again.
// A million files take minutes: one file at a time and a rest after each few, so that the server hardly notices. A link
// in a folder's place is never followed: what it leads to may be someone's own.

import { lstat, opendir, readdir, rmdir, unlink } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

/** How many files go before a rest, and how long it is: about 2,000 files a second. */
const FEW = 100;
const REST_MS = 50;

/** Clears `cacheDir` as this file's head says, until done or `signal` aborts. It never fails: a cache is no one's data. */
export async function sweepCache(cacheDir: string, signal: AbortSignal | undefined): Promise<void> {
	const workers = join(cacheDir, "workers");
	const versions = (await isFolder(workers)) ? await readdir(workers).catch((): string[] => []) : [];
	const old = versions.filter((name) => /^v\d+\.\d+\.\d+-/.test(name) && !name.startsWith(`${process.version}-`));
	const removed = { files: 0 };
	for (const path of [join(cacheDir, "node"), ...old.map((name) => join(workers, name))]) {
		try {
			if (await isFolder(path)) await remove(path, removed, signal);
		} catch {
			// Not there, not ours to remove, or the server closes: the next start looks again.
		}
	}
}

/** Whether `path` is a folder itself, no link to one. */
async function isFolder(path: string): Promise<boolean> {
	return (await lstat(path).catch(() => undefined))?.isDirectory() === true;
}

/** Removes the folder `path` with all in it, a link in it as a link; `removed` counts the files for the rests. */
async function remove(path: string, removed: { files: number }, signal: AbortSignal | undefined): Promise<void> {
	for await (const entry of await opendir(path, { bufferSize: FEW })) {
		signal?.throwIfAborted();
		const at = join(path, entry.name);
		if (entry.isDirectory()) await remove(at, removed, signal);
		else await unlink(at);
		if (++removed.files % FEW === 0) await sleep(REST_MS, undefined, { signal, ref: false });
	}
	await rmdir(path);
}
