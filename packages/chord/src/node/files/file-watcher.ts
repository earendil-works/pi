// A file watcher (decision "One file watcher: changed is what differs from what runs"; design §21): trees (a directory
// and everything under it but `node_modules` and `.git`) and directories alone, a snapshot of what is in them
// (`file-snapshot.ts`), and the paths whose contents someone compares (wanted). An `fs.watch` event, of any kind and any
// name (or none: an overflow), only asks for a rescan of the targets it concerns, debounced; a sweep is the same rescan
// of every target, awaited, and a verify reads every wanted path whatever its stamp. Scans run one at a time; what one
// finds is reported once committed. A caller that stops waiting for a scan does not stop the scan: other callers and
// events share it. How it watches: Windows and macOS, one recursive watch per tree (Windows refuses to rename a
// directory while one beneath it is open, so per-directory watches would keep plugin folders from being renamed);
// elsewhere (Linux, Android) one watch per directory of a tree, made and closed as scans find directories (Node's
// recursive watch there walks `node_modules` too, and adds its watches asynchronously); a directory alone, one watch;
// and every existing ancestor of a target alone, so a target removed, moved or made again is seen and its watches
// renewed. A directory is watched before a scan lists it, a target's ancestors (and a recursive tree) before its first
// scan: a change before the watch is in the listing, one after it is an event, so a watch made by a scan asks for no
// rescan. A watch that cannot be made for want of resources (the system's limit) is reported once, every watch stops,
// and sweeps still see everything. A rescan of some paths scans those paths (a subtree, a directory's entries, a
// file), not the trees covering them; what lies beneath a directory the owner skips (`skip`) is no part of a tree.

import { type FSWatcher, lstatSync, watch } from "node:fs";
import { dirname, join, sep } from "node:path";
import { awaitWithContext, BACKGROUND_CONTEXT, type Context, withAbortSignal } from "../../context/index.ts";
import { ContentReads, codeOf } from "./content-reads.ts";
import { type FileState, identityOf, NO_PATHS, type Scan, type ScanMode } from "./file-scan.ts";
import { type FileChanges, FileSnapshot, type Layout } from "./file-snapshot.ts";
import { covers, IGNORED, type ScanTarget, targetKey, under } from "./file-targets.ts";

/** What a file watcher reports. */
export type FileWatcherOptions = {
	/** A committed scan changed something: the wanted paths whose state changed, the entries that appeared or went. */
	readonly changed: (changes: FileChanges) => void;
	/** Watching failed (once): every watch stopped, sweeps still scan. */
	readonly failed: (error: unknown) => void;
	/** Paths a scan could not see for want of descriptors (once per scan): what was seen there stays. */
	readonly unread: (paths: readonly string[], error: unknown) => void;
};

/** How long an event waits before its rescan: a burst (Windows gives two events per write) is one rescan. */
const DEBOUNCE_MS = 50;

/** How long after `fs.watch` returns macOS's FSEvents stream is surely live: a watch made is rescanned then. */
const FSEVENTS_SETTLE_MS = 500;

/** Whether one recursive watch covers a tree (Windows' and macOS's native recursive watches). */
const RECURSIVE = process.platform === "win32" || process.platform === "darwin";

/** Errors that say the system has no more watches or descriptors to give: watching stops, reported once. */
const EXHAUSTED = new Set(["EMFILE", "ENFILE", "ENOSPC"]);

/** A watch of one directory: alone or recursive, on the directory with `identity` (another one there needs a new one). */
type Watch = { readonly watcher: FSWatcher; readonly recursive: boolean; readonly identity: string };

/** What an attempt to watch a directory did: made a watch, skipped one that cannot be (gone, no access), or failed. */
type Watching = "made" | "skipped" | "failed";

/** A file watcher over trees and directories, with a snapshot of what is there and the wanted paths' contents. */
export class FileWatcher {
	readonly #options: FileWatcherOptions;
	readonly #reads = new ContentReads();
	readonly #snapshot = new FileSnapshot(this.#reads);
	/**
	 * The targets the next scan covers, by key: held ones, and parts of what the held ones cover (a subtree, a
	 * directory's entries, an entry) a rescan asked for.
	 */
	readonly #pending = new Map<string, ScanTarget>();
	/** The next scan verifies. */
	#verifying = false;
	/** The wanted paths the next scan reads whatever their stamps. */
	#rereads = new Set<string>();
	/**
	 * Settled when the next scan to start has committed, with the paths of `#rereads` it read (rejected at the close).
	 */
	#next = settlement();
	#running = false;
	#timer: ReturnType<typeof setTimeout> | undefined;
	/** The rescans once macOS's new watches are live (`FSEVENTS_SETTLE_MS`), one per batch of watches made. */
	readonly #settling = new Set<ReturnType<typeof setTimeout>>();
	/** The watches, by directory. */
	readonly #watches = new Map<string, Watch>();
	/** The watched directories and their ancestors: an event naming one may mean a watch to make anew. */
	#watchedWays = new Set<string>();
	/** The directories of wanted files not read yet: the targets covering them scan next. */
	readonly #toRead = new Set<string>();
	/** The watched directories (or their ancestors) events named since the last reconciliation: made anew. */
	readonly #suspects = new Set<string>();
	/** Watching failed: no watch is made again. */
	#watchFailed = false;
	readonly #closing = new AbortController();
	readonly #context = withAbortSignal(this.#closing.signal, BACKGROUND_CONTEXT);

	constructor(options: FileWatcherOptions) {
		this.#options = options;
	}

	/**
	 * Its read limiter: the plugins component's discovery calls take their descriptors from it too, and an app's own
	 * reads beside a watcher it made share its budget the same way.
	 */
	get reads(): ContentReads {
		return this.#reads;
	}

	/** Watches the tree at `path` (once more if watched); its first scan comes soon. */
	watchTree(path: string): void {
		this.#hold({ kind: "tree", path });
	}

	/** Lets go of one watch of the tree at `path`. */
	unwatchTree(path: string): void {
		this.#unhold({ kind: "tree", path });
	}

	/** Watches the directory at `path` alone: its own entries (once more if watched). */
	watchDirectory(path: string): void {
		this.#hold({ kind: "directory", path });
	}

	/** Lets go of one watch of the directory at `path`. */
	unwatchDirectory(path: string): void {
		this.#unhold({ kind: "directory", path });
	}

	/** Wants the contents of `path` (once more if wanted): a scan reads it when it was not read yet. */
	want(path: string): void {
		if (!this.#snapshot.want(path)) return;
		// The targets covering its directory scan it: found once per directory when the scan comes (a record wants many
		// files of few directories).
		this.#toRead.add(dirname(path));
		this.#schedule();
	}

	/** Lets go of one want of `path`. */
	release(path: string): void {
		this.#snapshot.release(path);
	}

	/** What wanted `path` holds as last seen; `undefined` while nothing says. */
	state(path: string): FileState | undefined {
		return this.#snapshot.state(path);
	}

	/** How many paths it holds: the targets and the wanted paths. */
	get tracked(): number {
		return this.#snapshot.tracked;
	}

	/** The layout as last seen (`Layout`: never changed once handed out). */
	layout(): Layout {
		return this.#snapshot.layout();
	}

	/**
	 * Waits until a target covering `path` had its first scan (asking for one when none did; at once when none covers
	 * it, also once closed); rejects once `context` ended, or at the close while it waits.
	 */
	async scannedOver(path: string, context: Context): Promise<void> {
		for (;;) {
			const covering = this.#snapshot.covering(path);
			const unscanned = covering.filter((target) => !this.#snapshot.scanned(target));
			if (covering.length === 0 || unscanned.length < covering.length) return;
			await this.#scan(unscanned, "sweep", context);
		}
	}

	/**
	 * Waits until directory `path` is listed in the layout: after the first scan of a target covering it, and, when that
	 * scan did not list it (made after it), after one more scan of those targets. Rejects as `scannedOver` does.
	 */
	async listed(path: string, context: Context): Promise<void> {
		await this.scannedOver(path, context);
		if (this.#snapshot.layout().names.get(path) !== undefined) return;
		const covering = this.#snapshot.covering(path);
		if (covering.length > 0) await this.#scan(covering, "sweep", context);
	}

	/**
	 * A scan of `parts` (each a subtree or a directory's entries, as a tree or a directory names it; an entry alone as a
	 * directory names a file) that starts after the call, reading what the stamps ask for, committed: only what a held
	 * target covers there (at once when none covers them). Rejects as `scannedOver` does.
	 */
	async rescan(parts: Iterable<ScanTarget>, context: Context): Promise<void> {
		await this.#scan(this.#covered([...parts]), "sweep", context);
	}

	/**
	 * A scan of the wanted `paths` (each its own entry) that starts after the call and reads them whatever their stamps
	 * (only them: other wanted files as their stamps ask), committed: the paths that scan was asked to read again (by
	 * this call and others sharing it) that it read or found gone (one it could not reach, or read for want of
	 * descriptors, is not among them). Rejects as `scannedOver` does, asking for nothing.
	 */
	reread(paths: Iterable<string>, context: Context): Promise<ReadonlySet<string>> {
		const asked = [...paths];
		const parts = this.#covered(asked.map((path): ScanTarget => ({ kind: "directory", path })));
		return this.#scan(parts, "sweep", context, asked);
	}

	/**
	 * Skips the contents of `dirs` from now on (`FileSnapshot.skip`): each stays its parent's entry, but no tree lists or
	 * watches it, and an event beneath it concerns only a directory target there. A directory skipped before and not now
	 * is found by a rescan of the trees.
	 */
	skip(dirs: ReadonlySet<string>): void {
		if (this.#closing.signal.aborted) return;
		const returned = this.#snapshot.skip(dirs);
		if (returned) for (const target of this.#snapshot.targets()) if (target.kind === "tree") this.#request(target);
		this.#reconcile();
	}

	/** A scan of every target that starts after the call, reading what the stamps ask for, committed. */
	async sweep(context: Context): Promise<void> {
		await this.#scanAll("sweep", context);
	}

	/** A scan of every target that starts after the call, reading every wanted path, committed. */
	async verify(context: Context): Promise<void> {
		await this.#scanAll("verify", context);
	}

	/** Stops watching and scanning; a wait for a scan rejects; everything seen is forgotten. */
	close(): void {
		const reason = new Error("files: the watcher closed");
		this.#closing.abort(reason);
		clearTimeout(this.#timer);
		this.#timer = undefined;
		for (const timer of this.#settling) clearTimeout(timer);
		this.#settling.clear();
		this.#closeWatches();
		this.#pending.clear();
		this.#rereads.clear();
		this.#toRead.clear();
		this.#snapshot.clear();
		this.#next.reject(reason);
	}

	/** Holds `target`: a new one is scanned soon and watched. */
	#hold(target: ScanTarget): void {
		if (this.#closing.signal.aborted) return;
		if (this.#snapshot.hold(target)) this.#request(target);
	}

	/** Lets go of `target`: gone with its last hold, its watches with it. */
	#unhold(target: ScanTarget): void {
		if (this.#snapshot.unhold(target)) this.#reconcile();
	}

	/** A scan of every target held, as `mode` asks. */
	#scanAll(mode: ScanMode, context: Context): Promise<ReadonlySet<string>> {
		return this.#scan(this.#snapshot.targets(), mode, context);
	}

	/** The parts among `parts` a held target covers. */
	#covered(parts: readonly ScanTarget[]): ScanTarget[] {
		return parts.filter(({ path }) => this.#snapshot.covering(path).length > 0);
	}

	/**
	 * Asks for a scan of `targets` as `mode` asks, reading `rereads` whatever their stamps, now, and waits until one that
	 * started after the call committed: the paths asked to be read again it read. A caller whose context ended already
	 * asks for nothing.
	 */
	#scan(
		targets: readonly ScanTarget[],
		mode: ScanMode,
		context: Context,
		rereads: readonly string[] = [],
	): Promise<ReadonlySet<string>> {
		const closed = this.#closing.signal;
		if (closed.aborted) return Promise.reject(closed.reason);
		const signal = context.abortSignal;
		if (signal?.aborted) return Promise.reject(signal.reason);
		// Nothing to scan: no scan would start.
		if (targets.length === 0) return Promise.resolve(NO_PATHS);
		for (const target of targets) this.#pending.set(targetKey(target), target);
		for (const path of rereads) this.#rereads.add(path);
		if (mode === "verify") this.#verifying = true;
		const next = this.#next.promise;
		clearTimeout(this.#timer);
		this.#timer = undefined;
		void this.#run();
		return awaitWithContext(next, withAbortSignal(closed, context));
	}

	/** Asks for a rescan of `target` after the debounce. */
	#request(target: ScanTarget): void {
		this.#pending.set(targetKey(target), target);
		this.#schedule();
	}

	/** Runs the scans asked for after the debounce (or after the scan under way). */
	#schedule(): void {
		if (this.#timer !== undefined || this.#running) return;
		this.#timer = setTimeout(() => {
			this.#timer = undefined;
			void this.#run();
		}, DEBOUNCE_MS);
	}

	/** Scans what is pending, one scan at a time, until nothing is. */
	async #run(): Promise<void> {
		if (this.#running) return;
		this.#running = true;
		try {
			while (await this.#round()) {}
		} finally {
			this.#running = false;
		}
		// Asked for between the last round's end and here: no run would start it.
		if ((this.#pending.size > 0 || this.#toRead.size > 0) && !this.#closing.signal.aborted) void this.#run();
	}

	/**
	 * One scan of what is pending (the targets asked for and still held, and those covering wanted files not read yet),
	 * committed, its changes reported, the watches made to fit what it saw (a watch made asks for another scan of what it
	 * serves: what was written there before it counts); whether another may follow. Its waiters are settled also when
	 * nothing is left to scan (every target let go of); a scan the close ended rejects them.
	 */
	async #round(): Promise<boolean> {
		// A wanted file not read yet: its directory's entries.
		for (const dir of this.#toRead)
			this.#pending.set(targetKey({ kind: "directory", path: dir }), { kind: "directory", path: dir });
		this.#toRead.clear();
		const closed = this.#closing.signal;
		if (this.#pending.size === 0 || closed.aborted) return false;
		// Those still held, and the parts a held target still covers.
		const targets = [...this.#pending.values()].filter(
			(target) => this.#snapshot.holds(target) || this.#snapshot.covering(target.path).length > 0,
		);
		this.#pending.clear();
		const mode: ScanMode = this.#verifying ? "verify" : "sweep";
		this.#verifying = false;
		const rereads = this.#rereads;
		this.#rereads = new Set();
		const done = this.#next;
		this.#next = settlement();
		if (targets.length === 0) {
			done.resolve(NO_PATHS);
			return true;
		}
		this.#watchAhead(targets);
		let scan: Scan;
		try {
			const listing = (dir: string, identity: string) => this.#watchListed(dir, identity);
			scan = await this.#snapshot.scan(targets, mode, listing, this.#context, rereads);
		} catch (error) {
			// Only the close ends a scan.
			done.reject(error);
			return false;
		}
		if (closed.aborted) {
			done.reject(closed.reason);
			return false;
		}
		const { changes, due } = this.#snapshot.commit(scan);
		if (scan.unread.length > 0) this.#options.unread(scan.unread, scan.error);
		// A file wanted while the scan saw it unwanted: read by the next one.
		for (const path of due) this.#toRead.add(dirname(path));
		this.#reconcile();
		// Reported before its waiters go on: what they read next knows it.
		if (changes.content.length > 0 || changes.entries.length > 0) this.#options.changed(changes);
		done.resolve(scan.read);
		return true;
	}

	/**
	 * Makes the watches fit the targets and what the last scan saw: each target's existing ancestors alone, a tree
	 * recursively or each of its directories, a directory alone; a watch on a directory gone or replaced, or one an
	 * event named, is made anew. What a watch made serves is scanned again.
	 */
	#reconcile(): void {
		if (this.#watchFailed || this.#closing.signal.aborted) return;
		const wanted = this.#wantedWatches();
		const suspects = new Set(this.#suspects);
		this.#suspects.clear();
		for (const [dir, watched] of this.#watches) {
			const want = wanted.get(dir);
			const fits = want !== undefined && want.recursive === watched.recursive && want.identity === watched.identity;
			if (fits && !suspected(dir, suspects)) continue;
			watched.watcher.close();
			this.#watches.delete(dir);
		}
		const made: string[] = [];
		for (const [dir, want] of wanted) {
			if (this.#watches.has(dir)) continue;
			const watching = this.#watch(dir, want.recursive, want.identity);
			if (watching === "failed") return;
			if (watching === "made") made.push(dir);
		}
		this.#watchedWays = waysOf(this.#watches.keys());
		// A watch made (new, or anew) after what it serves was scanned: what was written there before it is found by
		// another scan of what it serves.
		this.#rescanServed(made);
		this.#settleLater(made);
	}

	/**
	 * Watches what the first scan of each of `targets` (held, not scanned yet) needs before it lists anything: its
	 * existing ancestors alone, and on Windows and macOS a tree recursively and a directory alone (elsewhere a scan
	 * watches each directory before it lists it: `#watchListed`).
	 */
	#watchAhead(targets: readonly ScanTarget[]): void {
		if (this.#watchFailed || this.#closing.signal.aborted) return;
		const made: string[] = [];
		const trees = this.#snapshot.targets().filter(({ kind }) => kind === "tree");
		const watch = (dir: string, recursive: boolean): boolean => {
			if (this.#watches.has(dir) || (!recursive && byRecursiveTree(trees, dir))) return true;
			const identity = identityNow(dir);
			if (identity === undefined) return true;
			const watching = this.#watch(dir, recursive, identity);
			if (watching === "made") made.push(dir);
			return watching !== "failed";
		};
		for (const target of targets) {
			if (!this.#snapshot.holds(target) || this.#snapshot.scanned(target)) continue;
			for (let at = dirname(target.path); at !== target.path; at = dirname(at)) {
				if (!watch(at, false)) return;
				if (at === dirname(at)) break;
			}
			if (RECURSIVE && !watch(target.path, target.kind === "tree")) return;
		}
		this.#madeEarly(made);
	}

	/**
	 * A scan lists directory `dir` (`identity`) next: on Linux and Android it is watched first, unless a watch of it is
	 * there (a change after the listing is an event; one before it is in the listing). Reconciling keeps the watch while
	 * a target wants it.
	 */
	#watchListed(dir: string, identity: string): void {
		if (RECURSIVE || this.#watchFailed || this.#closing.signal.aborted) return;
		const watched = this.#watches.get(dir);
		if (watched !== undefined) {
			if (!watched.recursive && watched.identity === identity) return;
			watched.watcher.close();
			this.#watches.delete(dir);
		}
		if (this.#watch(dir, false, identity) === "made") this.#madeEarly([dir]);
	}

	/** Watches made before what they serve was scanned: their ways are known, and macOS settles them. */
	#madeEarly(made: readonly string[]): void {
		if (made.length === 0) return;
		for (const way of waysOf(made)) this.#watchedWays.add(way);
		this.#settleLater(made);
	}

	/**
	 * macOS's FSEvents stream goes live after `fs.watch` returns, dropping what changes meanwhile (measured: about 2% of
	 * changes made at once, none after 100 ms): one more scan of what each batch of watches `made` serves once it is live.
	 */
	#settleLater(made: readonly string[]): void {
		if (made.length === 0 || process.platform !== "darwin") return;
		const timer = setTimeout(() => {
			this.#settling.delete(timer);
			this.#rescanServed(made);
		}, FSEVENTS_SETTLE_MS);
		// Nothing to keep the process for.
		timer.unref();
		this.#settling.add(timer);
	}

	/** Asks for a rescan of every target a watch of one of `dirs` serves. */
	#rescanServed(dirs: readonly string[]): void {
		if (dirs.length === 0 || this.#closing.signal.aborted) return;
		for (const target of this.#snapshot.targets()) if (dirs.some((dir) => serves(target, dir))) this.#request(target);
	}

	/**
	 * The watches the targets need now, each with its directory's identity: a target's and its tree's directories by
	 * the snapshot, the ancestors by a stat (they are no entries of it).
	 */
	#wantedWatches(): Map<string, { readonly recursive: boolean; readonly identity: string }> {
		const wanted = new Map<string, { readonly recursive: boolean; readonly identity: string }>();
		const targets = this.#snapshot.targets();
		const trees = targets.filter(({ kind }) => kind === "tree");
		const coveredByTree = (dir: string) => byRecursiveTree(trees, dir);
		const alone = (dir: string, identity: string | undefined) => {
			if (identity !== undefined) wanted.set(dir, { recursive: false, identity });
		};
		for (const target of targets) {
			for (let at = dirname(target.path); ; at = dirname(at)) {
				if (!wanted.has(at) && !coveredByTree(at)) alone(at, this.#snapshot.identity(at) ?? identityNow(at));
				if (at === dirname(at)) break;
			}
			if (target.kind === "directory") {
				if (!coveredByTree(target.path)) alone(target.path, this.#snapshot.identity(target.path));
			} else if (RECURSIVE) {
				const identity = this.#snapshot.identity(target.path);
				if (identity !== undefined) wanted.set(target.path, { recursive: true, identity });
			} else
				for (const [dir, identity] of this.#snapshot.directories(target.path))
					wanted.set(dir, { recursive: false, identity });
		}
		return wanted;
	}

	/**
	 * Watches directory `dir` (`recursive` or alone). One gone meanwhile or without access is skipped (its parent's watch
	 * or the next scan sees it); the system out of watches or descriptors stops watching; any other failure skips it.
	 */
	#watch(dir: string, recursive: boolean, identity: string): Watching {
		let watcher: FSWatcher;
		try {
			watcher = watch(dir, { recursive, persistent: false }, (_event, name) =>
				this.#event(dir, name === null ? undefined : String(name)),
			);
		} catch (error) {
			if (!EXHAUSTED.has(codeOf(error))) return "skipped";
			this.#stopWatching(error);
			return "failed";
		}
		// A watch that errs: out of resources, watching stops; else (its directory removed on Windows) it is closed and
		// what it watched scanned again, which makes it anew when the directory is there.
		watcher.on("error", (error) => {
			if (EXHAUSTED.has(codeOf(error))) return this.#stopWatching(error);
			watcher.close();
			if (this.#watches.get(dir)?.watcher === watcher) this.#watches.delete(dir);
			this.#event(dir, undefined);
		});
		this.#watches.set(dir, { watcher, recursive, identity });
		return "made";
	}

	/**
	 * An event of the watch on `dir` naming `name` (relative to `dir`; `undefined`: no name, an overflow): a rescan of
	 * each target it concerns. One under `node_modules` or `.git` concerns none.
	 */
	#event(dir: string, name: string | undefined): void {
		if (this.#closing.signal.aborted) return;
		const parts = name?.split(/[\\/]/);
		if (parts?.some((part) => IGNORED.has(part))) return;
		// A watched directory (or one on the way to one) an event names may have been removed and made again: one made at
		// once can take the inode and the birth time it had, so its identity cannot tell, and its old watch is dead.
		if (parts !== undefined) {
			const named = join(dir, parts[0]!);
			if (this.#watchedWays.has(named)) this.#suspects.add(named);
		}
		// What lies beneath a skipped directory is no tree's (a directory target there still is); the directory itself is.
		const skipped = parts !== undefined && this.#snapshot.skips(join(dir, ...parts));
		for (const target of this.#snapshot.targets())
			if (concerns(target, dir, parts) && !(skipped && target.kind === "tree")) this.#request(target);
	}

	/** Watching failed: reported once, every watch stops. */
	#stopWatching(error: unknown): void {
		if (this.#watchFailed) return;
		this.#watchFailed = true;
		this.#closeWatches();
		this.#options.failed(error);
	}

	/** Closes every watch; what was kept for renewing them goes. */
	#closeWatches(): void {
		for (const { watcher } of this.#watches.values()) watcher.close();
		this.#watches.clear();
		this.#watchedWays = new Set();
		this.#suspects.clear();
	}
}

/**
 * Whether an event of the watch on `dir` naming `parts` (`undefined`: no name) concerns `target`: one in the tree or in
 * the directory watched, or one in an ancestor naming the next part of the way to the target (or no name).
 */
function concerns(target: ScanTarget, dir: string, parts: readonly string[] | undefined): boolean {
	if (dir === target.path || (target.kind === "tree" && under(target.path, dir))) return true;
	if (!under(dir, target.path)) return false;
	if (parts === undefined) return true;
	const next = target.path
		.slice(dir.length)
		.split(sep)
		.find((part) => part !== "");
	return parts[0] === next;
}

/**
 * Whether one of `trees`' recursive watches (Windows and macOS) covers directory `dir`: it needs no watch of its own (on
 * Windows it would block renames there).
 */
function byRecursiveTree(trees: readonly ScanTarget[], dir: string): boolean {
	return RECURSIVE && trees.some((tree) => covers(tree, dir));
}

/** Whether a watch of directory `dir` serves `target`: in its tree, its directory, or an ancestor on its way. */
function serves(target: ScanTarget, dir: string): boolean {
	return dir === target.path || under(dir, target.path) || (target.kind === "tree" && under(target.path, dir));
}

/** Whether `dir` or one of its ancestors is among `suspects`. */
function suspected(dir: string, suspects: ReadonlySet<string>): boolean {
	if (suspects.size === 0) return false;
	for (let at = dir; ; at = dirname(at)) {
		if (suspects.has(at)) return true;
		if (at === dirname(at)) return false;
	}
}

/** The directories `dirs` and every ancestor of theirs. */
function waysOf(dirs: Iterable<string>): Set<string> {
	const ways = new Set<string>();
	for (const dir of dirs)
		for (let at = dir; !ways.has(at); at = dirname(at)) {
			ways.add(at);
			if (at === dirname(at)) break;
		}
	return ways;
}

/** The identity of the directory at `path` now, `undefined` when there is none. */
function identityNow(path: string): string | undefined {
	try {
		const stats = lstatSync(path, { bigint: true, throwIfNoEntry: false });
		return stats?.isDirectory() === true ? identityOf(stats) : undefined;
	} catch {
		return undefined;
	}
}

/** A promise with its resolve and reject, its rejection observed (nobody may wait for it). */
function settlement(): PromiseWithResolvers<ReadonlySet<string>> {
	const settled = Promise.withResolvers<ReadonlySet<string>>();
	settled.promise.catch(() => {});
	return settled;
}
