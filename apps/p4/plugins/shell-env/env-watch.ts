// Following environment variables of the login shell (`EnvWatch`): it reads the variables it follows
// (`login-shell-env.ts`) and tells what changed since its last read, waking only on a change, never on a clock. From a
// shell it watches the startup files the read named, through their folders (`fs.watch` on each file's folder, the
// link's and its target's for a linked dotfile, events filtered by file name; on macOS each existing file itself too,
// as a folder's watch there can miss a change: `watchFile`; a folder that is missing through its nearest existing
// parent, for the child that leads to it): any event waits 500 ms for more, then watches again what moved (a link's new
// target, a folder made or gone) and compares each file's size, time and content hash with the read's, reading again
// (tracing again) only when one differs, or when a watched folder went. Windows' registry has no files: a helper waits
// on its changes (`registry-watch.ts`), and each line it prints reads it again.
//
// What watching the home costs while nothing it follows changes: on Linux an inotify watch reports the folder's own
// entries only. On macOS `fs.watch` on a folder is an FSEvents stream, which reports every change below the folder (the
// whole home), and libuv drops those not of the folder's own entries before any JavaScript runs: measured, a process
// watching a temporary home spent 0.7 ms of CPU against 0.5 ms not watching, during an `npm install` that wrote 73,000
// files in a folder below it (3 runs each). fseventsd records those changes whether or not anything watches. The files'
// own watches on macOS hold one descriptor each (a dozen startup files) and wake only for their file.
//
// A watch that fails (a folder's watch can't start or reports an error: ENOSPC, EMFILE, EACCES, EPERM; the helper can't
// start or ends), and a first read that fails, starts over once: every watch closed, the shell read (traced) again and
// everything watched anew. A second failure stops the watch: it tells `stopped` with why, logs one line (the folder and
// the code, never a value) and follows nothing until its owner starts again (a reload of the plugin or the server's
// start). A shell that is not read (nushell) stops it at once. Values and file contents never leave memory.

import { createHash } from "node:crypto";
import { constants, type FSWatcher, statSync, watch } from "node:fs";
import { open, readdir, realpath, stat } from "node:fs/promises";
import { basename, dirname } from "node:path";
import { readLoginShell, type ShellRead, type ShellSetup, systemShellSetup } from "./login-shell-env.ts";
import {
	type RegistryHandlers,
	type RegistryWatch,
	runHelper,
	startRegistryWatch,
	type WatchTimers,
} from "./registry-watch.ts";

/** A watch of a folder or of one file, closed by its owner. */
export type Watch = { close(): void };

/**
 * What a folder's watch tells: an entry changed (`name`, `null` when the platform doesn't say), the folder went, or the
 * watch broke (`code`).
 */
export type FolderEvent =
	| { readonly kind: "change"; readonly name: string | null }
	| { readonly kind: "gone" }
	| { readonly kind: "failed"; readonly code: string };

/** How a folder's watch started: watching, the folder missing (its parent is watched then), or failed (`code`). */
export type WatchStart =
	| { readonly kind: "watching"; readonly watch: Watch }
	| { readonly kind: "missing" }
	| { readonly kind: "failed"; readonly code: string };

/**
 * What a watch uses: reading the variables, watching a folder (no event after a `gone` or `failed` one), watching a
 * file itself where a folder's watch can miss its change (`undefined`: not watched so, the folder's watch alone),
 * watching Windows' registry (its helper), a path's stamp (`Stamp`), a path's target (itself when it is no link), its
 * settle timer and its log.
 */
export type WatchDeps = {
	readonly read: (names: ReadonlySet<string>) => Promise<ShellRead>;
	readonly watchFolder: (folder: string, onEvent: (event: FolderEvent) => void) => WatchStart;
	readonly watchFile: (file: string, onChange: () => void) => Watch | undefined;
	readonly watchRegistry: (handlers: RegistryHandlers) => RegistryWatch;
	readonly stamp: (path: string) => Promise<Stamp>;
	readonly target: (path: string) => Promise<string>;
	readonly timers: WatchTimers;
	readonly log: (line: string) => void;
};

/**
 * Why a watch stopped following: a folder's watch failed (`code`, an error code), the registry's helper failed or ended
 * (`code`: its exit or error), the login shell could not be read, or it is a shell that is not read.
 */
export type StopReason =
	| { readonly kind: "folder"; readonly folder: string; readonly code: string }
	| { readonly kind: "registry"; readonly code: string }
	| { readonly kind: "unread" }
	| { readonly kind: "skipped"; readonly shell: string };

/**
 * What a watch tells: a followed variable changed or was first read (its value now, `undefined`: not set), and that it
 * stopped following (once, after which it tells nothing).
 */
export type WatchHandlers = {
	changed(name: string, value: string | undefined): void;
	stopped(reason: StopReason): void;
};

/** How long a watch waits after a file event for more before it compares. */
export const SETTLE_MS = 500;

/** One folder watched: which entries of it count (`undefined`: every one) and its watch. */
type Watched = { readonly names: ReadonlySet<string> | undefined; readonly watch: Watch };

/**
 * What a path is as of a look: missing (or neither a regular file nor a folder: a pipe, a device), a regular file (its
 * size, time and content hash), or a folder (its entries' names, in order).
 */
export type Stamp =
	| { readonly kind: "none" }
	| { readonly kind: "file"; readonly size: number; readonly mtimeMs: number; readonly hash: string }
	| { readonly kind: "folder"; readonly entries: readonly string[] };

/** Nothing there, or nothing a stamp reads. */
export const NO_STAMP: Stamp = { kind: "none" };

/** Whether stamps `a` and `b` (either absent) say the same, field by field. */
export function sameStamp(a: Stamp | undefined, b: Stamp | undefined): boolean {
	if (a === undefined || b === undefined) return a === b;
	switch (a.kind) {
		case "none":
			return b.kind === "none";
		case "file":
			return b.kind === "file" && a.size === b.size && a.mtimeMs === b.mtimeMs && a.hash === b.hash;
		case "folder":
			return (
				b.kind === "folder" &&
				a.entries.length === b.entries.length &&
				a.entries.every((entry, at) => b.entries[at] === entry)
			);
	}
}

/** What watching a read's files came to: their stamps, or the folder whose watch failed and why. */
type WatchResult =
	| { readonly kind: "watching"; readonly stamps: Map<string, Stamp> }
	| { readonly kind: "failed"; readonly reason: StopReason };

/**
 * Follows some variables: `follow` sets which (each new one read at once), `close` ends it. After each read it tells
 * every followed variable whose value differs from the last read's, every one at the first read.
 */
export class EnvWatch {
	readonly #deps: WatchDeps;
	readonly #handlers: WatchHandlers;
	#names: ReadonlySet<string> = new Set();
	readonly #last = new Map<string, string | undefined>();
	/** The startup files and folders the last read named, watched since. */
	#traced: { readonly files: readonly string[]; readonly folders: readonly string[] } | undefined;
	/** The stamps of the paths watched, as of the last read. */
	#stamps = new Map<string, Stamp>();
	#folders = new Map<string, Watched>();
	/** The files watched themselves (`watchFile`), by path: a change of one drops its watch, started again at once. */
	#files = new Map<string, Watch>();
	#registry: RegistryWatch | undefined;
	/** Work asked for and not done yet: a read (which watches again too), or a comparison. */
	#wantRead = false;
	#wantCompare = false;
	/** A watched folder went: the next comparison reads again whatever the stamps say. */
	#retrace = false;
	/**
	 * The files that changed while the last read's shell ran: one changing again during the next read is the startup's
	 * own write (fish's `set -U`, zsh's `compinit` change theirs at every read) and reads nothing more.
	 */
	#changedLast: ReadonlySet<string> = new Set();
	#busy = false;
	/** Closed by its owner, or stopped by a second failure: nothing runs or is told after. */
	#ended = false;
	/** Whether the one start-over after a failure was used. */
	#retried = false;
	#settle: unknown;
	#failedLogged = false;

	constructor(deps: WatchDeps, handlers: WatchHandlers) {
		this.#deps = deps;
		this.#handlers = handlers;
	}

	/** Follows `names` (and no other): a name not followed before is read at once. */
	follow(names: ReadonlySet<string>): void {
		const added = [...names].some((name) => !this.#names.has(name));
		this.#names = names;
		for (const name of [...this.#last.keys()]) if (!names.has(name)) this.#last.delete(name);
		if (added) this.#schedule("read");
	}

	/** Ends the watch: its folders, its helper, its timer; a read under way tells nothing after it. */
	close(): void {
		this.#ended = true;
		this.#deps.timers.clearTimeout(this.#settle);
		this.#unwatch();
	}

	/** Asks for a read or a comparison; one runs at a time, a read doing a comparison's work too. */
	#schedule(work: "read" | "compare"): void {
		if (work === "read") this.#wantRead = true;
		else this.#wantCompare = true;
		void this.#run();
	}

	/** Runs the work asked for, in turn, until none is left. */
	async #run(): Promise<void> {
		if (this.#busy) return;
		this.#busy = true;
		try {
			while (!this.#ended && (this.#wantRead || this.#wantCompare)) {
				if (this.#wantRead) {
					this.#wantRead = false;
					this.#wantCompare = false;
					await this.#readOnce();
				} else {
					this.#wantCompare = false;
					await this.#compareOnce();
				}
			}
		} finally {
			this.#busy = false;
		}
	}

	/**
	 * One read: watches what it named, then tells what changed. A file of the last read that changed while the shell
	 * ran (its stamp before the read differs from the one after) reads again: the shell may have read it before the
	 * change; so does a file watched for the first time (the first read's every file), whose stamp came after the shell
	 * read it. A file that changed during the last read too is not read again for: a startup that writes a watched file
	 * itself would read for good; the stamps after the read hold its write, so a change after it still reads again
	 * through its event, and any other file's change during a read still reads again.
	 */
	async #readOnce(): Promise<void> {
		const names = this.#names;
		if (names.size === 0) return;
		const before = await this.#stampAll(new Set(this.#stamps.keys()));
		let read: ShellRead;
		try {
			read = await this.#deps.read(names);
		} catch {
			if (this.#ended) return;
			// With watches in place a later change reads again; with none, nothing would.
			if (this.#folders.size === 0 && this.#registry === undefined) this.#fail({ kind: "unread" });
			else if (!this.#failedLogged) this.#deps.log("shell-env: the login shell could not be read");
			this.#failedLogged = true;
			return;
		}
		if (this.#ended) return;
		this.#failedLogged = false;
		switch (read.kind) {
			case "skipped":
				this.#stop({ kind: "skipped", shell: read.shell });
				return;
			case "registry":
				this.#registry ??= this.#watchRegistry();
				break;
			case "shell": {
				this.#traced = { files: read.files, folders: read.folders };
				const watched = await this.#watch(read.files, read.folders);
				if (this.#ended) return;
				if (watched.kind === "failed") {
					this.#fail(watched.reason);
					return;
				}
				this.#stamps = watched.stamps;
				const changed = new Set(
					[...before]
						.filter(([path, stamp]) => this.#stamps.has(path) && !sameStamp(this.#stamps.get(path), stamp))
						.map(([path]) => path),
				);
				// A path first watched now was read by the shell before its stamp: changed in between, the stamp holds
				// the new content and the read the old value, so one read against these stamps verifies it.
				const discovered = [...this.#stamps.keys()].some((path) => !before.has(path));
				// A file that changed during this read and not during the last is newly dirty: read again. One that
				// changed during both is the startup writing it.
				const dirty = [...changed].some((path) => !this.#changedLast.has(path));
				this.#changedLast = changed;
				if (discovered || dirty) this.#wantRead = true;
				break;
			}
		}
		for (const name of names) {
			const value = read.values.get(name);
			if (this.#last.has(name) && this.#last.get(name) === value) continue;
			this.#last.set(name, value);
			this.#handlers.changed(name, value);
		}
	}

	/**
	 * After an event: watches the last read's files again (a link's new target, a folder made or gone), then reads
	 * again when a path's stamp differs from the last read's, or a watched folder went.
	 */
	async #compareOnce(): Promise<void> {
		if (this.#traced === undefined) return;
		const watched = await this.#watch(this.#traced.files, this.#traced.folders);
		if (this.#ended) return;
		if (watched.kind === "failed") {
			this.#fail(watched.reason);
			return;
		}
		const retrace = this.#retrace;
		this.#retrace = false;
		const paths = new Set([...watched.stamps.keys(), ...this.#stamps.keys()]);
		if (retrace || [...paths].some((path) => !sameStamp(watched.stamps.get(path), this.#stamps.get(path)))) {
			this.#wantRead = true;
		}
	}

	/**
	 * Watches `files` (through their folders, each link's target's too) and `folders` (every entry, and their parent
	 * for the folder itself), a missing folder through its nearest existing parent; keeps the watches it has, closes
	 * those no longer wanted, and stamps every path.
	 */
	async #watch(files: readonly string[], folders: readonly string[]): Promise<WatchResult> {
		const wanted = new Map<string, Set<string> | undefined>();
		const add = (folder: string, name: string | undefined) => {
			if (wanted.has(folder) && wanted.get(folder) === undefined) return;
			if (name === undefined) {
				wanted.set(folder, undefined);
				return;
			}
			const names = wanted.get(folder) ?? new Set<string>();
			names.add(name);
			wanted.set(folder, names);
		};
		const paths = new Set<string>();
		const filePaths = new Set<string>();
		for (const file of files) {
			const target = await this.#deps.target(file);
			for (const path of new Set([file, target])) {
				paths.add(path);
				filePaths.add(path);
				add(dirname(path), basename(path));
			}
		}
		for (const folder of folders) {
			paths.add(folder);
			add(folder, undefined);
			add(dirname(folder), basename(folder));
		}
		if (this.#ended) return { kind: "watching", stamps: new Map() };
		const watching = new Map<string, Watched>();
		let failed: StopReason | undefined;
		// A folder found missing adds its parent, which is then started too (each folder once).
		const queue = [...wanted.keys()];
		for (let at = 0; at < queue.length && failed === undefined; at++) {
			const folder = queue[at]!;
			const kept = this.#folders.get(folder)?.watch;
			if (kept !== undefined) {
				watching.set(folder, { names: wanted.get(folder), watch: kept });
				continue;
			}
			const started = this.#deps.watchFolder(folder, (event) => this.#onEvent(folder, event));
			if (started.kind === "watching") watching.set(folder, { names: wanted.get(folder), watch: started.watch });
			else if (started.kind === "failed") failed = { kind: "folder", folder, code: started.code };
			else if (dirname(folder) !== folder) {
				if (!wanted.has(dirname(folder))) queue.push(dirname(folder));
				add(dirname(folder), basename(folder));
			}
		}
		// The names of a folder already in `watching` grow in place: `add` changes the set it holds.
		for (const [folder, watched] of this.#folders) {
			if (watching.get(folder)?.watch !== watched.watch) watched.watch.close();
		}
		this.#folders = watching;
		if (failed !== undefined) return { kind: "failed", reason: failed };
		this.#watchFiles(filePaths);
		return { kind: "watching", stamps: await this.#stampAll(paths) };
	}

	/**
	 * Watches each of `files` itself where the platform asks (`watchFile`), keeping those it has and closing the rest.
	 * A change of one closes its watch (an editor's save by rename leaves it on the old file) and settles into a
	 * comparison, whose watch starts it again.
	 */
	#watchFiles(files: ReadonlySet<string>): void {
		for (const [file, watch] of this.#files) {
			if (files.has(file)) continue;
			watch.close();
			this.#files.delete(file);
		}
		for (const file of files) {
			if (this.#files.has(file)) continue;
			const watch = this.#deps.watchFile(file, () => {
				if (this.#ended || this.#files.get(file) !== watch) return;
				watch?.close();
				this.#files.delete(file);
				this.#settleThenCompare();
			});
			if (watch !== undefined) this.#files.set(file, watch);
		}
	}

	/** Waits the settle time from the last event, then compares. */
	#settleThenCompare(): void {
		this.#deps.timers.clearTimeout(this.#settle);
		this.#settle = this.#deps.timers.setTimeout(() => this.#schedule("compare"), SETTLE_MS);
	}

	/**
	 * A folder's event: a change of a watched entry settles into a comparison; a folder gone too, tracing again; a
	 * failure starts over.
	 */
	#onEvent(folder: string, event: FolderEvent): void {
		if (this.#ended) return;
		if (event.kind === "failed") {
			this.#fail({ kind: "folder", folder, code: event.code });
			return;
		}
		if (event.kind === "gone") {
			this.#folders.get(folder)?.watch.close();
			this.#folders.delete(folder);
			this.#retrace = true;
		} else {
			const names = this.#folders.get(folder)?.names;
			if (names !== undefined && event.name !== null && !names.has(event.name)) return;
		}
		this.#settleThenCompare();
	}

	/** Starts the registry's helper: each line reads again; its end is a failure. */
	#watchRegistry(): RegistryWatch {
		const helper: RegistryWatch = this.#deps.watchRegistry({
			line: () => {
				if (this.#registry === helper) this.#schedule("read");
			},
			end: (code) => {
				if (this.#registry !== helper) return;
				this.#registry = undefined;
				this.#fail({ kind: "registry", code });
			},
		});
		return helper;
	}

	/** A failure: the first starts over (every watch closed, a read that traces and watches anew), the second stops. */
	#fail(reason: StopReason): void {
		if (this.#ended) return;
		this.#unwatch();
		if (this.#retried) {
			this.#stop(reason);
			return;
		}
		this.#retried = true;
		this.#traced = undefined;
		this.#stamps = new Map();
		this.#changedLast = new Set();
		this.#schedule("read");
	}

	/** Stops following for good: one log line with why (a folder, a code; never a value), then `stopped`. */
	#stop(reason: StopReason): void {
		this.close();
		this.#deps.log(
			`shell-env: ${why(reason)}; changes of the followed variables are not picked up until the shell environment plugin starts again (a reload or the server's start)`,
		);
		this.#handlers.stopped(reason);
	}

	/** Closes every folder's and file's watch and the registry's helper. */
	#unwatch(): void {
		for (const { watch } of this.#folders.values()) watch.close();
		this.#folders = new Map();
		for (const watch of this.#files.values()) watch.close();
		this.#files = new Map();
		this.#registry?.stop();
		this.#registry = undefined;
	}

	/** The stamps of `paths`. */
	async #stampAll(paths: ReadonlySet<string>): Promise<Map<string, Stamp>> {
		const stamps = new Map<string, Stamp>();
		for (const path of paths) stamps.set(path, await this.#deps.stamp(path));
		return stamps;
	}
}

/** Why a watch stopped, as its log line says it: fixed texts, a folder and a code. */
function why(reason: StopReason): string {
	switch (reason.kind) {
		case "folder":
			return `the watch of ${reason.folder} failed (${reason.code})`;
		case "registry":
			return `the registry's watch failed (${reason.code})`;
		case "unread":
			return "the login shell could not be read";
		case "skipped":
			return `the login shell ${reason.shell} is not read`;
	}
}

/**
 * What a watch on the server's machine uses: its login shell, its file system, its registry's helper (Windows), Node's
 * timers and the server's log.
 */
export function systemWatchDeps(setup: ShellSetup = systemShellSetup()): WatchDeps {
	const timers: WatchTimers = {
		setTimeout: (fn, ms) => setTimeout(fn, ms).unref(),
		clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
	};
	return {
		read: (names) => readLoginShell(names, setup),
		watchFolder,
		watchFile: process.platform === "darwin" ? watchFile : () => undefined,
		watchRegistry: (handlers) => startRegistryWatch(runHelper, process.env, process.pid, handlers, timers),
		stamp: stampOf,
		target: async (path) => {
			try {
				return await realpath(path);
			} catch {
				return path;
			}
		},
		timers,
		log: (line) => console.info(line),
	};
}

/**
 * Watches `folder` with `fs.watch`. An event naming the folder itself (or nothing) checks that it is still there, the
 * same folder (its device and inode as at the start): a removed folder's watch says its own name (macOS) or then ends
 * silently (Linux), and one made again at the path before the check is another folder, the watch still on the old one
 * (Linux misses every edit then), so both are told as gone. On Linux a rename naming the folder itself is its own
 * removal or move (inotify's delete-self, move-self), told as gone without the check: ext4 gives a folder made again at
 * once the old one's inode number, so the check would take it for the same. A rename of an entry named as the folder is
 * told so too, which only traces again. An error is the watch's failure unless the folder went.
 */
function watchFolder(folder: string, onEvent: (event: FolderEvent) => void): WatchStart {
	let ended = false;
	let watcher: FSWatcher;
	let identity: { readonly dev: number; readonly ino: number };
	const end = (event: FolderEvent) => {
		if (ended) return;
		ended = true;
		watcher.close();
		onEvent(event);
	};
	/** Tells `event` while the folder is there, else that it went. */
	const checked = (event: FolderEvent) => {
		void stat(folder).then(
			(facts) => {
				if (facts.dev !== identity.dev || facts.ino !== identity.ino) end({ kind: "gone" });
				else if (event.kind === "failed") end(event);
				else if (!ended) onEvent(event);
			},
			// A check that can't stat it (EACCES) ends the watch: told as its failure, never as a change it can't tell more of.
			(error: unknown) => end(missing(error) ? { kind: "gone" } : { kind: "failed", code: codeOf(error) }),
		);
	};
	try {
		// Before the watch: a folder replaced in between is told as gone at its first event, and traced again.
		identity = statSync(folder);
		watcher = watch(folder, { persistent: false }, (event, name) => {
			if (ended) return;
			const entry = name === null ? null : String(name);
			if (LINUX && event === "rename" && entry === basename(folder)) end({ kind: "gone" });
			else if (entry === null || entry === basename(folder)) checked({ kind: "change", name: entry });
			else onEvent({ kind: "change", name: entry });
		});
	} catch (error) {
		return missing(error) ? { kind: "missing" } : { kind: "failed", code: codeOf(error) };
	}
	watcher.on("error", (error) => checked({ kind: "failed", code: codeOf(error) }));
	return {
		kind: "watching",
		watch: {
			close: () => {
				ended = true;
				watcher.close();
			},
		},
	};
}

/**
 * On macOS, watches file `file` itself, its change told once (its watch is closed and started again by the caller). A
 * folder's `fs.watch` there is an FSEvents stream, which libuv starts on another thread after `fs.watch` returned, and
 * stops and starts again (from "now") whenever any watch of the process starts or closes: a change in that gap is lost,
 * so a startup file edited right after a read went unseen. A file's `fs.watch` is a kqueue watch of its open file, in
 * place before the event loop's next turn and never restarted by another watch. `undefined` for a file missing or no
 * regular file (a folder's watch would be FSEvents again): the folder's watch tells it.
 */
function watchFile(file: string, onChange: () => void): Watch | undefined {
	try {
		if (!statSync(file).isFile()) return undefined;
		let ended = false;
		// Its change, or its error (the file removed), ends it: told either way, so its owner watches it again.
		const end = () => {
			if (ended) return;
			ended = true;
			watcher.close();
			onChange();
		};
		const watcher = watch(file, { persistent: false }, end);
		watcher.on("error", end);
		return {
			close: () => {
				ended = true;
				watcher.close();
			},
		};
	} catch {
		return undefined;
	}
}

/** Whether this is Linux, where a folder's own rename event is its removal or move (`watchFolder`). */
const LINUX = process.platform === "linux";

/** Whether `error` (from the file system) says the path is not there. */
function missing(error: unknown): boolean {
	const code = codeOf(error);
	return code === "ENOENT" || code === "ENOTDIR";
}

/** The code of a file system error (`ENOSPC`), a fixed text; `EUNKNOWN` for one without. */
function codeOf(error: unknown): string {
	// A trust boundary: Node's errors carry their code as a field.
	const code = (error as { code?: unknown } | null)?.code;
	return typeof code === "string" ? code : "EUNKNOWN";
}

/** How much of a file a stamp reads and hashes at a time. */
const STAMP_CHUNK_BYTES = 64 * 1024;

/**
 * A path's stamp (`Stamp`). Only a regular file is read, through the one handle its kind was checked on: opened
 * without blocking (`O_NONBLOCK`: a pipe's open waits for a writer otherwise), its kind read from the open file
 * (`fstat`), so a path replaced by a pipe, a socket or a device after any check is never read (a read of one may never
 * end, holding a thread of libuv's pool for good: with all four held no file or crypto work of the server runs).
 */
async function stampOf(path: string): Promise<Stamp> {
	try {
		// A folder's entries come and go; what they hold the read's files cover (each snippet is one): nothing below it
		// is read, so a tree the shell never loads costs nothing.
		if ((await stat(path)).isDirectory()) return { kind: "folder", entries: (await readdir(path)).toSorted() };
		// Windows has no O_NONBLOCK (undefined there) and no pipes at a path.
		const file = await open(path, constants.O_RDONLY | (constants.O_NONBLOCK ?? 0));
		try {
			const facts = await file.stat();
			if (!facts.isFile()) return NO_STAMP;
			// In chunks, each awaited: a large file at a watched path never holds the event loop for its whole hash.
			const hash = createHash("sha256");
			const chunk = Buffer.alloc(STAMP_CHUNK_BYTES);
			for (;;) {
				const { bytesRead } = await file.read(chunk, 0, STAMP_CHUNK_BYTES, null);
				if (bytesRead === 0) break;
				hash.update(chunk.subarray(0, bytesRead));
			}
			return { kind: "file", size: facts.size, mtimeMs: facts.mtimeMs, hash: hash.digest("hex") };
		} finally {
			await file.close();
		}
	} catch {
		return NO_STAMP;
	}
}
