// What the watcher's readers read of the paths it tracks (decision "A base change answers restart needed", D136, D154,
// D172, D179): for a file, each reader's hash of the bytes it got (a facet's build, a discovery's `package.json`), the
// reader's own baseline until it reads again; for a directory, what was last seen of it: missing, not listed yet (no
// descriptor to list it), or listed (its identity and its entries, a link entry with its own inode). No timestamps: an
// apply reads every tracked file and compares its bytes with each reader's hash, and lists every tracked directory and
// compares what it finds with what was seen. A file is tracked while a reader holds it and forgotten with its last
// reader; a directory while held: the map is bounded by what is watched.

import { awaitWithContext, type Context } from "../../context/index.ts";
import type { ContentRead, ContentReads, Listing } from "./content-reads.ts";

/** A tracked file's readers' hashes, and what a look's read of it gave (`unknown`: no descriptor). */
export type FileLook = {
	readonly path: string;
	readonly hashes: readonly (string | undefined)[];
	readonly read: ContentRead;
};

/** A listing that found the directory. */
export type Listed = Extract<Listing, { readonly kind: "listed" }>;

/**
 * The entries to leave out of what is committed of each directory, by its path: subdirectories gone before the sweep
 * could list them, though their parent's listing names them (two observations disagree: never seen, so one made there
 * later is new).
 */
export type Omitted = ReadonlyMap<string, ReadonlySet<string>>;

/** What was last seen of a tracked directory. */
export type DirectoryState = { readonly kind: "missing" } | { readonly kind: "unlisted" } | Listed;

/** What a directory not there is seen as. */
export const MISSING: DirectoryState = { kind: "missing" };

/** What a directory its listing found no descriptor for is seen as: listed by the next look, its entries all new. */
export const UNLISTED: DirectoryState = { kind: "unlisted" };

/**
 * How a tracked directory changed since it was last seen: entries that came, went or are another link now (`names`;
 * `listing` what was found); gone (it was there or not listed yet); or there with entries all new to the watcher
 * (`listing`): missing before, not listed before, or another directory now (`replaced`: what was seen beneath the old one
 * is stale).
 */
export type DirectoryChange =
	| { readonly kind: "entries"; readonly path: string; readonly names: readonly string[]; readonly listing: Listed }
	| { readonly kind: "went"; readonly path: string }
	| { readonly kind: "new"; readonly path: string; readonly listing: Listed; readonly replaced: boolean };

/** What a look found: every tracked file read, and each directory that changed. */
export type Look = {
	/** Every tracked file it read, with its readers' hashes. */
	readonly files: readonly FileLook[];
	/** The tracked files read elsewhere (`look`'s `elsewhere`), with their readers' hashes. */
	readonly elsewhere: ReadonlyMap<string, readonly (string | undefined)[]>;
	readonly directories: readonly DirectoryChange[];
	/** The directories that could not be listed for want of descriptors (left as they were), and the error. */
	readonly unlisted: readonly string[];
	readonly error: unknown;
	/**
	 * Makes what this look saw of the directories what was last seen (after their changes were marked), but the
	 * directories `omitted` names in each (`Omitted`).
	 */
	commit(omitted: Omitted): void;
};

/** A tracked file: its readers, one as fields, several in a map. */
type FileEntry = {
	readonly kind: "file";
	/** The only reader, while there is one (`undefined` with several, in `readers`). */
	reader: string | undefined;
	/** The hash of the bytes the only reader got (`undefined`: none known: any read differs). */
	hash: string | undefined;
	/** Every reader's hash, from the second reader on. */
	readers: Map<string, string | undefined> | undefined;
};

/** A tracked directory: what was last seen of it, its holds. */
type DirectoryEntry = { readonly kind: "directory"; holds: number; seen: DirectoryState };

/** The readers of the tracked paths, and the listings of the tracked directories. */
export class Fingerprints {
	readonly #entries = new Map<string, FileEntry | DirectoryEntry>();

	/** How many paths are tracked. */
	get size(): number {
		return this.#entries.size;
	}

	/**
	 * Holds the file at `path` for `reader`, which got bytes of `hash` (`undefined`: none known, any read differs). A
	 * reader that holds it already takes its new hash; the others keep theirs.
	 */
	holdFile(path: string, reader: string, hash?: string): void {
		const entry = this.#entries.get(path);
		if (entry === undefined || entry.kind === "directory") {
			this.#entries.set(path, { kind: "file", reader, hash, readers: undefined });
			return;
		}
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

	/** Every reader's hash of the file at `path`; `undefined` when no reader holds it. */
	readerHashes(path: string): readonly (string | undefined)[] | undefined {
		const entry = this.#entries.get(path);
		return entry?.kind === "file" ? hashesOf(entry) : undefined;
	}

	/** Lets go of `reader`'s hold of the file at `path`; the file is forgotten with its last reader. */
	releaseFile(path: string, reader: string): void {
		const entry = this.#entries.get(path);
		if (entry === undefined || entry.kind === "directory") return;
		if (entry.readers === undefined) {
			if (entry.reader === reader) this.#entries.delete(path);
			return;
		}
		// A reader that does not hold the file changes nothing: a map always holds two readers or more.
		entry.readers.delete(reader);
		if (entry.readers.size > 1) return;
		// One reader left: back to fields.
		const [[only, hash]] = entry.readers;
		entry.reader = only;
		entry.hash = hash;
		entry.readers = undefined;
	}

	/** Holds the directory at `path` (once more if held) with `seen`, what was just seen of it. */
	holdDirectory(path: string, seen: DirectoryState): void {
		const entry = this.#entries.get(path);
		if (entry?.kind !== "directory") {
			this.#entries.set(path, { kind: "directory", holds: 1, seen });
			return;
		}
		entry.holds++;
		entry.seen = seen;
	}

	/**
	 * Holds the directory at `path` once more, keeping what was seen of it (missing when it was not held): a hold that
	 * keeps a tree's own directory tracked while it is missing, never replacing what another hold's listing saw.
	 */
	anchorDirectory(path: string): void {
		const entry = this.#entries.get(path);
		if (entry?.kind === "directory") entry.holds++;
		else this.#entries.set(path, { kind: "directory", holds: 1, seen: MISSING });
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
	 * Reads every tracked file (but those `elsewhere` reads: their readers' hashes are given back) and lists every
	 * tracked directory through `reads` (at most a few at once), and tells what it found: each file with its readers'
	 * hashes (the taker compares), each directory that changed (`DirectoryChange`), each one it could not list. What it
	 * saw of the directories becomes what was last seen only through `commit`. Rejects at `context`'s abort, reads still
	 * waiting dropped.
	 */
	async look(reads: ContentReads, elsewhere: (path: string) => boolean, context: Context): Promise<Look> {
		const others = new Map<string, readonly (string | undefined)[]>();
		const tracked: [string, FileEntry | DirectoryEntry][] = [];
		for (const [path, entry] of this.#entries) {
			if (entry.kind === "file" && elsewhere(path)) others.set(path, hashesOf(entry));
			else tracked.push([path, entry]);
		}
		const results = await awaitWithContext(
			Promise.all(
				tracked.map(([path, entry]) =>
					entry.kind === "file" ? reads.read(path, context) : reads.list(path, context),
				),
			),
			context,
		);
		// A read that ended with the context answers nothing: the look is rejected as a whole.
		context.abortSignal?.throwIfAborted();
		const files: FileLook[] = [];
		const directories: DirectoryChange[] = [];
		const unlisted: string[] = [];
		// Each directory with what this look saw of it (`undefined`: no answer, what was seen stays, but its omissions).
		const seen: [DirectoryEntry, string, DirectoryState | undefined][] = [];
		let error: unknown;
		for (const [index, [path, entry]] of tracked.entries()) {
			// Defined: a read answers nothing only once the context ended, which rejected above.
			const result = results[index]!;
			if (entry.kind === "file") {
				files.push({ path, hashes: hashesOf(entry), read: result as ContentRead });
				continue;
			}
			const listing = result as Listing;
			if (listing.kind === "unknown") {
				unlisted.push(path);
				error = listing.error;
				// A child the sweep knows is gone leaves what was seen of its parent too, without a fresh listing of it.
				seen.push([entry, path, undefined]);
				continue;
			}
			const change = changeOf(path, entry.seen, listing);
			if (change !== undefined) directories.push(change);
			seen.push([entry, path, listing.kind === "gone" ? MISSING : listing]);
		}
		const commit = (omitted: Omitted) => this.#commit(seen, omitted);
		return { files, elsewhere: others, directories, unlisted, error, commit };
	}

	/**
	 * Makes what a look saw of the directories what was last seen (a directory it could not list keeps what was seen),
	 * but the entries `omitted` names.
	 */
	#commit(seen: readonly [DirectoryEntry, string, DirectoryState | undefined][], omitted: Omitted): void {
		for (const [entry, path, saw] of seen) {
			const state = saw ?? entry.seen;
			entry.seen = state.kind === "listed" ? listedWithout(path, state, omitted) : state;
		}
	}
}

/**
 * `listing` of the directory at `dir` without the subdirectories `omitted` names in it (one it lists as a file or a link
 * stays: that entry is there); the listing itself when there are none.
 */
export function listedWithout(dir: string, listing: Listed, omitted: Omitted): Listed {
	const named = omitted.get(dir);
	if (named === undefined) return listing;
	const names = [...named].filter((name) => listing.directories.has(name));
	if (names.length === 0) return listing;
	const entries = new Map(listing.entries);
	const directories = new Set(listing.directories);
	for (const name of names) {
		entries.delete(name);
		directories.delete(name);
	}
	return { ...listing, entries, directories };
}

/** How the directory at `path`, last seen as `before`, changed by `now`; `undefined` when it did not. */
function changeOf(
	path: string,
	before: DirectoryState,
	now: Listed | { readonly kind: "gone" },
): DirectoryChange | undefined {
	if (now.kind === "gone") return before.kind === "missing" ? undefined : { kind: "went", path };
	if (before.kind !== "listed") return { kind: "new", path, listing: now, replaced: false };
	if (before.identity !== now.identity) return { kind: "new", path, listing: now, replaced: true };
	const names = changedEntries(before, now);
	return names.length === 0 ? undefined : { kind: "entries", path, names, listing: now };
}

/** Every reader's hash of a file entry. */
function hashesOf(entry: FileEntry): readonly (string | undefined)[] {
	return entry.readers === undefined ? [entry.hash] : [...entry.readers.values()];
}

/** The names that came, went, are another kind (a file, a directory) or name another link in `now` than in `before`. */
function changedEntries(before: Listed, now: Listed): string[] {
	const changed: string[] = [];
	for (const [name, link] of now.entries) {
		if (before.entries.get(name) !== link || before.directories.has(name) !== now.directories.has(name))
			changed.push(name);
	}
	for (const name of before.entries.keys()) if (!now.entries.has(name)) changed.push(name);
	return changed;
}
