// What the watcher last saw of each path it tracks (decision "A base change answers restart needed", D136, D154): a
// file's identity, size and timestamps with, for each reader of it, the hash of the bytes that reader got (a facet's
// build, a base record, a discovery's `package.json`), and a directory's identity, timestamps and entries (a symbolic
// link entry with its own identity), each with the time it was taken. A look stats every path again and tells what
// changed since, also what is "racily clean" (the same stats, but changed within the timestamp granularity of the time
// they were taken, where a later save can leave the same stats); what it saw becomes the baseline only when its taker
// commits it, after it marked what it saw, so a look that is abandoned consumes nothing. A file is tracked while a
// reader holds it and forgotten with its last reader; a directory while held: the map is bounded by what is watched.

import { type Dirent, lstatSync, readdirSync, type Stats, statSync } from "node:fs";
import { lstat, stat } from "node:fs/promises";
import { join } from "node:path";
import { awaitWithContext, type Context } from "../../context/index.ts";

/** What a look found changed at a path: a file with its readers' hashes, a directory's entries, a directory replaced. */
export type Seen =
	| { readonly kind: "file"; readonly path: string; readonly hashes: readonly (string | undefined)[] }
	| { readonly kind: "directory"; readonly path: string; readonly entries: readonly string[] }
	| { readonly kind: "replaced"; readonly path: string };

/**
 * A look's findings: what changed, the directories it could not list for want of descriptors (no answer: left as they
 * were, looked at again next time) with the error, and how to take what it saw as the baseline (`commit`, but the
 * paths it is told to leave out, to look at again).
 */
export type Look = {
	readonly seen: readonly Seen[];
	readonly unread: readonly string[];
	readonly error: unknown;
	commit(except: ReadonlySet<string>): void;
};

/** The identity and timestamps a stat gives: an inode of -1 for nothing there. */
type Stamp = { ino: number; size: number; mtimeMs: number; ctimeMs: number };

/** A tracked file: its stamp, its readers (one as fields, several in a map), when its stamp was taken. */
type FileEntry = Stamp & {
	readonly kind: "file";
	/** The only reader, while there is one (`undefined` with several, in `readers`). */
	reader: string | undefined;
	/** The hash of the bytes the only reader got (`undefined`: none known). */
	hash: string | undefined;
	/** Every reader's hash, from the second reader on. */
	readers: Map<string, string | undefined> | undefined;
	takenAt: number;
};

/** A tracked directory: its stamp, its entries (a link's identity by name, 0 for no link), its holds, when taken. */
type DirectoryEntry = Stamp & {
	readonly kind: "directory";
	holds: number;
	entries: Map<string, number>;
	takenAt: number;
};

/** What a look saw of one changed path, kept until it is committed. */
type Looked =
	| { readonly kind: "file"; readonly entry: FileEntry; readonly stamp: Stamp }
	| {
			readonly kind: "directory";
			readonly entry: DirectoryEntry;
			readonly stamp: Stamp;
			readonly entries: Map<string, number> | undefined;
	  };

/** The stamp of a path that is not there. */
const NOTHING: Stamp = { ino: -1, size: 0, mtimeMs: 0, ctimeMs: 0 };

/**
 * How close to the time a stat was taken a change may lie and still leave the same stats behind it: a timestamp tick
 * (Linux stamps files from a coarse clock, a few milliseconds) with room to spare, on either side (a timestamp beyond
 * it in the future is no save in that tick: a skewed clock or an archive, its file not read again at every look). A
 * file system with coarser timestamps (FAT's 2 s) or a clock skewed from this process's (a network file system) can
 * hide a save in that window.
 */
const RACY_MS = 50;

/** The paths a watcher tracks and what it last saw of each. */
export class Fingerprints {
	readonly #entries = new Map<string, FileEntry | DirectoryEntry>();

	/** How many paths are tracked. */
	get size(): number {
		return this.#entries.size;
	}

	/**
	 * Holds the file at `path` for `reader`, which read it as of `since` (a change after that is racy) and got bytes of
	 * `hash` (`undefined`: none known, a change is reported as is). A reader that holds it already takes its new hash.
	 * The file is seen as it is now when first held, else as last seen.
	 */
	holdFile(path: string, reader: string, since: number, hash?: string): void {
		const entry = this.#entries.get(path);
		if (entry === undefined || entry.kind === "directory") {
			const stamp = stampNow(path, statSync);
			this.#entries.set(path, { kind: "file", ...stamp, reader, hash, readers: undefined, takenAt: since });
			return;
		}
		entry.takenAt = Math.min(entry.takenAt, since);
		if (entry.readers !== undefined) entry.readers.set(reader, hash);
		else if (entry.reader === reader) entry.hash = hash;
		else {
			entry.readers = new Map([
				[entry.reader!, entry.hash],
				[reader, hash],
			]);
			entry.reader = undefined;
			entry.hash = undefined;
		}
	}

	/** Lets go of `reader`'s hold of the file at `path`; the file is forgotten with its last reader. */
	releaseFile(path: string, reader: string): void {
		const entry = this.#entries.get(path);
		if (entry === undefined || entry.kind === "directory") return;
		if (entry.readers === undefined) {
			if (entry.reader === reader) this.#entries.delete(path);
			return;
		}
		entry.readers.delete(reader);
		if (entry.readers.size > 1) return;
		// One reader left: back to fields.
		const [[only, hash]] = entry.readers;
		entry.reader = only;
		entry.hash = hash;
		entry.readers = undefined;
	}

	/** Holds the directory at `path` (once more if held), its entries as they are now when first held. */
	holdDirectory(path: string): void {
		const entry = this.#entries.get(path);
		if (entry?.kind === "directory") {
			entry.holds++;
			return;
		}
		const takenAt = Date.now();
		const stamp = stampNow(path, lstatSync);
		const listed = entriesOf(path);
		const entries = listed.kind === "listed" ? listed.entries : new Map<string, number>();
		this.#entries.set(path, { kind: "directory", ...stamp, holds: 1, entries, takenAt });
	}

	/** Lets go of one hold of the directory at `path`; forgotten with its last. */
	releaseDirectory(path: string): void {
		const entry = this.#entries.get(path);
		if (entry?.kind === "directory" && --entry.holds === 0) this.#entries.delete(path);
	}

	/** Forgets every path (the watcher's close). */
	clear(): void {
		this.#entries.clear();
	}

	/**
	 * Stats every tracked path again and returns what changed since it was seen, in no particular order, and the commit
	 * that makes what this look saw the baseline (the taker calls it once it marked what it took: an abandoned look
	 * changes nothing). A file changed or racy is reported with its readers' hashes (the taker compares the bytes); a
	 * directory changed or racy is listed again and reported with the entries that came, went or are another link now;
	 * one that is gone or another directory now (another inode) is reported replaced. Rejects at `context`'s abort.
	 */
	async look(context: Context): Promise<Look> {
		const takenAt = Date.now();
		const stated = await awaitWithContext(
			Promise.all(
				[...this.#entries].map(async ([path, entry]) => ({ path, entry, stats: await statsOf(path, entry) })),
			),
			context,
		);
		const seen: Seen[] = [];
		const unread: string[] = [];
		let error: unknown;
		const looked = new Map<string, Looked>();
		for (const { path, entry, stats } of stated) {
			// Let go of meanwhile (or held again as another entry), or a later look's view already taken.
			if (this.#entries.get(path) !== entry || entry.takenAt > takenAt) continue;
			// Compared with the stats as they come: a stamp is made only for a path that changed.
			if (sameStamp(entry, stats) && !racy(stats, entry.takenAt)) continue;
			const stamp = stats === undefined ? NOTHING : stampFrom(stats);
			if (entry.kind === "file") {
				looked.set(path, { kind: "file", entry, stamp });
				seen.push({ kind: "file", path, hashes: hashesOf(entry) });
				continue;
			}
			const listed = stamp.ino === -1 ? undefined : entriesOf(path);
			if (listed?.kind === "unknown") {
				unread.push(path);
				error = listed.error;
				continue;
			}
			const entries = listed?.kind === "listed" ? listed.entries : undefined;
			looked.set(path, { kind: "directory", entry, stamp, entries });
			if (entries === undefined || stamp.ino !== entry.ino) seen.push({ kind: "replaced", path });
			else {
				const changed = changedEntries(entry.entries, entries);
				if (changed.length > 0) seen.push({ kind: "directory", path, entries: changed });
			}
		}
		return { seen, unread, error, commit: (except) => this.#commit(looked, takenAt, except) };
	}

	/** Makes what a look taken at `takenAt` saw the baseline, but for the paths in `except` and entries changed since. */
	#commit(looked: ReadonlyMap<string, Looked>, takenAt: number, except: ReadonlySet<string>): void {
		for (const [path, each] of looked) {
			const { entry, stamp } = each;
			if (except.has(path) || this.#entries.get(path) !== entry || entry.takenAt > takenAt) continue;
			entry.ino = stamp.ino;
			entry.size = stamp.size;
			entry.mtimeMs = stamp.mtimeMs;
			entry.ctimeMs = stamp.ctimeMs;
			entry.takenAt = takenAt;
			if (each.kind === "directory") each.entry.entries = each.entries ?? new Map<string, number>();
		}
	}
}

/** Every reader's hash of a file entry. */
function hashesOf(entry: FileEntry): readonly (string | undefined)[] {
	return entry.readers === undefined ? [entry.hash] : [...entry.readers.values()];
}

/** The names that came, went, or name another link in `now` than in `before`. */
function changedEntries(before: ReadonlyMap<string, number>, now: ReadonlyMap<string, number>): string[] {
	const changed: string[] = [];
	for (const [name, link] of now) if (before.get(name) !== link) changed.push(name);
	for (const name of before.keys()) if (!now.has(name)) changed.push(name);
	return changed;
}

/**
 * Whether `stats` show a change within `RACY_MS` of `takenAt` (before or after it): the same stats may hide a save in
 * that tick.
 */
function racy(stats: Stats | undefined, takenAt: number): boolean {
	if (stats === undefined) return false;
	const changed = Math.max(stats.mtimeMs, stats.ctimeMs);
	return changed >= takenAt - RACY_MS && changed <= takenAt + RACY_MS;
}

/** Whether a tracked path's stamp is what `stats` say now (`undefined`: nothing there). */
function sameStamp(entry: Stamp, stats: Stats | undefined): boolean {
	if (stats === undefined) return entry.ino === -1;
	return (
		entry.ino === stats.ino &&
		entry.size === stats.size &&
		entry.mtimeMs === stats.mtimeMs &&
		entry.ctimeMs === stats.ctimeMs
	);
}

/** The stats of `path` now, a directory not followed through a link; `undefined` for nothing there. */
async function statsOf(path: string, entry: FileEntry | DirectoryEntry): Promise<Stats | undefined> {
	try {
		return await (entry.kind === "directory" ? lstat(path) : stat(path));
	} catch {
		return undefined;
	}
}

/** The stamp of `path` now, synchronously, by `look` (`statSync`, or `lstatSync` for a directory). */
function stampNow(path: string, look: (path: string) => Stats): Stamp {
	try {
		return stampFrom(look(path));
	} catch {
		return NOTHING;
	}
}

/** A stat's stamp. */
function stampFrom({ ino, size, mtimeMs, ctimeMs }: Stats): Stamp {
	return { ino, size, mtimeMs, ctimeMs };
}

/**
 * The entries of the directory at `path` by name, each a link's own inode (a link replaced by another one of the same
 * name is another entry: a plugin root's link retargeted) or 0; `gone` when it cannot be read, `unknown` when no
 * descriptor was free to list it (no answer).
 */
function entriesOf(
	path: string,
):
	| { readonly kind: "listed"; readonly entries: Map<string, number> }
	| { readonly kind: "gone" }
	| { readonly kind: "unknown"; readonly error: unknown } {
	let read: Dirent[];
	try {
		read = readdirSync(path, { withFileTypes: true });
	} catch (error) {
		// A trust boundary of a kind: Node's errors carry their `code`.
		const code = (error as NodeJS.ErrnoException).code;
		return code === "EMFILE" || code === "ENFILE" ? { kind: "unknown", error } : { kind: "gone" };
	}
	const entries = new Map<string, number>();
	for (const entry of read) entries.set(entry.name, entry.isSymbolicLink() ? linkIdentity(join(path, entry.name)) : 0);
	return { kind: "listed", entries };
}

/** The inode of the link at `path` itself (not its target); 0 when it is gone meanwhile. */
function linkIdentity(path: string): number {
	try {
		return lstatSync(path).ino;
	} catch {
		return 0;
	}
}
