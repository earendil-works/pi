// What runs of each plugin facet, and whether disk still holds it (decision "One file watcher: changed is what differs
// from what runs"; design §21): a facet's running record is the build a rollout shipped to every host (or the kind's
// first set): the files it read with the hash of the bytes it read, and its view (`BuildView`): the targets of the links
// it went through, the listing of each directory outside its plugin's folder one of its files lies in (and of that
// directory's parent for an `index.*` file: a directory resolution), and its plugin folder's files, as the watcher's
// layout stood when the build started. Whatever the build start did not show, or what changed while the build ran,
// counts as differing: at most one extra rebuild, never a blessed resolution the build did not make. (A directory first
// listed while the build ran is no change: the build is made again at once, `PluginWatcher.built`.) The facet differs
// from disk while a file's bytes are not the ones it read (or it is gone), a link points elsewhere, or a listing is
// another now; a revert makes it the same again. Comparisons run when a record comes and when the file watcher reports
// a change, for the facets that read the path only. Plugin folders never nest (discovery refuses overlapping plugins),
// so a folder's files are its plugin's alone.

import { basename, dirname, join } from "node:path";
import { type FileChanges, filesIn, type Layout } from "../files/file-snapshot.ts";
import { ignored, joinPath, type ScanTarget, sameSet } from "../files/file-targets.ts";
import type { FileWatcher } from "../files/file-watcher.ts";
import type { BuiltFacet } from "./build.ts";
import { type Plugin, within } from "./discover.ts";

/**
 * What a record compares, as its build saw it: its folder's files, the listings of the directories its copied files lie
 * in, and its links' targets; each `undefined` (`unseen` for the folder) where the build start did not show it or it
 * changed while the build ran.
 */
export type BuildView = {
	readonly folder:
		| { readonly kind: "none" }
		| { readonly kind: "seen"; readonly files: ReadonlySet<string> }
		| { readonly kind: "unseen" };
	readonly listings: ReadonlyMap<string, ReadonlySet<string> | undefined>;
	readonly targets: ReadonlyMap<string, string | undefined>;
};

/** A facet's running record: the plugin it was built as, what its build read and saw, its start's latched count. */
export type RunningRecord = {
	readonly plugin: Plugin;
	/** The files it read (its own and copies), each with the hash of the bytes read; none under `node_modules`. */
	readonly inputs: ReadonlyMap<string, string>;
	/** The files of its root outside its plugin it copied (another plugin's, a repository's shared ones). */
	readonly copied: readonly string[];
	/** The install tops whose packages it bundled: an install there rebuilds it. */
	readonly tops: readonly string[];
	/** The links its imports (and its facet file) went through. */
	readonly links: readonly string[];
	/** The latched marks' count when its build started: a mark set before it is no longer needed once it runs. */
	readonly since: number;
	readonly view: BuildView;
	/** Its files are compared (none of an installed root's plugin: never watched). */
	readonly watched: boolean;
};

/**
 * What `built` of `plugin` saw (`BuildView`): the layout at its start (`start`) for its folder, the directories its
 * copied files lie in and its links, each part checked against the layout at its end (`end`): a part the start did not
 * show, or that a commit changed meanwhile (a new names set, a new link target object, also one that came back), is not
 * known. What lies in `node_modules` or `.git` is never watched, so it is no part of the view.
 */
export function viewOf(
	plugin: Plugin,
	built: Extract<BuiltFacet, { kind: "script" }>,
	start: Layout,
	end: Layout,
): BuildView {
	const listings = new Map<string, ReadonlySet<string> | undefined>();
	// Its plugin's test folder is no part of its folder's view: a build that read from it lists it whole instead.
	const tests = readsTests(plugin, built) ? directoriesUnder(start, testsOf(plugin)) : [];
	for (const dir of [...directoriesOf(built.copied), ...tests]) {
		// One the layout has no entry for, at the start or the end (after the end's rescan), lies outside every target:
		// never watched (the app's API package elsewhere), so no part of the view, as `node_modules` is not.
		if (!start.names.has(dir) && !end.names.has(dir)) continue;
		const then = start.names.get(dir);
		listings.set(dir, then !== undefined && then === end.names.get(dir) ? then : undefined);
	}
	const targets = new Map<string, string | undefined>();
	for (const link of watchedLinks(built)) {
		const then = start.links.get(link);
		targets.set(link, then !== undefined && then === end.links.get(link) ? then.target : undefined);
	}
	return { folder: folderOf(plugin, start, end), listings, targets };
}

/**
 * What `viewOf` looks at for `built` of `plugin`, as a rescan takes it: its folder's subtree, the entries of each
 * directory its copied files lie in, each link it went through.
 */
export function viewedParts(plugin: Plugin, built: Extract<BuiltFacet, { kind: "script" }>): ScanTarget[] {
	const folder: ScanTarget[] = hasFolder(plugin) ? [{ kind: "tree", path: plugin.dir }] : [];
	const tests: ScanTarget[] = readsTests(plugin, built) ? [{ kind: "tree", path: testsOf(plugin) }] : [];
	const entries = [...directoriesOf(built.copied), ...watchedLinks(built)];
	return [...folder, ...tests, ...entries.map((path): ScanTarget => ({ kind: "directory", path }))];
}

/** A directory plugin's `test/` folder holds its tests: no part of its folder's view, and the watcher skips it. */
const TEST_FOLDER = "test";

/** `plugin`'s test folder. */
export function testsOf(plugin: Plugin): string {
	return join(plugin.dir, TEST_FOLDER);
}

/** Whether `built` of `plugin` read a file in, or went through a link in (or at), its plugin's test folder. */
function readsTests(plugin: Plugin, built: Extract<BuiltFacet, { kind: "script" }>): boolean {
	return hasFolder(plugin) && testFoldersRead(built, new Set([testsOf(plugin)])).length > 0;
}

/** The folders of `folders` `built` read a file in or went through a link in (the link itself among them). */
export function testFoldersRead(
	built: Extract<BuiltFacet, { kind: "script" }>,
	folders: ReadonlySet<string>,
): string[] {
	const found = new Set<string>();
	for (const path of [...built.inputs.map(({ file }) => file), ...built.links])
		for (let at = path; at !== dirname(at); at = dirname(at))
			if (folders.has(at)) {
				found.add(at);
				break;
			}
	return [...found];
}

/** Directory `dir` and every directory beneath it, as `layout` lists them; none when it is not listed. */
function directoriesUnder(layout: Layout, dir: string): string[] {
	const dirs: string[] = [];
	const walk = (at: string): void => {
		if (!layout.names.has(at)) return;
		dirs.push(at);
		for (const name of layout.names.get(at) ?? []) walk(joinPath(at, name));
	};
	walk(dir);
	return dirs;
}

/** A record held, with what differs now. */
type Held = {
	readonly record: RunningRecord;
	/** The paths (files, links, directories, the folder) whose comparison differs now. */
	readonly differing: Set<string>;
	/** A newer build of the facet was shipped but does not run everywhere: what runs is not known. */
	unsettled: boolean;
};

/** The running records of every facet, by key (`facetKey`), and their comparisons with disk. */
export class RunningRecords {
	readonly #files: FileWatcher;
	readonly #held = new Map<string, Held>();
	/** The facets reading each file or link. */
	readonly #readers = new Map<string, Set<string>>();
	/** The facets whose record lists each directory. */
	readonly #listers = new Map<string, Set<string>>();
	/** The facets whose plugin folder is each directory. */
	readonly #folders = new Map<string, Set<string>>();
	/**
	 * The facets shipped but not known to run everywhere that have no record (never ran everywhere), by key, with their
	 * plugin: what runs of them is not known until a record comes or their removal is delivered.
	 */
	readonly #strays = new Map<string, string>();

	constructor(files: FileWatcher) {
		this.#files = files;
	}

	/** The record of facet `key`. */
	get(key: string): RunningRecord | undefined {
		return this.#held.get(key)?.record;
	}

	/** Every facet with a record, by key, and its record. */
	*records(): IterableIterator<[string, RunningRecord]> {
		for (const [key, { record }] of this.#held) yield [key, record];
	}

	/** The plugins with a record, or a facet shipped somewhere without one (`unsettle`): what may run somewhere. */
	*plugins(): IterableIterator<string> {
		for (const { record } of this.#held.values()) yield record.plugin.name;
		yield* this.#strays.values();
	}

	/** Whether facet `key`'s record differs from disk now, or what runs of it is not known (`unsettle`). */
	differs(key: string): boolean {
		const held = this.#held.get(key);
		if (held === undefined) return this.#strays.has(key);
		return held.unsettled || held.differing.size > 0;
	}

	/**
	 * A newer build of facet `key` (of `plugin`) was shipped but does not run everywhere (a host failed it, a rollout
	 * stopped): it differs until a record replaces this one, or its removal is delivered (`delete`). What the record names
	 * stays watched, its comparisons going on; a facet without a record is kept by its key alone.
	 */
	unsettle(key: string, plugin: string): void {
		const held = this.#held.get(key);
		if (held !== undefined) held.unsettled = true;
		else this.#strays.set(key, plugin);
	}

	/**
	 * Makes `record` facet `key`'s (replacing its last), watches and wants what it names, and compares it at once. What
	 * the last one named is let go after: a file both name keeps its state.
	 */
	set(key: string, record: RunningRecord): void {
		this.#strays.delete(key);
		const last = this.#held.get(key);
		if (last !== undefined) this.#unindex(key, last);
		const held: Held = { record, differing: new Set(), unsettled: false };
		this.#held.set(key, held);
		if (record.watched) {
			const { inputs, links, view } = record;
			for (const path of [...inputs.keys(), ...links]) {
				this.#files.want(path);
				this.#files.watchDirectory(dirname(path));
				add(this.#readers, path, key);
			}
			for (const dir of view.listings.keys()) {
				this.#files.watchDirectory(dir);
				add(this.#listers, dir, key);
			}
			const folder = folderPath(record);
			if (folder !== undefined) add(this.#folders, folder, key);
			this.#compare(held, [...inputs.keys(), ...links], [...view.listings.keys()], folder);
		}
		if (last !== undefined) this.#letGo(last);
	}

	/** Drops facet `key`'s record (or its key without one): what it named is let go. */
	delete(key: string): void {
		this.#strays.delete(key);
		const held = this.#held.get(key);
		if (held === undefined) return;
		this.#held.delete(key);
		this.#unindex(key, held);
		this.#letGo(held);
	}

	/** Compares the facets that read what `changes` names. */
	changed(changes: FileChanges): void {
		const touched = new Map<string, { paths: Set<string>; dirs: Set<string>; folder: boolean }>();
		const touch = (key: string) => {
			let each = touched.get(key);
			if (each === undefined) {
				each = { paths: new Set(), dirs: new Set(), folder: false };
				touched.set(key, each);
			}
			return each;
		};
		for (const path of changes.content) for (const key of this.#readers.get(path) ?? []) touch(key).paths.add(path);
		for (const path of changes.entries) {
			for (const dir of [dirname(path), path])
				for (const key of this.#listers.get(dir) ?? []) touch(key).dirs.add(dir);
			for (let at = dirname(path); ; at = dirname(at)) {
				for (const key of this.#folders.get(at) ?? []) touch(key).folder = true;
				if (at === dirname(at)) break;
			}
		}
		for (const [key, { paths, dirs, folder }] of touched) {
			const held = this.#held.get(key)!;
			this.#compare(held, [...paths], [...dirs], folder ? folderPath(held.record) : undefined);
		}
	}

	/** Drops every record (the close). */
	clear(): void {
		this.#strays.clear();
		for (const key of [...this.#held.keys()]) this.delete(key);
	}

	/** Takes facet `key` out of the indexes of what `held` names. */
	#unindex(key: string, held: Held): void {
		const { record } = held;
		if (!record.watched) return;
		for (const path of [...record.inputs.keys(), ...record.links]) remove(this.#readers, path, key);
		for (const dir of record.view.listings.keys()) remove(this.#listers, dir, key);
		const folder = folderPath(record);
		if (folder !== undefined) remove(this.#folders, folder, key);
	}

	/** Lets go of the wants and watches of what `held` names. */
	#letGo(held: Held): void {
		const { record } = held;
		if (!record.watched) return;
		for (const path of [...record.inputs.keys(), ...record.links]) {
			this.#files.release(path);
			this.#files.unwatchDirectory(dirname(path));
		}
		for (const dir of record.view.listings.keys()) this.#files.unwatchDirectory(dir);
	}

	/** Compares `held`'s `paths` (files and links), directories `dirs` and its folder at `folder` (if given) with disk. */
	#compare(held: Held, paths: readonly string[], dirs: readonly string[], folder: string | undefined): void {
		const layout = this.#files.layout();
		const { view } = held.record;
		for (const path of paths) {
			const differs = view.targets.has(path) ? this.#linkDiffers(held, path) : this.#fileDiffers(held, path);
			if (differs !== undefined) toggle(held.differing, path, differs);
		}
		for (const dir of dirs) {
			const differs = this.#listingDiffers(view.listings.get(dir), dir, layout);
			if (differs !== undefined) toggle(held.differing, dir, differs);
		}
		if (folder !== undefined) {
			const seen = view.folder.kind === "seen" ? view.folder.files : undefined;
			toggle(held.differing, folder, seen === undefined || !sameSet(seen, folderFiles(layout, held.record.plugin)));
		}
	}

	/** Whether file `path` holds other bytes than `held` read (gone, something else); `undefined` while unknown. */
	#fileDiffers(held: Held, path: string): boolean | undefined {
		const state = this.#files.state(path);
		if (state === undefined) return undefined;
		return state.kind !== "file" || state.hash !== held.record.inputs.get(path);
	}

	/** Whether link `path` points elsewhere than its build saw (not seen then: it differs); `undefined` while unknown. */
	#linkDiffers(held: Held, path: string): boolean | undefined {
		const then = held.record.view.targets.get(path);
		if (then === undefined) return true;
		const state = this.#files.state(path);
		if (state === undefined) return undefined;
		return state.kind !== "link" || state.target !== then;
	}

	/**
	 * Whether directory `dir` lists other names than `then`, what its build saw (not seen then: it differs); `undefined`
	 * while it is not known (not listed now).
	 */
	#listingDiffers(then: ReadonlySet<string> | undefined, dir: string, layout: Layout): boolean | undefined {
		if (then === undefined) return true;
		const now = layout.names.get(dir);
		if (now !== undefined) return !sameSet(then, now);
		if (layout.names.has(dir)) return undefined;
		return this.#files.state(dir)?.kind === "gone" ? true : undefined;
	}
}

/**
 * The directories a listing of which a build's resolution depends on: each of its `copied` files', and an index's
 * parent (none in `node_modules` or `.git`).
 */
export function directoriesOf(copied: readonly string[]): Set<string> {
	const dirs = new Set<string>();
	for (const file of copied) {
		dirs.add(dirname(file));
		if (basename(file).startsWith("index.")) dirs.add(dirname(dirname(file)));
	}
	for (const dir of dirs) if (ignored(dir)) dirs.delete(dir);
	return dirs;
}

/** The links `built` went through that are watched (none in `node_modules` or `.git`). */
function watchedLinks(built: Extract<BuiltFacet, { kind: "script" }>): string[] {
	return built.links.filter((link) => !ignored(link));
}

/** Whether `plugin` has a folder whose files are compared: a directory plugin's, outside `node_modules` and `.git`. */
function hasFolder(plugin: Plugin): boolean {
	return plugin.layout === "directory" && !ignored(plugin.dir);
}

/**
 * `plugin`'s folder's files as the layout at its build's start showed them, unless a listing in it changed by its end
 * (a new names set: another listing was committed meanwhile, even one that came back).
 */
function folderOf(plugin: Plugin, start: Layout, end: Layout): BuildView["folder"] {
	if (!hasFolder(plugin)) return { kind: "none" };
	const tests = testsOf(plugin);
	if (start.names.get(plugin.dir) === undefined || !sameListings(start, end, plugin.dir, tests))
		return { kind: "unseen" };
	return { kind: "seen", files: folderFiles(start, plugin) };
}

/** The files of `plugin`'s folder in `layout` (`filesIn`) but its test folder's. */
function folderFiles(layout: Layout, plugin: Plugin): Set<string> {
	const tests = testsOf(plugin);
	const files = filesIn(layout, plugin.dir);
	for (const file of files) if (within(tests, file)) files.delete(file);
	return files;
}

/** Whether every listing at and under directory `dir` (but `except`'s) is the very same in `start` and `end`. */
function sameListings(start: Layout, end: Layout, dir: string, except: string): boolean {
	const names = start.names.get(dir);
	if (names !== end.names.get(dir)) return false;
	for (const name of names ?? []) {
		const path = joinPath(dir, name);
		if (path !== except && start.names.has(path) && !sameListings(start, end, path, except)) return false;
	}
	return true;
}

/** The folder `record` compares, if any (a directory plugin's). */
function folderPath(record: RunningRecord): string | undefined {
	return record.view.folder.kind === "none" ? undefined : record.plugin.dir;
}

/** Adds `key` to `map`'s set at `path`. */
function add(map: Map<string, Set<string>>, path: string, key: string): void {
	const keys = map.get(path);
	if (keys === undefined) map.set(path, new Set([key]));
	else keys.add(key);
}

/** Takes `key` out of `map`'s set at `path` (the set goes with its last key). */
function remove(map: Map<string, Set<string>>, path: string, key: string): void {
	const keys = map.get(path);
	if (keys === undefined) return;
	keys.delete(key);
	if (keys.size === 0) map.delete(path);
}

/** Puts `path` in `set` or takes it out (`present`). */
function toggle(set: Set<string>, path: string, present: boolean): void {
	if (present) set.add(path);
	else set.delete(path);
}
