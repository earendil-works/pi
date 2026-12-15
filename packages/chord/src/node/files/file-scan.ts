// One scan of a file watcher's targets (decision "One file watcher: changed is what differs from what runs"): it lists
// and stats what the targets cover, each path once at the deepest listing a target asks for (found by key), and reads a
// wanted file only when its stamp changed, when it has no hash yet, while it is racy (modified within `RACY_NS` of the
// moment its hash was taken: a quick rewrite of the same size can keep the stamp), or always when the scan verifies;
// every link's target is read when its stamp asks. It observes without changing anything: what differs from the
// snapshot is collected as updates, a directory's names finished after its entries were seen (one gone meanwhile is
// left out; one whose stat had no answer stays, so a later listing without it removes it), and a directory gone takes
// with it what the snapshot had beneath it and what this scan saw there. A stat, listing or read that finds no
// descriptor is no answer: what was seen there stays, and a path never seen is recorded as not known yet, never as
// absent. It tells which targets' own entries had an answer. A directory the watcher skips (a plugin's tests) is seen as
// its parent's entry, never listed by a tree; and each directory is announced before it is listed (the watcher watches
// it first: a change after the listing is an event, one before it is in the listing).

import type { BigIntStats } from "node:fs";
import { basename, dirname } from "node:path";
import type { Context } from "../../context/index.ts";
import type { ContentReads } from "./content-reads.ts";
import { IGNORED, joinPath, type ScanTarget, sameSet } from "./file-targets.ts";

/** What a wanted path holds as last seen: a file's bytes' hash, a link's target, nothing, or something else. */
export type FileState =
	| { readonly kind: "file"; readonly hash: string }
	| { readonly kind: "link"; readonly target: string }
	| { readonly kind: "gone" }
	| { readonly kind: "other" };

/** How a scan reads: wanted files whose stamps ask for it (`sweep`), or every wanted file and link (`verify`). */
export type ScanMode = "sweep" | "verify";

/**
 * An entry as last seen: a directory (its identity, and its entries' names once listed), a file, a link, something
 * else, or one a listing named whose stat had no answer yet.
 */
export type Entry =
	| { readonly kind: "directory"; readonly identity: string; readonly names: ReadonlySet<string> | undefined }
	| {
			readonly kind: "file";
			readonly stamp: string;
			/** The state of its bytes when it is wanted and was read (`undefined`: unwanted, or not read yet). */
			readonly content: FileState | undefined;
			/** Its modification time was within `RACY_NS` of its read: the next scan reads it again. */
			readonly racy: boolean;
	  }
	| { readonly kind: "link"; readonly stamp: string; readonly target: string | undefined; readonly racy: boolean }
	| { readonly kind: "other"; readonly stamp: string }
	| { readonly kind: "unknown" };

/**
 * What a scan saw, to commit: the targets it served, the entries that changed (`undefined`: gone), the targets whose
 * own entry had an answer (there or gone), the paths asked to be read again that it read (or found gone), the paths it
 * could not read, and why.
 */
export type Scan = {
	readonly targets: readonly ScanTarget[];
	readonly updates: ReadonlyMap<string, Entry | undefined>;
	readonly answered: ReadonlySet<string>;
	readonly read: ReadonlySet<string>;
	readonly unread: readonly string[];
	readonly error: unknown;
};

/**
 * How a scan treats the watcher's directories: those a tree's listing leaves out, and what is told of each directory
 * before it is listed.
 */
export type ScanAround = {
	/**
	 * Directories seen as their parents' entries but never listed by a tree (a directory target there still lists its
	 * own entries).
	 */
	readonly skipped: ReadonlySet<string>;
	/** Told of each directory, with its identity, right before it is listed. */
	readonly listing: (dir: string, identity: string) => void;
};

/**
 * Scans `targets` (each covered by no tree among them) over `entries`, the snapshot, reading what the stamps of `wanted`
 * paths ask for (`sweep`; `reread` whatever their stamps) or every wanted path (`verify`), for `served`, the targets
 * asked for (some scanned through a tree among `targets`). Rejects once `context` ended.
 */
export async function scanTargets(
	targets: readonly ScanTarget[],
	served: readonly ScanTarget[],
	entries: ReadonlyMap<string, Entry>,
	wanted: ReadonlyMap<string, number>,
	reads: ContentReads,
	mode: ScanMode,
	reread: ReadonlySet<string>,
	around: ScanAround,
	context: Context,
): Promise<Scan> {
	const run = new ScanRun(targets, entries, wanted, reads, mode, reread, around, context);
	await Promise.all(targets.map(({ path }) => run.visit(path, "none")));
	context.abortSignal?.throwIfAborted();
	await run.joinParents(targets);
	run.dropRemoved();
	run.noteAbsences();
	// A target scanned through a tree whose listing on its way had no answer was not seen at all.
	const answered = new Set<string>();
	for (const { path } of served) if ((await run.outcome(path)) !== "unknown") answered.add(path);
	return { targets: served, updates: run.updates, answered, read: run.read, unread: run.unread, error: run.error };
}

/** The identity of a directory from its stats: its inode and birth time (an inode is reused at once; its birth time is new). */
export function identityOf(stats: BigIntStats): string {
	return `${stats.ino}:${stats.birthtimeNs}`;
}

/** Whether two states are the same, field by field. */
export function sameState(a: FileState | undefined, b: FileState | undefined): boolean {
	if (a === undefined || b === undefined) return a === b;
	if (a.kind === "file") return b.kind === "file" && a.hash === b.hash;
	if (a.kind === "link") return b.kind === "link" && a.target === b.target;
	return a.kind === b.kind;
}

/**
 * How long after a file's modification its stamp is not trusted (git's "racily clean" rule, tied to the moment its hash
 * was taken): a rewrite of the same size within the file system's time resolution (2 s on FAT; Windows updates the
 * modification time lazily: measured, 19 of 20 quick same-size rewrites kept the stamp) keeps it, so a file modified
 * within this of its read is read again by every scan until it is older.
 */
const RACY_NS = 5_000_000_000n;

/** How much of a directory a scan lists: everything beneath it, its own entries, or nothing (its entry only). */
type Depth = "tree" | "entries" | "none";

/** What a visit found at its path: there (a name of its directory), gone, or no answer for a path never seen. */
type Outcome = "there" | "gone" | "unknown";

/** What something neither a file nor a link is (a directory, a pipe, a device). */
const OTHER: FileState = { kind: "other" };

/** No paths. */
export const NO_PATHS: ReadonlySet<string> = new Set();

/** One scan's work: what it saw that differs from the snapshot, collected as `updates`. */
class ScanRun {
	readonly updates = new Map<string, Entry | undefined>();
	/** The paths of `#reread` read (or found gone). */
	readonly read = new Set<string>();
	readonly unread: string[] = [];
	error: unknown;
	/** How deep each target's directory is listed: a tree's everything, a directory target's own entries. */
	readonly #depths = new Map<string, Depth>();
	readonly #entries: ReadonlyMap<string, Entry>;
	readonly #wanted: ReadonlyMap<string, number>;
	readonly #reads: ContentReads;
	readonly #mode: ScanMode;
	/** Wanted paths read whatever their stamps. */
	readonly #reread: ReadonlySet<string>;
	readonly #around: ScanAround;
	readonly #context: Context;
	/** The paths found gone: what this scan saw beneath them is dropped again once every visit ended. */
	readonly #removed = new Set<string>();
	/** The names of each directory this scan listed. */
	readonly #listed = new Map<string, ReadonlySet<string>>();
	/** Each path's visit, once per scan whichever way it is reached. */
	readonly #visits = new Map<string, Promise<Outcome>>();

	constructor(
		targets: readonly ScanTarget[],
		entries: ReadonlyMap<string, Entry>,
		wanted: ReadonlyMap<string, number>,
		reads: ContentReads,
		mode: ScanMode,
		reread: ReadonlySet<string>,
		around: ScanAround,
		context: Context,
	) {
		for (const { kind, path } of targets)
			if (kind === "tree" || !this.#depths.has(path)) this.#depths.set(path, kind === "tree" ? "tree" : "entries");
		this.#entries = entries;
		this.#wanted = wanted;
		this.#reads = reads;
		this.#mode = mode;
		this.#reread = reread;
		this.#around = around;
		this.#context = context;
	}

	/**
	 * Sees the entry at `path` (reached with `inherited` from its directory), once per scan: a directory listed as deep
	 * as the targets ask for it.
	 */
	visit(path: string, inherited: Depth): Promise<Outcome> {
		let visit = this.#visits.get(path);
		if (visit === undefined) {
			visit = this.#entry(path, this.#depthOf(path, inherited));
			this.#visits.set(path, visit);
		}
		return visit;
	}

	/** What the visit of `path` found, once it ended; `unknown` when it was not visited. */
	outcome(path: string): Promise<Outcome> {
		return this.#visits.get(path) ?? Promise.resolve("unknown");
	}

	/** How deep the directory at `path` is listed: a tree's everything, a directory target's own entries, else as reached. */
	#depthOf(path: string, inherited: Depth): Depth {
		// A skipped directory is its parent's entry, listed only by a directory target there.
		if (this.#around.skipped.has(path)) return this.#depths.get(path) ?? "none";
		return inherited === "tree" ? "tree" : (this.#depths.get(path) ?? inherited);
	}

	/** Sees the entry at `path`; a directory's entries as `depth` asks. */
	async #entry(path: string, depth: Depth): Promise<Outcome> {
		const before = this.#entries.get(path);
		const stat = await this.#reads.stat(path, this.#context);
		if (stat === undefined) return "unknown";
		if (stat.kind === "unknown") return this.#noAnswer(path, before, stat.error);
		if (stat.kind === "gone") return this.#gone(path);
		const { stats } = stat;
		if (stats.isDirectory()) {
			const identity = identityOf(stats);
			if (depth === "none") {
				// A directory target's entry that is a directory: its own entries are no target's.
				const names = before?.kind === "directory" ? before.names : undefined;
				this.#update(path, before, { kind: "directory", identity, names });
				return "there";
			}
			return this.#directory(path, identity, depth, before);
		}
		if (before?.kind === "directory") this.#goneBeneath(before, path);
		const stamp = `${stats.dev}:${stats.ino}:${stats.size}:${stats.mtimeNs}`;
		if (stats.isSymbolicLink()) return this.#link(path, stamp, stats.mtimeNs, before);
		if (!stats.isFile()) {
			this.#update(path, before, { kind: "other", stamp });
			return "there";
		}
		return this.#file(path, stamp, stats.mtimeNs, before);
	}

	/**
	 * Lists the directory at `path` and sees each of its entries; its names are what is still there after they were
	 * seen (one gone meanwhile is left out; one whose stat had no answer stays: the listing names it, and a later listing
	 * without it removes it).
	 */
	async #directory(path: string, identity: string, depth: Depth, before: Entry | undefined): Promise<Outcome> {
		const previous = before?.kind === "directory" ? before.names : undefined;
		this.#around.listing(path, identity);
		const listing = await this.#reads.list(path, this.#context);
		if (listing === undefined) return "unknown";
		if (listing.kind === "unknown") {
			// What was seen beneath it stays; its names stay as last listed (none if never listed).
			this.#update(path, before, { kind: "directory", identity, names: previous });
			this.#unanswered(path, listing.error);
			return "there";
		}
		if (listing.kind === "gone") return this.#gone(path);
		// Neither `node_modules` nor `.git` is a name of any listing: every target lists a directory alike, whatever the
		// depth it lists it to.
		const listed = listing.names.filter((name) => !IGNORED.has(name));
		const present = new Set(listed);
		this.#listed.set(path, present);
		for (const name of previous ?? []) if (!present.has(name)) this.#gone(joinPath(path, name));
		const below: Depth = depth === "tree" ? "tree" : "none";
		const outcomes = await Promise.all(listed.map((name) => this.visit(joinPath(path, name), below)));
		const names = new Set(listed.filter((_, index) => outcomes[index] !== "gone"));
		const kept = previous !== undefined && sameSet(previous, names) ? previous : names;
		this.#update(path, before, { kind: "directory", identity, names: kept });
		return "there";
	}

	/** Sees the file at `path` (`stamp`, modified at `mtime`): read when wanted and its stamp, racing or the verify ask. */
	async #file(path: string, stamp: string, mtime: bigint, before: Entry | undefined): Promise<Outcome> {
		const old = before?.kind === "file" ? before : undefined;
		if (!this.#wanted.has(path)) {
			if (old?.stamp !== stamp || old.content !== undefined)
				this.#update(path, before, { kind: "file", stamp, content: undefined, racy: false });
			return "there";
		}
		const trusted = this.#mode === "sweep" && !this.#reread.has(path);
		if (trusted && old?.stamp === stamp && old.content !== undefined && !old.racy) return "there";
		const readAt = now();
		const read = await this.#reads.read(path, this.#context);
		if (read === undefined) return "unknown";
		if (read.kind === "unknown") {
			// No answer for its bytes: what was read before stays; a file new to the snapshot is there, not read yet.
			if (old === undefined) this.#update(path, before, { kind: "file", stamp, content: undefined, racy: false });
			this.#unanswered(path, read.error);
			return "there";
		}
		if (read.kind === "gone") return this.#gone(path);
		const content: FileState = read.kind === "bytes" ? { kind: "file", hash: read.hash } : OTHER;
		this.#update(path, before, { kind: "file", stamp, content, racy: mtime > readAt - RACY_NS });
		this.#noteRead(path);
		return "there";
	}

	/**
	 * Sees the link at `path` (`stamp`, made at `mtime`): its target read (every link's: builds resolve through them)
	 * when its stamp, racing (a link made again at once can take the inode and the stamp of the one it replaced) or the
	 * verify of a wanted one ask.
	 */
	async #link(path: string, stamp: string, mtime: bigint, before: Entry | undefined): Promise<Outcome> {
		const old = before?.kind === "link" ? before : undefined;
		const trusted = (this.#mode === "sweep" && !this.#reread.has(path)) || !this.#wanted.has(path);
		if (trusted && old?.stamp === stamp && old.target !== undefined && !old.racy) return "there";
		const readAt = now();
		const read = await this.#reads.readlink(path, this.#context);
		if (read === undefined) return "unknown";
		if (read.kind === "unknown") {
			if (old === undefined) this.#update(path, before, { kind: "link", stamp, target: undefined, racy: false });
			this.#unanswered(path, read.error);
			return "there";
		}
		if (read.kind === "gone") return this.#gone(path);
		this.#update(path, before, { kind: "link", stamp, target: read.target, racy: mtime > readAt - RACY_NS });
		this.#noteRead(path);
		return "there";
	}

	/** Records `next` for `path` unless it is what was seen. */
	#update(path: string, before: Entry | undefined, next: Entry): void {
		if (before !== undefined && sameEntry(before, next)) return;
		this.updates.set(path, next);
	}

	/**
	 * Nothing is at `path` any more: it is gone, with everything beneath it, both what the snapshot had and what this
	 * scan saw there already (a target's own visit can see a directory its parent's listing then lacks).
	 */
	#gone(path: string): Outcome {
		this.#removed.add(path);
		this.#noteRead(path);
		this.#drop(path);
		return "gone";
	}

	/**
	 * Keeps the listing of each target's directory true to what the target's visit found where this scan did not list
	 * that directory (a target scanned alone: a rescan's part): a target there is one of its names, one gone is not. A
	 * later listing then reports nothing the visit did not, and a directory's names never disagree with its entries.
	 */
	async joinParents(targets: readonly ScanTarget[]): Promise<void> {
		for (const { path } of targets) {
			const parent = dirname(path);
			if (parent === path || this.#listed.has(parent)) continue;
			const entry = this.updates.has(parent) ? this.updates.get(parent) : this.#entries.get(parent);
			if (entry?.kind !== "directory" || entry.names === undefined) continue;
			const name = basename(path);
			// Named as a listing names entries: never `node_modules` or `.git`.
			if (IGNORED.has(name)) continue;
			const outcome = await this.outcome(path);
			if ((outcome === "there") === entry.names.has(name) || outcome === "unknown") continue;
			const names = new Set(entry.names);
			if (outcome === "there") names.add(name);
			else names.delete(name);
			this.updates.set(parent, { ...entry, names });
		}
	}

	/**
	 * Drops again what this scan saw beneath each path it found gone: a visit still under way there when its parent's
	 * listing lacked it (a child target's own, its read pending) staged it after the removal. The listing's word wins,
	 * whatever the order the reads came back in.
	 */
	dropRemoved(): void {
		for (const path of this.#removed) this.#drop(path);
	}

	/**
	 * Notes as read each path asked to be read again whose absence this scan established without an entry changing: its
	 * directory listed without it, or a directory on its way found gone (no answer on the way establishes nothing).
	 */
	noteAbsences(): void {
		for (const path of this.#reread) {
			if (this.read.has(path)) continue;
			for (let at = path; at !== dirname(at); at = dirname(at)) {
				if (this.#removed.has(at)) {
					this.read.add(path);
					break;
				}
				const names = this.#listed.get(dirname(at));
				if (names === undefined) continue;
				if (!names.has(basename(at))) this.read.add(path);
				break;
			}
		}
	}

	/** Stages `path` as gone, with what the snapshot had and what this scan saw beneath it. */
	#drop(path: string): void {
		const before = this.#entries.get(path);
		const staged = this.updates.get(path);
		if (before === undefined) this.updates.delete(path);
		else this.updates.set(path, undefined);
		for (const entry of [before, staged])
			if (entry?.kind === "directory") for (const name of entry.names ?? []) this.#drop(joinPath(path, name));
	}

	/** Notes `path` as read when it was asked to be read again. */
	#noteRead(path: string): void {
		if (this.#reread.has(path)) this.read.add(path);
	}

	/** Everything beneath directory `path` (last seen as `before`) is gone. */
	#goneBeneath(before: Extract<Entry, { kind: "directory" }>, path: string): void {
		for (const name of before.names ?? []) this.#gone(joinPath(path, name));
	}

	/**
	 * No descriptor to stat `path`: what was seen there stays (its directory keeps its name); a path never seen is
	 * recorded as not known yet.
	 */
	#noAnswer(path: string, before: Entry | undefined, error: unknown): Outcome {
		this.#unanswered(path, error);
		if (before !== undefined && before.kind !== "unknown") return "there";
		this.#update(path, before, { kind: "unknown" });
		return "unknown";
	}

	/** Reports `path` as unread for want of descriptors. */
	#unanswered(path: string, error: unknown): void {
		this.unread.push(path);
		this.error = error;
	}
}

/** Whether two entries say the same, field by field (a directory's names by identity: a scan keeps unchanged ones). */
function sameEntry(a: Entry, b: Entry): boolean {
	switch (a.kind) {
		case "directory":
			return b.kind === "directory" && a.identity === b.identity && a.names === b.names;
		case "file":
			return b.kind === "file" && a.stamp === b.stamp && a.racy === b.racy && sameState(a.content, b.content);
		case "link":
			return b.kind === "link" && a.stamp === b.stamp && a.target === b.target && a.racy === b.racy;
		case "other":
			return b.kind === "other" && a.stamp === b.stamp;
		case "unknown":
			return b.kind === "unknown";
	}
}

/** The time now, in nanoseconds since the epoch (as modification times are). */
function now(): bigint {
	return BigInt(Date.now()) * 1_000_000n;
}
