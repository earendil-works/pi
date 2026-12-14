// Base code compared with what runs (decisions "A base change answers restart needed", "The plugins state names the
// changed base files"; design §21): the records of the running base artifacts (the server's own code, hashed when the
// component is created; each base bundle's, the bytes its loader read), and `base`, the files that differ from them or
// are gone, and the source files new in a base directory (ones the start's inventory lacks), in order, each once. The
// file watcher's states decide: a file is compared when its state changes and when a record comes; a revert leaves it
// unnamed again. The list is one array, kept until a file enters or leaves it.

import { closeSync, constants, type Dirent, fstatSync, lstatSync, openSync, readdirSync, readFileSync } from "node:fs";
import { basename, dirname, extname, join } from "node:path";
import { awaitWithContext, type Context } from "../../context/index.ts";
import type { FileState } from "../files/file-scan.ts";
import { type FileChanges, filesIn } from "../files/file-snapshot.ts";
import { IGNORED, ignored, under } from "../files/file-targets.ts";
import type { FileWatcher } from "../files/file-watcher.ts";
import { type BaseInputs, contentHash } from "./base-inputs.ts";

/** The files of a base directory that are code: one added there is named in `base` (a swap file or a note is not). */
const SOURCE_EXTENSIONS = new Set([".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs", ".json", ".css"]);

/**
 * What a comparison takes for something at a base path whose bytes cannot be what ran (a link, a pipe, a device, a
 * directory, no access): a hash no bytes have, so it differs.
 */
const NOT_A_FILE = "not a readable regular file";

/** The base records and the base files that differ from them. */
export class BaseRecords {
	readonly #files: FileWatcher;
	/** The base directories (watched as trees): a source file new in one is named. */
	readonly #dirs: readonly string[];
	/** Called when the list changed (a file entered or left it). */
	readonly #changed: () => void;
	/** What each running base artifact read: each file's bytes' hash, by real path (the server's own first). */
	readonly #records: BaseInputs[] = [];
	/** The server's own record: `base`'s files and the source files of its directories at the start (their inventory). */
	readonly #own: BaseInputs;
	/** Every file a record names. */
	readonly #recorded = new Set<string>();
	/** The recorded files that differ now (changed or gone). */
	readonly #differing = new Set<string>();
	/** The source files new in a base directory. */
	readonly #added = new Set<string>();
	/** `#differing` and `#added` in order, each once: one array, kept until a file enters or leaves the list. */
	#list: string[] | undefined;

	/**
	 * Records the server's own base code `base` (files and directories, real paths, none under `node_modules` or
	 * `.git`), hashed now: the bytes Node loaded, as far as a read now can tell. The directories are watched as trees.
	 */
	constructor(files: FileWatcher, base: readonly string[], changed: () => void) {
		this.#files = files;
		this.#changed = changed;
		this.#dirs = base.filter(isDirectory);
		for (const dir of this.#dirs) files.watchTree(dir);
		const record = new Map<string, string>();
		for (const file of base.flatMap((path) => (this.#dirs.includes(path) ? sourceFiles(path) : [path]))) {
			const hash = hashNow(file);
			if (hash !== undefined) record.set(file, hash);
		}
		this.#own = record;
		this.#add(record);
	}

	/**
	 * Adds a running base artifact's record (files under `node_modules` or `.git` left out): each file is watched and
	 * compared once a scan saw it. Settles once that scan committed (or `context`, the watcher's own, ended).
	 */
	async record(inputs: BaseInputs, context: Context): Promise<void> {
		const record = new Map<string, string>();
		for (const [path, hash] of inputs) if (!ignored(path)) record.set(path, hash);
		this.#add(record);
		try {
			await this.#files.sweep(context);
		} catch {
			// The close: nothing more is compared.
			return;
		}
		for (const path of record.keys()) this.#compare(path);
	}

	/** The source files in the base directories that the start's inventory lacks, once each had its first scan. */
	async inventory(context: Context): Promise<void> {
		for (const dir of this.#dirs) await awaitWithContext(this.#files.scannedOver(dir, context), context);
		const layout = this.#files.layout();
		for (const dir of this.#dirs) this.#addedAmong(filesIn(layout, dir));
	}

	/** Compares what `changes` names: the recorded files whose state changed, the source files that came or went. */
	changed(changes: FileChanges): void {
		for (const path of changes.content) if (this.#recorded.has(path)) this.#compare(path);
		this.#addedAmong(changes.entries);
	}

	/** The base files that differ or are new, in order: the same array until a file enters or leaves it. */
	list(): readonly string[] {
		this.#list ??= [...new Set([...this.#differing, ...this.#added])].sort();
		return this.#list;
	}

	/** Keeps `record` and watches and wants its files. */
	#add(record: BaseInputs): void {
		this.#records.push(record);
		for (const path of record.keys()) {
			if (this.#recorded.has(path)) continue;
			this.#recorded.add(path);
			this.#files.want(path);
			this.#files.watchDirectory(dirname(path));
		}
	}

	/**
	 * Takes the source files among `paths` that are in a base directory and not in the inventory as added, or not (a
	 * directory named like a source file is none).
	 */
	#addedAmong(paths: Iterable<string>): void {
		const { names } = this.#files.layout();
		for (const path of paths) {
			if (this.#own.has(path) || !SOURCE_EXTENSIONS.has(extname(path))) continue;
			if (!this.#dirs.some((dir) => under(dir, path))) continue;
			const there = !names.has(path) && names.get(dirname(path))?.has(basename(path)) === true;
			this.#name(path, this.#added, there);
		}
	}

	/** Compares recorded file `path`: it differs while a record has other bytes for it (or it is gone). */
	#compare(path: string): void {
		const state = this.#files.state(path);
		// Not seen yet, or no descriptor to read it: what was decided stays.
		if (state === undefined) return;
		const hash = hashOf(state);
		const differs = this.#records.some((record) => {
			const recorded = record.get(path);
			return recorded !== undefined && recorded !== hash;
		});
		this.#name(path, this.#differing, differs);
	}

	/** Puts `path` in `set` or takes it out (`present`); a change of the list itself makes a new one, published. */
	#name(path: string, set: Set<string>, present: boolean): void {
		const named = this.#differing.has(path) || this.#added.has(path);
		if (present) set.add(path);
		else set.delete(path);
		if (named === (this.#differing.has(path) || this.#added.has(path))) return;
		this.#list = undefined;
		this.#changed();
	}
}

/** The hash a comparison takes for `state`: its bytes', none for nothing there, `NOT_A_FILE` for anything else. */
function hashOf(state: FileState): string | undefined {
	if (state.kind === "file") return state.hash;
	return state.kind === "gone" ? undefined : NOT_A_FILE;
}

/**
 * Whether `path` is a directory, never following a link; one that cannot be read (gone, a link loop, no access) is
 * none.
 */
function isDirectory(path: string): boolean {
	try {
		return lstatSync(path, { throwIfNoEntry: false })?.isDirectory() === true;
	} catch {
		return false;
	}
}

/** The source files at `path`: itself when it is one, every one under it (ignored directories skipped) when a directory. */
function sourceFiles(path: string): string[] {
	if (!isDirectory(path)) return SOURCE_EXTENSIONS.has(extname(path)) ? [path] : [];
	let entries: Dirent[];
	try {
		entries = readdirSync(path, { withFileTypes: true });
	} catch {
		return [];
	}
	return entries.flatMap((entry) => (IGNORED.has(entry.name) ? [] : sourceFiles(join(path, entry.name))));
}

/**
 * The hash of the bytes of the regular file at `path` now (synchronously: right after the start, the bytes Node
 * loaded), `undefined` when there is none: opened without blocking (a pipe put there does not wait for a writer) and
 * checked to be a regular file on that descriptor.
 */
function hashNow(path: string): string | undefined {
	let fd: number | undefined;
	try {
		fd = openSync(path, constants.O_RDONLY | constants.O_NONBLOCK);
		return fstatSync(fd).isFile() ? contentHash(readFileSync(fd)) : undefined;
	} catch {
		return undefined;
	} finally {
		if (fd !== undefined) closeSync(fd);
	}
}
