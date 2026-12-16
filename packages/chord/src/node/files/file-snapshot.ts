// What a file watcher last saw on disk (decision "One file watcher: changed is what differs from what runs"; design
// §21): every entry under its targets (`file-targets.ts`) with its kind and stamp, each link's target, each directory's
// names, and for a wanted file the hash of its bytes, as the scans (`file-scan.ts`) committed them. A commit applies
// what a scan saw for the paths its targets still cover (a directory's names only while a target lists it), settles the
// wanted paths against the wants as they are then (a released hash is dropped; a file the scan saw while not wanted,
// wanted now, is due for a read), and tells what changed: the wanted paths whose state changed, and the entries that
// came or went where a target had been scanned before. A path is gone only where a scanned directory's listing lacks
// it, or a target's own entry on its way was seen gone; beneath a directory not listed, or one whose stat had no
// answer, nothing is known. Directories it skips (`skip`: a plugin's tests) are their parents' entries, but no tree lists
// them: nothing beneath them is kept but what a directory target covers there.

import { dirname } from "node:path";
import type { Context } from "../../context/index.ts";
import type { ContentReads } from "./content-reads.ts";
import {
	type Entry,
	type FileState,
	NO_PATHS,
	type Scan,
	type ScanAround,
	type ScanMode,
	sameState,
	scanTargets,
} from "./file-scan.ts";
import { covers, joinPath, type ScanTarget, targetKey } from "./file-targets.ts";

/**
 * The layout of the watched places as of one commit: every directory seen, by its path, with its entries' names
 * (`undefined` while it is not listed: a directory target's own subdirectories, or one whose listing had no answer yet),
 * and every link's target. Never changed once handed out (a commit that changes it makes a new one), so a reader keeps
 * what was there at its moment. A names set and a link's target object stay the very same while they do not change,
 * and every change makes a new one (also one that comes back): two layouts tell by identity whether a commit between
 * them changed a part.
 */
export type Layout = {
	readonly names: ReadonlyMap<string, ReadonlySet<string> | undefined>;
	readonly links: ReadonlyMap<string, LinkTarget>;
};

/** A link's target as a layout holds it: one object per target seen, kept while the link points there. */
export type LinkTarget = { readonly target: string };

/**
 * What a commit changed: the wanted paths whose state changed, and the entries that appeared or went (a directory made
 * again in its place among them).
 */
export type FileChanges = { readonly content: readonly string[]; readonly entries: readonly string[] };

/** What a commit did: its changes, and the wanted files it left unread (seen while they were not wanted yet). */
export type Commit = { readonly changes: FileChanges; readonly due: readonly string[] };

/** A layout of nothing. */
const EMPTY_LAYOUT: Layout = { names: new Map(), links: new Map() };

/** The entries under a watcher's targets, as last seen, and the paths whose contents are wanted. */
export class FileSnapshot {
	readonly #reads: ContentReads;
	readonly #entries = new Map<string, Entry>();
	/** The layout (`Layout`), replaced whole by a commit that changes it. */
	#layout: Layout = EMPTY_LAYOUT;
	/** Each wanted path with its holds. */
	readonly #wanted = new Map<string, number>();
	/**
	 * Each target with its holds, by its key (`targetKey`): whether a scan of it was committed, and whether that scan
	 * had an answer for its own entry (there or gone).
	 */
	readonly #targets = new Map<string, Held>();
	/** The directories no tree covers (`skip`). */
	#skipped: ReadonlySet<string> = NO_PATHS;

	constructor(reads: ContentReads) {
		this.#reads = reads;
	}

	/** How many targets and wanted paths it holds. */
	get tracked(): number {
		return this.#targets.size + this.#wanted.size;
	}

	/** Every target held. */
	targets(): ScanTarget[] {
		return [...this.#targets.values()].map(({ target }) => target);
	}

	/** Whether `target` is held. */
	holds(target: ScanTarget): boolean {
		return this.#targets.has(targetKey(target));
	}

	/** Holds `target` (once more if held); whether it is new. */
	hold(target: ScanTarget): boolean {
		const held = this.#targets.get(targetKey(target));
		if (held !== undefined) {
			held.holds++;
			return false;
		}
		this.#targets.set(targetKey(target), { target, holds: 1, scanned: false, answered: false });
		return true;
	}

	/** Lets go of one hold of `target`; with its last, what only it covered is forgotten. Whether it went. */
	unhold(target: ScanTarget): boolean {
		const key = targetKey(target);
		const held = this.#targets.get(key);
		if (held === undefined || --held.holds > 0) return false;
		this.#targets.delete(key);
		// Only what it covered can be left uncovered (its own entry and those beneath it), or unlisted (a directory still
		// another target's entry, whose names no target lists any more).
		const gone: string[] = [];
		const unlisted: [string, string][] = [];
		for (const path of this.#coveredBy(target)) {
			const entry = this.#entries.get(path);
			if (!this.#covered(path)) gone.push(path);
			else if (entry?.kind === "directory" && entry.names !== undefined && !this.#lists(path))
				unlisted.push([path, entry.identity]);
		}
		if (gone.length === 0 && unlisted.length === 0) return true;
		const names = new Map(this.#layout.names);
		const links = new Map(this.#layout.links);
		for (const path of gone) {
			this.#entries.delete(path);
			names.delete(path);
			links.delete(path);
		}
		for (const [path, identity] of unlisted) {
			this.#entries.set(path, { kind: "directory", identity, names: undefined });
			names.set(path, undefined);
		}
		this.#layout = { names, links };
		return true;
	}

	/** Whether `target` had a scan committed. */
	scanned(target: ScanTarget): boolean {
		return this.#targets.get(targetKey(target))?.scanned === true;
	}

	/** Wants the contents of `path` (once more if wanted); whether a scan must read it (an unread file is there). */
	want(path: string): boolean {
		const holds = this.#wanted.get(path) ?? 0;
		this.#wanted.set(path, holds + 1);
		const entry = this.#entries.get(path);
		return entry?.kind === "file" && entry.content === undefined;
	}

	/** Lets go of one want of `path`; with its last, a file's hash is dropped. */
	release(path: string): void {
		const holds = this.#wanted.get(path);
		if (holds === undefined) return;
		if (holds > 1) {
			this.#wanted.set(path, holds - 1);
			return;
		}
		this.#wanted.delete(path);
		const entry = this.#entries.get(path);
		if (entry?.kind === "file" && entry.content !== undefined)
			this.#entries.set(path, { kind: "file", stamp: entry.stamp, content: undefined, racy: false });
	}

	/** The targets a scan of `path` needs: the trees and directories covering it. */
	covering(path: string): ScanTarget[] {
		return this.targets().filter((target) => this.#covers(target, path));
	}

	/**
	 * Skips the contents of `dirs` from now on: a skipped directory stays an entry of its parent (its name in that
	 * listing, whether skipped or not), but no tree lists it or covers what lies beneath it. What only a tree covered
	 * there is forgotten, as no scan lists it any more; whether a directory skipped before is covered again (a tree's next
	 * scan finds it). A directory target there keeps its entries.
	 */
	skip(dirs: ReadonlySet<string>): boolean {
		const before = this.#skipped;
		this.#skipped = dirs;
		const added = [...dirs].filter((dir) => !before.has(dir));
		const names = new Map(this.#layout.names);
		const links = new Map(this.#layout.links);
		let changed = false;
		for (const dir of added) {
			for (const path of this.#beneath(dir)) {
				if (path === dir || this.#covered(path)) continue;
				this.#entries.delete(path);
				names.delete(path);
				links.delete(path);
				changed = true;
			}
			const entry = this.#entries.get(dir);
			if (entry?.kind !== "directory" || entry.names === undefined || this.#lists(dir)) continue;
			this.#entries.set(dir, { ...entry, names: undefined });
			names.set(dir, undefined);
			changed = true;
		}
		if (changed) this.#layout = { names, links };
		return [...before].some((dir) => !dirs.has(dir));
	}

	/** Whether `path` lies beneath a skipped directory (`skip`): looked up by its ancestors. */
	skips(path: string): boolean {
		if (this.#skipped.size === 0) return false;
		for (let at = dirname(path); ; at = dirname(at)) {
			if (this.#skipped.has(at)) return true;
			if (at === dirname(at)) return false;
		}
	}

	/**
	 * What `path` holds as last seen; `undefined` while nothing says: no target covering it was scanned, a wanted file
	 * there was not read yet, or nothing is known where it would be (a directory not listed, a stat with no answer).
	 */
	state(path: string): FileState | undefined {
		const entry = this.#entries.get(path);
		if (entry !== undefined) return stateOf(entry);
		return this.#absent(path) ? GONE : undefined;
	}

	/** The layout as of the last commit (`Layout`). */
	layout(): Layout {
		return this.#layout;
	}

	/** The directories under tree `dir` and itself, each with its identity, as last seen. */
	directories(dir: string): Map<string, string> {
		const found = new Map<string, string>();
		const walk = (at: string): void => {
			const entry = this.#entries.get(at);
			// A skipped directory's name changes are its parent's: it needs no watch of its own.
			if (entry?.kind !== "directory" || this.#skipped.has(at)) return;
			found.set(at, entry.identity);
			for (const name of entry.names ?? []) walk(joinPath(at, name));
		};
		walk(dir);
		return found;
	}

	/** The identity of the directory at `path` as last seen, if it is one. */
	identity(path: string): string | undefined {
		const entry = this.#entries.get(path);
		return entry?.kind === "directory" ? entry.identity : undefined;
	}

	/**
	 * Scans `targets` within `context` (held ones, and parts of what the held ones cover: a tree's subtree, a directory's
	 * entries, one entry), reading what the stamps ask for (`sweep`; the wanted paths of `reread` whatever their stamps)
	 * or every wanted path (`verify`): a target a tree among them covers is scanned through it, so each path is seen
	 * once; any other is scanned alone, never as a held tree covering it. `listing` is told of each directory before it
	 * is listed. Observes only (`commit` applies it). Rejects once `context` ended.
	 */
	scan(
		targets: readonly ScanTarget[],
		mode: ScanMode,
		listing: ScanAround["listing"],
		context: Context,
		reread: ReadonlySet<string> = NO_PATHS,
	): Promise<Scan> {
		const unique = new Map(targets.map((target) => [targetKey(target), target]));
		// A part, and a held directory target a held tree covers, scan where the snapshot can join them (`#placed`).
		const placed = new Map<string, ScanTarget>();
		for (const target of unique.values()) {
			const asIs = this.holds(target) && (target.kind === "tree" || !this.#treeHolding(target.path, () => true));
			const at = asIs ? target : this.#placed(target);
			placed.set(targetKey(at), at);
		}
		const trees = new Map<string, ScanTarget>();
		for (const target of placed.values()) if (target.kind === "tree") trees.set(target.path, target);
		const visited = [...placed.values()].filter((target) => this.#treeAmong(trees, target) === undefined);
		const served = [...unique.values()].filter((target) => this.holds(target));
		const around = { skipped: this.#skipped, listing };
		return scanTargets(visited, served, this.#entries, this.#wanted, this.#reads, mode, reread, around, context);
	}

	/**
	 * Applies what `scan` saw, for the paths its targets still cover. Reports the wanted paths whose state changed (also
	 * those a target's first scan makes known) and the entries that appeared or went where a target had been scanned
	 * before (what a first scan finds was there); settles content with the wants as they are now.
	 */
	commit(scan: Scan): Commit {
		// Every wanted path before and after: the plain way to see first scans, wants changed meanwhile and paths a first
		// listing made known; about 0.1 ms for 2,000 wanted paths (measured), against a scan's 10 ms.
		const wanted = [...this.#wanted.keys()];
		const before = wanted.map((path) => this.state(path));
		const entries: string[] = [];
		let names: Map<string, ReadonlySet<string> | undefined> | undefined;
		let links: Map<string, LinkTarget> | undefined;
		for (const [path, update] of scan.updates) {
			if (!this.#covered(path)) continue;
			const next = this.#settled(path, update);
			const old = this.#entries.get(path);
			if (next === undefined) this.#entries.delete(path);
			else this.#entries.set(path, next);
			if (changedEntry(old, next) && this.#scannedOver(path)) entries.push(path);
			const listed = next?.kind === "directory" ? next.names : undefined;
			if (old?.kind !== next?.kind || (old?.kind === "directory" && old.names !== listed)) {
				names ??= new Map(this.#layout.names);
				if (next?.kind === "directory") names.set(path, listed);
				else names.delete(path);
			}
			const target = next?.kind === "link" ? next.target : undefined;
			if ((old?.kind === "link" ? old.target : undefined) !== target) {
				links ??= new Map(this.#layout.links);
				if (target === undefined) links.delete(path);
				else links.set(path, { target });
			}
		}
		if (names !== undefined || links !== undefined)
			this.#layout = { names: names ?? this.#layout.names, links: links ?? this.#layout.links };
		for (const target of scan.targets) {
			const held = this.#targets.get(targetKey(target));
			if (held === undefined) continue;
			held.scanned = true;
			held.answered = scan.answered.has(target.path);
		}
		const content = wanted.filter((path, index) => !sameState(this.state(path), before[index]));
		// A file the scan saw while it was not wanted yet, wanted now: no want asked for its read (it was not there yet).
		const unread = new Set(scan.unread);
		const due: string[] = [];
		for (const [path, update] of scan.updates) {
			if (update?.kind !== "file" || update.content !== undefined || unread.has(path) || !this.#wanted.has(path))
				continue;
			const entry = this.#entries.get(path);
			if (entry?.kind === "file" && entry.content === undefined) due.push(path);
		}
		return { changes: { content, entries }, due };
	}

	/** Forgets every entry, target and want (the watcher's close). */
	clear(): void {
		this.#entries.clear();
		this.#layout = EMPTY_LAYOUT;
		this.#wanted.clear();
		this.#targets.clear();
	}

	/**
	 * `update` of `path` as the wants and targets are now: a file's hash a release let go of meanwhile is dropped; a
	 * directory's names no target lists any more (its lister let go of meanwhile) are not known.
	 */
	#settled(path: string, update: Entry | undefined): Entry | undefined {
		if (update?.kind === "directory" && update.names !== undefined && !this.#lists(path))
			return { kind: "directory", identity: update.identity, names: undefined };
		if (update?.kind !== "file" || update.content === undefined || this.#wanted.has(path)) return update;
		return { kind: "file", stamp: update.stamp, content: undefined, racy: false };
	}

	/**
	 * Whether nothing is at `path` (no entry there) as last seen, a scanned target covering it: on its way up, a target's
	 * own entry its last scan saw gone, or the nearest entry a listed directory lacking the next part, or no directory at
	 * all. Beneath a directory not listed, or an entry whose stat had no answer, nothing is known.
	 */
	#absent(path: string): boolean {
		if (!this.#scannedOver(path)) return false;
		for (let at = path; ; ) {
			// A target's own entry is seen by each of its scans: one with an answer and no entry saw it gone.
			if (this.#answeredGone(at)) return true;
			if (at === dirname(at)) return true;
			at = dirname(at);
			const entry = this.#entries.get(at);
			if (entry !== undefined)
				return entry.kind === "directory" ? entry.names !== undefined : entry.kind !== "unknown";
		}
	}

	/** Whether a target at `path` (which has no entry) is held whose last scan had an answer for its own entry. */
	#answeredGone(path: string): boolean {
		for (const kind of ["tree", "directory"] as const) {
			const held = this.#targets.get(targetKey({ kind, path }));
			if (held?.scanned === true && held.answered) return true;
		}
		return false;
	}

	/**
	 * Whether a held target lists the directory at `path`: a directory target of it, or a tree covering it but where it
	 * skips (a skipped directory is its parent's entry, not listed).
	 */
	#lists(path: string): boolean {
		if (this.#targets.has(targetKey({ kind: "directory", path }))) return true;
		return !this.#skipped.has(path) && this.#treeHolding(path, () => true);
	}

	/** The entries `target` covers, as last seen: its own, its directory's, and for a tree everything beneath it. */
	#coveredBy(target: ScanTarget): string[] {
		const paths: string[] = [];
		const walk = (path: string, below: boolean): void => {
			const entry = this.#entries.get(path);
			if (entry === undefined) return;
			paths.push(path);
			if (entry.kind !== "directory" || !below) return;
			for (const name of entry.names ?? []) walk(joinPath(path, name), target.kind === "tree");
		};
		walk(target.path, true);
		return paths;
	}

	/** Whether a target covers `path`. */
	#covered(path: string): boolean {
		return this.#holding(path, () => true);
	}

	/** Whether a target whose scan was committed covers `path`: nothing there is known to be gone. */
	#scannedOver(path: string): boolean {
		return this.#holding(path, (held) => held.scanned);
	}

	/**
	 * Whether a target covering `path` is held for which `accept` holds: looked up by the path's directory (a directory
	 * target of it or of `path` itself) and by its ancestors (a tree), never by a walk of every target (a scan commits
	 * many paths).
	 */
	#holding(path: string, accept: (held: Held) => boolean): boolean {
		for (const dir of [path, dirname(path)]) {
			const held = this.#targets.get(targetKey({ kind: "directory", path: dir }));
			if (held !== undefined && accept(held)) return true;
		}
		return this.#treeHolding(path, accept);
	}

	/** Whether a tree covering `path` is held for which `accept` holds: looked up by the path's ancestors. */
	#treeHolding(path: string, accept: (held: Held) => boolean): boolean {
		for (let at = path; ; at = dirname(at)) {
			const held = this.#targets.get(targetKey({ kind: "tree", path: at }));
			if (held !== undefined && accept(held) && this.#covers(held.target, path)) return true;
			if (at === dirname(at)) return false;
		}
	}

	/** Whether `target` covers `path`: a tree not where it is skipped (`skip`). */
	#covers(target: ScanTarget, path: string): boolean {
		return covers(target, path) && (target.kind !== "tree" || !this.skips(path));
	}

	/**
	 * The tree among `trees` (by path) that scans `target` through it, other than itself; found by its path's ancestors.
	 * None for a skipped directory: a tree sees it as an entry, never lists it.
	 */
	#treeAmong(trees: ReadonlyMap<string, ScanTarget>, target: ScanTarget): ScanTarget | undefined {
		if (this.#skipped.has(target.path)) return undefined;
		for (let at = target.path; ; at = dirname(at)) {
			const tree = trees.get(at);
			if (tree !== undefined && tree !== target && this.#covers(tree, target.path)) return tree;
			if (at === dirname(at)) return undefined;
		}
	}

	/**
	 * A rescan's part (or a held directory target a held tree covers, scanned alone) where the snapshot can join it:
	 * itself when its directory is listed (the scan keeps that listing true to it), else the subtree of the first
	 * directory on its way that no listing names yet (new since its parent was listed), so the entries a part finds are
	 * always named by their directory's listing.
	 */
	#placed(part: ScanTarget): ScanTarget {
		for (let at = part.path; ; ) {
			const up = dirname(at);
			if (up === at) return part;
			const entry = this.#entries.get(up);
			if (entry?.kind === "directory" && entry.names !== undefined)
				return at === part.path ? part : { kind: "tree", path: at };
			at = up;
		}
	}

	/** The entries at and beneath `path`, as last seen. */
	#beneath(path: string): string[] {
		const paths: string[] = [];
		const walk = (at: string): void => {
			const entry = this.#entries.get(at);
			if (entry === undefined) return;
			paths.push(at);
			if (entry.kind === "directory") for (const name of entry.names ?? []) walk(joinPath(at, name));
		};
		walk(path);
		return paths;
	}
}

/** A target held: its holds, whether a scan of it was committed and whether that scan had an answer for its own entry. */
type Held = { readonly target: ScanTarget; holds: number; scanned: boolean; answered: boolean };

/**
 * Every entry but a directory under directory `dir` in `layout` (absolute paths); none when it was not listed.
 * Directories not listed are no entries of it.
 */
export function filesIn(layout: Layout, dir: string): Set<string> {
	const files = new Set<string>();
	const walk = (at: string): void => {
		for (const name of layout.names.get(at) ?? []) {
			const path = joinPath(at, name);
			if (layout.names.has(path)) walk(path);
			else files.add(path);
		}
	};
	walk(dir);
	return files;
}

/** What a path not there is. */
const GONE: FileState = { kind: "gone" };

/** What something neither a file nor a link is (a directory, a pipe, a device). */
const OTHER: FileState = { kind: "other" };

/** The state of `entry` as a wanted path; `undefined` for a file or link not read yet, or a stat with no answer. */
function stateOf(entry: Entry): FileState | undefined {
	switch (entry.kind) {
		case "file":
			return entry.content;
		case "link":
			return entry.target === undefined ? undefined : { kind: "link", target: entry.target };
		case "unknown":
			return undefined;
		default:
			return OTHER;
	}
}

/**
 * Whether an entry came, went, or is of another kind or another directory now (a directory listed for the first time
 * counts too: what is in it became known).
 */
function changedEntry(old: Entry | undefined, next: Entry | undefined): boolean {
	if (old === undefined || next === undefined) return old !== next;
	if (old.kind !== next.kind) return true;
	if (old.kind !== "directory" || next.kind !== "directory") return false;
	return old.identity !== next.identity || (old.names === undefined && next.names !== undefined);
}
