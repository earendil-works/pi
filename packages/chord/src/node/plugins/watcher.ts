// The watcher and its marks (slice 7c §5, slice 12 §4): `fs.watch` on every directory of the plugin roots and the app's
// base code, `node_modules` and `.git` never watched (a directory appearing later gets its watch), marks what changed and
// never applies it. A changed file dirties every plugin whose facets used it (read or copied; changes during a build
// are matched against what it then says it used; a directory removed or replaced dirties what was used beneath it),
// whose directory contains it or which is a single-file plugin of it; a changed `package.json` asks for an install (and
// for its metadata to be read again); a plugin directory, a facet file or a single-file plugin's file added or removed
// asks for discovery again, after which the builds that copied a file of a plugin directory gone are marked
// (`markReaders`). Base code is compared, not latched: `base` (the app restarts its hosts) is true exactly while a file
// differs from what a running base artifact read (its bytes' hash: the server's own code hashed at start, each base
// bundle's record), is gone, or is a source file new in a base directory (one the start's inventory lacks); checked
// once when its watch starts and again at each event, the reads of one path in order; `changedBase` names those files.
// A file a base read and a plugin uses marks both. The marks are a JSON watchable; each plugin mark records the
// generation of its latest change (generations only increase), so a change during a build keeps its mark, however
// late an older build's rollout clears. A root under `node_modules` (an installed app's own plugins, which change only
// by an upgrade), and a plugin it links to, are never watched. Events are not relied on alone: an apply first sweeps
// what it tracks (`sweep`): it reads every tracked file and compares its bytes with each reader's hash (`fingerprints.ts`:
// a build's, a record's, a discovery's), lists every tracked directory, and marks what changed as its event would have,
// so it sees every save completed before it, also one whose event is not delivered yet or was lost (no timestamps).

import {
	closeSync,
	constants,
	type Dirent,
	existsSync,
	type FSWatcher,
	fstatSync,
	lstatSync,
	openSync,
	readdirSync,
	readFileSync,
	realpathSync,
	watch,
} from "node:fs";
import { basename, dirname, extname, join, resolve, sep } from "node:path";
import { awaitWithContext, BACKGROUND_CONTEXT, type Context, withAbortSignal } from "../../context/index.ts";
import type { JsonValue } from "../../json.ts";
import { type Batch, Source } from "../../state/internal.ts";
import { type BaseInputs, contentHash } from "./base-inputs.ts";
import { type BuiltFacet, inside } from "./build.ts";
import { type ContentRead, ContentReads } from "./content-reads.ts";
import { type Discovery, FACET_EXTENSIONS, facetKey, facetKeys, type Plugin, sameFiles } from "./discover.ts";
import { Fingerprints } from "./fingerprints.ts";

/** The marks: plugins to rebuild, plugins to install, whether to discover again, whether base code changed. */
export type PluginsState = {
	readonly dirty: readonly string[];
	readonly install: readonly string[];
	readonly set: boolean;
	readonly base: boolean;
};

/** The generation of each dirty plugin's latest change when a build started: what its rollout may clear. */
export type MarkSnapshot = { readonly plugins: ReadonlyMap<string, number> };

/** The generations of the latest change of the plugin set and of a `package.json` when a discovery started. */
export type DiscoverySnapshot = { readonly set: number; readonly manifest: number };

/** What the watcher watches and how it reports: the roots, the base code, the facet kinds, a failure to watch. */
export type WatcherOptions = {
	readonly roots: readonly string[];
	/** The server's own base code, files and directories: hashed when the watcher starts, the first base record. */
	readonly base: readonly string[];
	readonly kinds: readonly string[];
	/** The watcher cannot watch (the system's limit): reported once, after which its sweeps alone see changes. */
	readonly failed: (error: unknown) => void;
	/**
	 * Files whose contents could not be read for want of descriptors (the process is out of them elsewhere): their marks
	 * stay as they were and they are read again at the next sweep or event; once per sweep (or comparison).
	 */
	readonly compareFailed: (paths: readonly string[], error: unknown) => void;
};

/** Directories never watched, and changes under them never marked. */
const IGNORED = new Set(["node_modules", ".git"]);

/** The files of a base directory that are code: one added there marks `base` (a swap file or a note does not). */
const SOURCE_EXTENSIONS = new Set([".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs", ".json", ".css"]);

/**
 * The watcher and the marks (`state`), a JSON watchable published at most once per microtask turn with changes. It
 * marks for the plugins of the last discovery (`know`) and the files their last builds read (`used`).
 */
export class PluginWatcher extends Source {
	readonly #options: WatcherOptions;
	readonly #roots: readonly string[];
	/** The base directories (watched as trees): a source file new in one marks `base`. */
	readonly #baseDirs: readonly string[];
	/** What each running base artifact read: each file's bytes' hash, by real path (the server's own first). */
	readonly #records: BaseInputs[] = [];
	/** The server's own record: `base`'s files and the source files of its directories at start (their inventory). */
	readonly #own: BaseInputs;
	/** Every file a record names. */
	readonly #recorded = new Set<string>();
	/** The recorded files that differ now (changed or gone): `base` while there is one. */
	readonly #differing = new Set<string>();
	/** The source files new in a base directory (not in the start's inventory): `base` while there is one. */
	readonly #added = new Set<string>();
	/**
	 * The base files whose last comparison found no descriptor to read them: compared again by every sweep until one
	 * answers (a source file new in a base directory has nothing else that brings it back once its listing is taken).
	 */
	readonly #unverified = new Set<string>();
	/** Each path's comparison under way: the next one runs after it (the latest read decides). */
	readonly #comparing = new Map<string, Promise<unknown>>();
	/** Where base code lives: the base directories and the directories of recorded files outside them. */
	readonly #locations = new Set<string>();
	/** The locations and every ancestor of theirs: an entry there created, removed, moved or replaced concerns base code. */
	readonly #anchored = new Set<string>();
	/**
	 * The directories watched alone for base code: the recorded files' directories outside the base directories, and
	 * every existing ancestor of a location (its replacement or move is an event of its parent's watch).
	 */
	readonly #baseWatchers = new Map<string, FSWatcher>();
	/**
	 * The identity (inode and birth time) of each directory watched, by path: an event naming one whose identity is the
	 * same changed its attributes (`fs.watch` reports those as `rename` too), not the directory.
	 */
	readonly #identities = new Map<string, string | undefined>();
	/** Entries on the way to base code replaced since the last renewal: one renewal per burst of events. */
	readonly #renamed = new Set<string>();
	#renewing = false;
	#closed = false;
	/** Aborted at the close: a sweep, and a wait for comparisons under way, end there. */
	readonly #closing = new AbortController();
	/** `#closing`'s signal as a context. */
	readonly #closingContext = withAbortSignal(this.#closing.signal, BACKGROUND_CONTEXT);
	/** Every read of file contents, at most a few descriptors at once. */
	readonly #reads = new ContentReads();
	/** The fingerprints of the base paths (recorded files, the base directories' directories). */
	readonly #baseSeen = new Fingerprints();
	/** The fingerprints of the plugin paths (files builds used, plugins' `package.json`, the roots' directories). */
	readonly #pluginSeen = new Fingerprints();
	/** The `package.json` of each plugin directory of the last discovery (held in `#pluginSeen`). */
	#manifests: ReadonlySet<string> = new Set();
	/** The directories of its trees, tracked (fingerprinted) whether or not watching works. */
	readonly #tracked = new Set<string>();
	/** The trees it watches: the roots, the base code, and plugin directories linked from outside the roots. */
	readonly #trees = new Set<string>();
	/** Its watches, one per directory of its trees. */
	readonly #watchers = new Map<string, FSWatcher>();
	/** A failure to watch was reported (once). */
	#reported = false;
	/** The generation the next change gets: every mark records a newer one than any before it. */
	#generation = 1;
	/** Each dirty plugin's latest change, by generation. */
	readonly #dirty = new Map<string, number>();
	readonly #install = new Set<string>();
	/** The latest change of the plugin set since the last discovery (0: none). */
	#set = 0;
	/** The latest change of a known plugin's `package.json` since the last discovery (0: none). */
	#manifest = 0;
	#discovery: Discovery = { plugins: [], problems: [] };
	/** The files each built facet's last successful build used (its inputs and copies), by `facetKey`. */
	readonly #used = new Map<string, { readonly plugin: string; readonly files: ReadonlySet<string> }>();
	/** The start of each build under way (`building` to `built`), oldest first: changes since the oldest are kept. */
	readonly #starts: number[] = [];
	/** The plugin files changed since the oldest build under way started, oldest first, with each change's generation. */
	readonly #pending: Change[] = [];
	#value: JsonValue | undefined;
	#scheduled = false;

	constructor(options: WatcherOptions, batch: Batch) {
		super(batch);
		this.#options = options;
		// Events name paths under the directories as watched: by their real paths, as discovery names plugins.
		this.#roots = options.roots.map(real);
		const base = options.base.map(real);
		this.#baseDirs = base.filter(isDirectory);
		for (const dir of [...this.#roots.filter((root) => !ignored(root)), ...this.#baseDirs]) this.#watchTree(dir);
		this.#own = this.#recordOwn(base);
	}

	get value(): JsonValue {
		this.#value ??= {
			dirty: [...this.#dirty.keys()].sort(),
			install: [...this.#install].sort(),
			set: this.#set > 0,
			base: this.#differing.size > 0 || this.#added.size > 0,
		};
		return this.#value;
	}

	deliver(context: Context): void {
		const value = this.value;
		this.publish(value, [["r", value]], false, context);
	}

	/** Whether the next build discovers again: the plugin set or a plugin's `package.json` changed. */
	get needsDiscovery(): boolean {
		return this.#set > 0 || this.#manifest > 0;
	}

	/** What a discovery that starts now has seen. */
	discoverySnapshot(): DiscoverySnapshot {
		return { set: this.#set, manifest: this.#manifest };
	}

	/** The plugins discovery found: marks are for them (a removed one's install clears); the changes it had seen clear. */
	know(discovery: Discovery, seen: DiscoverySnapshot): void {
		// A plugin whose files moved (a single file became a directory, a facet file came or went) is dirty.
		const generation = this.#generation++;
		for (const plugin of discovery.plugins) {
			const before = this.#discovery.plugins.find(({ name }) => name === plugin.name);
			if (before !== undefined && !sameFiles(before, plugin)) this.#dirty.set(plugin.name, generation);
		}
		// A facet no longer discovered (its plugin gone, or only its file): what its builds used no longer dirties anything.
		const facets = facetKeys(discovery);
		for (const key of this.#used.keys()) if (!facets.has(key)) this.#forget(key);
		this.#discovery = discovery;
		this.#holdManifests(discovery);
		if (this.#set === seen.set) this.#set = 0;
		if (this.#manifest === seen.manifest) this.#manifest = 0;
		// A removed plugin has nothing to install (its directory went, its package.json with it).
		for (const name of this.#install)
			if (!discovery.plugins.some((plugin) => plugin.name === name)) this.#install.delete(name);
		// A plugin directory linked from outside the roots: a tree of its own (a symlink is not followed).
		const linked = discovery.plugins.filter(
			({ dir, root, layout }) =>
				layout === "directory" && !ignored(dir) && !ignored(root) && !this.#roots.some((each) => inside(each, dir)),
		);
		for (const { dir } of linked) this.#watchTree(dir);
		for (const tree of this.#trees) {
			const kept =
				this.#roots.includes(tree) || this.#baseDirs.includes(tree) || linked.some((each) => each.dir === tree);
			if (!kept) this.#unwatchTree(tree);
		}
		this.#changed();
	}

	/**
	 * Holds the `package.json` of each plugin directory of `discovery` with the hash of the bytes discovery parsed (none
	 * read here) but an installed root's (never watched, D26); the ones no longer discovered let go.
	 */
	#holdManifests(discovery: Discovery): void {
		const manifests = new Set<string>();
		for (const { dir, root, layout, manifest } of discovery.plugins) {
			if (layout !== "directory" || ignored(dir) || ignored(root)) continue;
			const path = join(dir, "package.json");
			manifests.add(path);
			this.#pluginSeen.holdFile(path, MANIFEST, manifest);
		}
		for (const path of this.#manifests) if (!manifests.has(path)) this.#pluginSeen.releaseFile(path, MANIFEST);
		this.#manifests = manifests;
	}

	/** Whether plugin `name`'s files are fingerprinted: all but an installed root's (D26: never watched). */
	#fingerprinted(name: string): boolean {
		const plugin = this.#discovery.plugins.find((each) => each.name === name);
		return plugin === undefined || !ignored(plugin.root);
	}

	/**
	 * A build starts: from now until it ends (`built`), the changes of plugin files are kept, so that a file it reads
	 * for the first time and that changes before it registers what it read still dirties it. Returns its start.
	 */
	building(): number {
		// Generations only increase: the starts stay sorted.
		this.#starts.push(this.#generation);
		return this.#generation;
	}

	/**
	 * The build that started at `since` ended with `built` (`undefined`: it threw, or a newer build of its facet
	 * started, or its plugin was forgotten): a script's files (inputs and copies) replace its facet's, and a change of
	 * one of its files since it started dirties its plugin at that change's generation; a failed build keeps the last
	 * successful one's record and marks its plugin dirty. The changes no build under way can still need go.
	 */
	built(built: BuiltFacet | undefined, since: number): void {
		this.#starts.splice(this.#starts.indexOf(since), 1);
		// A build ending after the close (its apply abandoned) leaves nothing: no marks, no readers held.
		if (this.#closed) return;
		// A failed build holds a retry mark until an apply ships a successful one, also a new plugin's first (D122).
		if (built?.kind === "failed") {
			this.#dirty.set(built.plugin, this.#generation++);
			this.#changed();
		}
		if (built?.kind === "script") {
			const files = this.#record(built);
			let changed = false;
			for (const change of this.#pending) {
				const { generation } = change;
				if (generation < since || !touches(change, files)) continue;
				if ((this.#dirty.get(built.plugin) ?? 0) < generation) this.#dirty.set(built.plugin, generation);
				changed = true;
			}
			if (changed) this.#changed();
		}
		// What no build under way can still need goes: the changes before the oldest one's start.
		const oldest = this.#starts[0] ?? this.#generation;
		let kept = 0;
		while (kept < this.#pending.length && this.#pending[kept]!.generation < oldest) kept++;
		this.#pending.splice(0, kept);
	}

	/**
	 * Records the files script `built` used (replacing its facet's record), the facet held as the reader of each with
	 * the hash of the bytes it read; returns them.
	 */
	#record(built: Extract<BuiltFacet, { readonly kind: "script" }>): ReadonlySet<string> {
		const key = facetKey(built.plugin, built.facet);
		const hashes = new Map(built.inputs.map(({ file, hash }) => [file, hash]));
		const files = new Set([...hashes.keys(), ...built.copied]);
		const before = this.#used.get(key)?.files;
		// The facet is the reader of its files, each with the hash its build read: a file the last build read too takes
		// the new hash; one only the last read is let go. An installed root's plugin is never fingerprinted (D26): a file
		// it shares with another reader is tracked for that one.
		if (this.#fingerprinted(built.plugin))
			for (const file of files) this.#pluginSeen.holdFile(file, key, hashes.get(file));
		for (const file of before ?? []) if (!files.has(file)) this.#pluginSeen.releaseFile(file, key);
		this.#used.set(key, { plugin: built.plugin, files });
		return files;
	}

	/**
	 * After a discovery, marks dirty and returns the plugins whose last successful build copied a file of a plugin
	 * directory `before` had and `now` has not (a contract copied by relative path, its plugin gone): their code is no
	 * longer the app's. A single-file plugin has no directory of its own.
	 */
	markReaders(before: Iterable<Plugin>, now: readonly Plugin[]): string[] {
		const dirs = new Set(now.map(directoryOf));
		const gone: string[] = [];
		for (const plugin of before) {
			const dir = directoryOf(plugin);
			if (dir !== undefined && !dirs.has(dir)) gone.push(dir);
		}
		if (gone.length === 0) return [];
		// Only when a plugin directory went: a walk of what every facet read.
		const readers = new Set<string>();
		for (const { plugin, files } of this.#used.values()) {
			// A plugin already marked by one of its facets needs no walk of its others.
			if (!readers.has(plugin) && readsIn(files, gone)) readers.add(plugin);
		}
		if (readers.size > 0) {
			const generation = this.#generation++;
			for (const name of readers) this.#dirty.set(name, generation);
			this.#changed();
		}
		return [...readers].sort();
	}

	/** Gives each of `names` a retry mark unless it has one already (a newer mark is kept). */
	retry(names: readonly string[]): void {
		let changed = false;
		for (const name of names) {
			if (this.#dirty.has(name)) continue;
			this.#dirty.set(name, this.#generation++);
			changed = true;
		}
		if (changed) this.#changed();
	}

	/** The marks a build of `names` starts from: each one's latest change. */
	snapshot(names: Iterable<string>): MarkSnapshot {
		const plugins = new Map<string, number>();
		for (const name of names) plugins.set(name, this.#dirty.get(name) ?? 0);
		return { plugins };
	}

	/** `names` were applied everywhere: their marks clear unless a change came after `snapshot`. */
	applied(names: Iterable<string>, snapshot: MarkSnapshot): void {
		for (const name of names) {
			const latest = this.#dirty.get(name);
			if (latest !== undefined && latest <= (snapshot.plugins.get(name) ?? 0)) this.#dirty.delete(name);
		}
		this.#changed();
	}

	/** Plugin `name`'s dependencies were installed: its install mark clears and it is dirty (its packages changed). */
	installed(name: string): void {
		this.#install.delete(name);
		this.#dirty.set(name, this.#generation++);
		this.#changed();
	}

	/** Plugins were installed into a root: discovery runs at the next build (without waiting for the watch's events). */
	added(): void {
		this.#set = this.#generation++;
		this.#changed();
	}

	/**
	 * Adds the record of a running base artifact (a base bundle's `inputs`): `base` is set while one of its files differs
	 * from it. Each file's directory is watched alone (not its tree), then every file is compared once (an edit since the
	 * build has no later event); files under ignored directories are skipped. Settles once those first comparisons did:
	 * `base` then knows the record.
	 */
	recordBase(inputs: BaseInputs): Promise<void> {
		// A record arriving after the close (a scan that ended late) watches nothing.
		if (this.#closed) return Promise.resolve();
		const record = new Map<string, string>();
		for (const [file, hash] of inputs) {
			const path = real(file);
			if (!ignored(path)) record.set(path, hash);
		}
		for (const path of record.keys()) this.#locate(dirname(path));
		this.#records.push(record);
		for (const path of record.keys()) this.#recorded.add(path);
		// Its files' unread ones are reported together, as a sweep's are.
		return this.#compareAll([...record.keys()], this.#closingContext).then(({ paths, error }) =>
			this.#report(paths, error),
		);
	}

	/**
	 * The base files that differ now (changed or gone) and the source files new in a base directory, in order, after a
	 * sweep of the base paths (`sweepBase`: every save completed before the call counts) and the comparisons it and
	 * events started. Rejects at `context`'s abort; a closed watcher answers what it knew at its close, reading nothing.
	 */
	async changedBase(context: Context): Promise<readonly string[]> {
		context.abortSignal?.throwIfAborted();
		if (this.#closed) return this.#known();
		await this.sweepBase(context);
		return awaitWithContext(this.changedBaseNow(), context);
	}

	/**
	 * The base files `changedBase` names, once the comparisons under way ended (or the watcher closed), without a sweep:
	 * for an apply whose own sweep came first (`Plugins.apply`).
	 */
	async changedBaseNow(): Promise<readonly string[]> {
		if (this.#comparing.size > 0) {
			// Its wait on the close goes when the comparisons end: nothing stays registered per answer.
			await awaitWithContext(Promise.all(this.#comparing.values()), this.#closingContext).catch(() => {});
		}
		return this.#known();
	}

	/**
	 * Reads every path it tracks (the recorded base files, the files builds used, the plugins' `package.json`) and
	 * lists every tracked directory, and marks what changed as the event would have: an apply's first step, so it sees
	 * every save completed before it whether or not its event was delivered. Rejects at `context`'s abort or the close,
	 * reads still waiting dropped, nothing marked (a base comparison a finished read settled stands).
	 */
	async sweep(context: Context): Promise<void> {
		await this.#sweep([this.#baseSeen, this.#pluginSeen], withAbortSignal(this.#closing.signal, context));
	}

	/** `sweep` over the base paths only (`changedBase`): the recorded base files and the base directories. */
	async sweepBase(context: Context): Promise<void> {
		await this.#sweep([this.#baseSeen], withAbortSignal(this.#closing.signal, context));
	}

	/**
	 * Sweeps the base files and what `seen` tracks, one read per path. First every file `seen` holds but the recorded
	 * base files is read and every directory listed; then, through their comparisons (in order with the ones events
	 * start), the recorded base files, the ones left unverified, and the base files the listings' changes concern (an
	 * entry that came or went, a directory replaced, as their events would). Then marks, as the events would have: the
	 * listings' changes as events in their directories; a file whose bytes are not what one of its plugin readers got
	 * (a recorded one checked with its comparison's read), as a change of it (a save of the same bytes marks nothing);
	 * and commits the listings. What a read found no descriptor for changes nothing (read again next time) and the sweep
	 * reports it, once. Nothing is marked once closed or aborted (a comparison a finished read settled stands).
	 */
	async #sweep(seen: readonly Fingerprints[], context: Context): Promise<void> {
		const recorded = this.#recorded;
		const looks = await Promise.all(
			seen.map((each) => each.look(this.#reads, (path) => recorded.has(path), context)),
		);
		const changedIn = new Set<string>();
		for (const look of looks) {
			for (const path of look.replaced) changedIn.add(path);
			for (const { path, entries } of look.directories) for (const name of entries) changedIn.add(join(path, name));
		}
		const compares = new Set([...recorded, ...this.#unverified]);
		for (const path of changedIn)
			if (!ignored(path) && this.#isBase(path)) for (const file of this.#baseFilesAt(path)) compares.add(file);
		const base = [...compares];
		const compared = await awaitWithContext(Promise.all(base.map((path) => this.#compare(path, context))), context);
		context.abortSignal?.throwIfAborted();
		if (this.#closed) return;
		const unknown = new Set(looks.flatMap(({ unlisted }) => unlisted));
		let failure = looks.find(({ unlisted }) => unlisted.length > 0)?.error;
		const marked: string[] = [];
		const check = (path: string, read: ContentRead | undefined, hashes: readonly (string | undefined)[]) => {
			if (read?.kind === "unknown") {
				unknown.add(path);
				failure = read.error;
			} else if (read !== undefined && hashes.length > 0 && differs(read, hashes)) marked.push(path);
		};
		for (const look of looks) for (const { path, hashes, read } of look.files) check(path, read, hashes);
		for (const [index, path] of base.entries()) {
			const hashes = looks.flatMap(({ elsewhere }) => elsewhere.get(path) ?? []);
			check(path, compared[index], hashes);
		}
		for (const path of changedIn) {
			this.#retrack(path);
			this.#markPlugins(path);
		}
		for (const path of marked) if (!changedIn.has(path)) this.#markPlugins(path);
		for (const look of looks) look.commit();
		this.#report(unknown, failure);
	}

	/** Compares `paths` (base files) at once, in order with other comparisons of each; the paths left unread. */
	async #compareAll(paths: readonly string[], context: Context): Promise<{ paths: string[]; error: unknown }> {
		const reads = await Promise.all(paths.map((path) => this.#compare(path, context)));
		const unread: string[] = [];
		let error: unknown;
		for (const [index, read] of reads.entries()) {
			if (read?.kind !== "unknown") continue;
			unread.push(paths[index]!);
			error = read.error;
		}
		return { paths: unread, error };
	}

	/** Reports `unread` paths (no descriptor to read them), once, unless there are none or the watcher closed. */
	#report(unread: Iterable<string>, error: unknown): void {
		const paths = [...unread].sort();
		if (paths.length > 0 && !this.#closed) this.#options.compareFailed(paths, error);
	}

	/**
	 * Marks what a change of the file or directory at `path` (absolute) asks for: base code is compared, and a plugin
	 * it is in or a facet used is dirty (a file a base read and a plugin uses marks both).
	 */
	mark(path: string): void {
		if (ignored(path)) return;
		if (this.#isBase(path)) this.#compareAt(path);
		this.#markPlugins(path);
	}

	/** Marks what a change at `path` asks of the plugins (`#markPlugin`), unless it lies under an ignored directory. */
	#markPlugins(path: string): void {
		if (!ignored(path) && this.#markPlugin(path, this.#generation++)) this.#changed();
	}

	/**
	 * Stops watching; a sweep and a wait for comparisons under way end, what comparisons read later is dropped, and the
	 * tracked paths go (a closed watcher answers what it knew).
	 */
	close(): void {
		this.#closed = true;
		this.#closing.abort(new Error("plugins: the watcher closed"));
		this.#stopWatching();
		this.#identities.clear();
		this.#trees.clear();
		this.#tracked.clear();
		this.#baseSeen.clear();
		this.#pluginSeen.clear();
		this.#recorded.clear();
		this.#unverified.clear();
		this.#records.length = 0;
	}

	/** The base files that set `base` now, in order. */
	#known(): readonly string[] {
		return [...new Set([...this.#differing, ...this.#added])].sort();
	}

	/** How many paths a sweep reads: every recorded base file, file a reader holds and directory it tracks. */
	get tracked(): number {
		return this.#recorded.size + this.#baseSeen.size + this.#pluginSeen.size;
	}

	/** Closes every `fs.watch` (the close, or watching failed: the sweeps still see changes). */
	#stopWatching(): void {
		for (const watcher of [...this.#watchers.values(), ...this.#baseWatchers.values()]) watcher.close();
		this.#watchers.clear();
		this.#baseWatchers.clear();
	}

	/**
	 * Records the server's own base code `base` (files and the source files of directories), after their watches: the
	 * bytes Node loaded, as far as a read now can tell (an edit between Node's load and this read is not seen).
	 */
	#recordOwn(base: readonly string[]): BaseInputs {
		const files = base.flatMap((path) => (this.#baseDirs.includes(path) ? sourceFiles(path) : [path]));
		for (const dir of this.#baseDirs) this.#locate(dir);
		for (const file of files) this.#locate(dirname(file));
		const record = new Map<string, string>();
		for (const file of files) {
			const hash = hashNow(file);
			if (hash !== undefined) record.set(file, hash);
		}
		this.#records.push(record);
		for (const path of record.keys()) this.#recorded.add(path);
		return record;
	}

	/** Whether a change at `path` concerns base code: a recorded file, or anything in a base directory. */
	#isBase(path: string): boolean {
		if (this.#recorded.has(path) || this.#inBaseDir(path)) return true;
		for (const file of this.#recorded) if (inside(path, file)) return true;
		return false;
	}

	/** Whether `path` is a base directory or in one. */
	#inBaseDir(path: string): boolean {
		return this.#baseDirs.some((dir) => dir === path || inside(dir, path));
	}

	/** Compares the base files at or under `path` again (`#baseFilesAt`); an event's unread paths reported together. */
	#compareAt(path: string): void {
		void this.#compareAll([...this.#baseFilesAt(path)], this.#closingContext).then(({ paths: unread, error }) =>
			this.#report(unread, error),
		);
	}

	/**
	 * The base files a change at `path` concerns: the recorded, added and unverified ones at or under it, and the source
	 * files now in the base directories there (a directory added, removed or moved names only itself).
	 */
	#baseFilesAt(path: string): ReadonlySet<string> {
		const paths = new Set<string>();
		if (this.#recorded.has(path) || this.#added.has(path) || this.#unverified.has(path)) paths.add(path);
		else {
			for (const file of [...this.#recorded, ...this.#added, ...this.#unverified])
				if (inside(path, file)) paths.add(file);
			for (const dir of this.#baseDirs) {
				const scanned = dir === path || inside(path, dir) ? dir : inside(dir, path) ? path : undefined;
				if (scanned !== undefined) for (const file of sourceFiles(scanned)) paths.add(file);
			}
		}
		return paths;
	}

	/**
	 * Compares the base file at `path` once its comparisons under way are done (reads of one path run in order), within
	 * `context`; what the read gave (`undefined`: the context ended first, nothing changed).
	 */
	#compare(path: string, context: Context): Promise<ContentRead | undefined> {
		const next = (this.#comparing.get(path) ?? Promise.resolve()).then(() => this.#compareNow(path, context));
		this.#comparing.set(path, next);
		void next.then(() => {
			if (this.#comparing.get(path) === next) this.#comparing.delete(path);
		});
		return next;
	}

	/**
	 * Reads the file at `path`: it differs while any record has other bytes for it (or it is gone); it is new while it is
	 * a source file in a base directory the start's inventory lacks, whatever other records name it (a page's base
	 * reading it does not make it the server's).
	 */
	async #compareNow(path: string, context: Context): Promise<ContentRead | undefined> {
		const content = await this.#reads.read(path, context);
		// Ended with its context: nothing changes.
		if (content === undefined || this.#closed) return content;
		// No descriptor to read it with: its marks stay as they are, read again by every sweep (the caller reports it).
		if (content.kind === "unknown") {
			this.#unverified.add(path);
			return content;
		}
		this.#unverified.delete(path);
		const hash = content.kind === "bytes" ? content.hash : content.kind === "gone" ? undefined : NOT_A_FILE;
		const differs = this.#records.some((record) => {
			const recorded = record.get(path);
			return recorded !== undefined && recorded !== hash;
		});
		const added =
			hash !== undefined && !this.#own.has(path) && this.#inBaseDir(path) && SOURCE_EXTENSIONS.has(extname(path));
		const differing = toggle(this.#differing, path, differs);
		if (toggle(this.#added, path, added) || differing) this.#changed();
		return content;
	}

	/**
	 * A change under a root, at `generation`: in a plugin's directory, it dirties that plugin (and asks for an install
	 * and a new reading of its metadata for its `package.json`, for discovery for a facet file at its top); a single-file
	 * plugin's file dirties it (and asks for discovery when it is gone); elsewhere under a root (a directory or a
	 * single-file plugin's file added or removed, a directory that is no plugin yet), discovery; every plugin whose
	 * facets read the file is dirty too. Whether it marked anything.
	 */
	#markPlugin(path: string, generation: number): boolean {
		let marked = true;
		const plugin = this.#discovery.plugins.find((each) => owns(each, path));
		if (plugin === undefined) {
			// A root itself (made again) or anything under one.
			if (this.#roots.some((root) => root === path || inside(root, path))) this.#set = generation;
			else marked = false;
		} else if (plugin.layout === "file") {
			if (!existsSync(path)) this.#set = generation;
			this.#dirty.set(plugin.name, generation);
		} else if (path === join(plugin.dir, "package.json")) {
			this.#install.add(plugin.name);
			this.#manifest = generation;
		} else {
			if (path === plugin.dir || (dirname(path) === plugin.dir && this.#isFacetFile(basename(path)))) {
				this.#set = generation;
			}
			this.#dirty.set(plugin.name, generation);
		}
		for (const { plugin: user, files } of this.#used.values()) {
			if (!files.has(path)) continue;
			this.#dirty.set(user, generation);
			marked = true;
		}
		if (this.#starts.length > 0) this.#pending.push({ kind: "file", path, generation });
		return marked;
	}

	/** Drops facet `key`'s record of what it used; its files' fingerprints are let go. */
	#forget(key: string): void {
		const used = this.#used.get(key);
		if (used === undefined) return;
		this.#used.delete(key);
		for (const file of used.files) this.#pluginSeen.releaseFile(file, key);
	}

	/** Whether `file` (at a plugin's top) is named as a facet file of one of the app's kinds. */
	#isFacetFile(file: string): boolean {
		return this.#options.kinds.some((kind) => FACET_EXTENSIONS.some((extension) => file === `${kind}${extension}`));
	}

	/**
	 * Adds `dir` to where base code lives (a base directory, or one holding recorded files outside them): it and its
	 * ancestors are watched. A directory inside a base directory is its tree's.
	 */
	#locate(dir: string): void {
		if (this.#locations.has(dir) || (this.#inBaseDir(dir) && !this.#baseDirs.includes(dir))) return;
		this.#locations.add(dir);
		for (let each = dir; ; each = dirname(each)) {
			this.#anchored.add(each);
			if (each === dirname(each)) break;
		}
		this.#watchLocation(dir);
	}

	/**
	 * Watches location `dir`'s existing ancestors alone, then `dir` itself: as a tree for a base directory, alone for
	 * one holding recorded files. A part that does not exist is skipped: its parent's watch reports its arrival.
	 */
	#watchLocation(dir: string): void {
		const ancestors: string[] = [];
		for (let each = dirname(dir); ; each = dirname(each)) {
			ancestors.unshift(each);
			if (each === dirname(each)) break;
		}
		for (const ancestor of ancestors) this.#watchAlone(ancestor);
		if (this.#baseDirs.includes(dir)) this.#watchDirs(dir);
		else this.#watchAlone(dir);
	}

	/**
	 * Watches directory `dir` alone (once) for base code: a recorded (or differing) file there is compared; an entry on the
	 * way to a location created, removed, moved or replaced (another identity: not an attribute change) renews the
	 * watches under it. A directory that does not exist or cannot be watched (an ancestor without access) is skipped.
	 */
	#watchAlone(dir: string): void {
		if (this.#baseWatchers.has(dir) || this.#reported) return;
		let watcher: FSWatcher;
		try {
			watcher = watch(dir, (event, file) => {
				if (file === null) return;
				const path = join(dir, file);
				if (this.#recorded.has(path)) this.mark(path);
				else if (event === "rename" && this.#anchored.has(path) && this.#replaced(path))
					this.#renamedOnTheWay(path);
			});
		} catch (error) {
			const code = (error as NodeJS.ErrnoException).code;
			if (code !== "ENOENT" && code !== "EACCES" && code !== "EPERM") this.#failed(error);
			return;
		}
		watcher.on("error", (error) => this.#failed(error));
		this.#baseWatchers.set(dir, watcher);
		this.#identities.set(dir, identityOf(dir));
	}

	/** Whether the directory at `path` is not the one watched there (created, removed, or another one now). */
	#replaced(path: string): boolean {
		return identityOf(path) !== this.#identities.get(path);
	}

	/**
	 * Renews the watches under `path`, renamed on the way to base code, once the events of this task are in: a burst
	 * renews each subtree once (the outermost renamed path covers those under it).
	 */
	#renamedOnTheWay(path: string): void {
		this.#renamed.add(path);
		if (this.#renewing) return;
		this.#renewing = true;
		setImmediate(() => {
			this.#renewing = false;
			const renamed = [...this.#renamed];
			this.#renamed.clear();
			if (this.#closed || this.#reported) return;
			for (const each of renamed) if (!renamed.some((other) => inside(other, each))) this.#reconcile(each);
		});
	}

	/**
	 * The directory at `path`, on the way to base code, was created, removed, moved or replaced (its watches may be dead,
	 * its inode reused: renewed whatever they are): every base watch at or under it starts again where the paths now are,
	 * and the base files there are compared.
	 */
	#reconcile(path: string): void {
		for (const [dir, watcher] of this.#baseWatchers) {
			if (dir !== path && !inside(path, dir)) continue;
			watcher.close();
			this.#baseWatchers.delete(dir);
			this.#identities.delete(dir);
		}
		for (const dir of this.#baseDirs) if (dir === path || inside(path, dir)) this.#unwatchDirs(dir);
		for (const dir of this.#locations) if (dir === path || inside(path, dir)) this.#watchLocation(dir);
		this.#compareAt(path);
	}

	/** Watches the tree at `dir` (once): it and every directory under it but ignored ones; a missing one is skipped. */
	#watchTree(dir: string): void {
		if (this.#trees.has(dir)) return;
		this.#trees.add(dir);
		this.#watchDirs(dir);
		// The tree's own directory stays tracked while it is missing (a second hold, its listing the one just taken): a
		// sweep sees it come (back).
		this.#seenOf(dir).holdDirectory(dir);
	}

	/** Stops watching the tree at `dir`. */
	#unwatchTree(dir: string): void {
		this.#trees.delete(dir);
		this.#unwatchDirs(dir);
		this.#seenOf(dir).releaseDirectory(dir);
	}

	/**
	 * Tracks `dir` and, walking down, every directory under it but ignored ones (each not tracked yet): each watched
	 * (unless watching failed) and fingerprinted with its entries (the sweep's view, whether or not events come).
	 */
	#watchDirs(dir: string): void {
		if (this.#tracked.has(dir) || this.#closed) return;
		this.#watchDir(dir);
		let entries: Dirent[];
		try {
			entries = readdirSync(dir, { withFileTypes: true });
		} catch {
			// Missing or removed meanwhile: its parent's event or fingerprint says so.
			this.#watchers.get(dir)?.close();
			this.#watchers.delete(dir);
			return;
		}
		this.#tracked.add(dir);
		this.#identities.set(dir, identityOf(dir));
		// Listed once: the sweep's view of its entries is this listing.
		this.#seenOf(dir).holdDirectory(dir, { ino: inodeOf(dir), read: entries });
		for (const entry of entries) {
			if (entry.isDirectory() && !IGNORED.has(entry.name)) this.#watchDirs(join(dir, entry.name));
		}
	}

	/** Watches tree directory `dir` (once, unless watching failed); a failure other than a missing one is reported. */
	#watchDir(dir: string): void {
		if (this.#watchers.has(dir) || this.#reported) return;
		let watcher: FSWatcher;
		try {
			watcher = watch(dir, (_event, file) => {
				if (file !== null) this.#changedIn(join(dir, file));
			});
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code !== "ENOENT") this.#failed(error);
			return;
		}
		watcher.on("error", (error) => this.#failed(error));
		this.#watchers.set(dir, watcher);
	}

	/** The fingerprints a tree directory belongs to: the base paths' inside a base directory, else the plugin paths'. */
	#seenOf(dir: string): Fingerprints {
		return this.#inBaseDir(dir) ? this.#baseSeen : this.#pluginSeen;
	}

	/**
	 * An event for `path` in a watched directory: a directory gets its watches (renewed when it is another directory than
	 * the one watched: removed and made again, its old watches dead, its inode possibly reused), a removed one loses
	 * them; marked.
	 */
	#changedIn(path: string): void {
		this.#retrack(path);
		this.mark(path);
	}

	/**
	 * The tracking of `path` after a change there: a directory gets its watches (renewed when it is another directory
	 * than the one watched), a removed one loses them; what was used beneath one removed or replaced is marked.
	 */
	#retrack(path: string): void {
		const name = basename(path);
		if (!IGNORED.has(name)) {
			if (isDirectory(path)) {
				if (this.#tracked.has(path) && this.#replaced(path)) {
					this.#unwatchDirs(path);
					this.#markBeneath(path);
				}
				this.#watchDirs(path);
			} else if (this.#tracked.has(path)) {
				this.#unwatchDirs(path);
				this.#markBeneath(path);
			}
		}
	}

	/**
	 * The watched directory at `path` was removed or replaced (moved aside, another moved in): every file beneath it
	 * may be another now, so every facet that used one is dirty, and so is a build under way that will say it did. Only
	 * for a directory's own event: an ordinary file write matches its path alone.
	 */
	#markBeneath(path: string): void {
		if (ignored(path)) return;
		const generation = this.#generation++;
		const change: Change = { kind: "beneath", path, generation };
		for (const { plugin, files } of this.#used.values())
			if (touches(change, files)) this.#dirty.set(plugin, generation);
		if (this.#starts.length > 0) this.#pending.push(change);
		this.#changed();
	}

	/**
	 * Stops tracking `dir` and the directories under it (it was removed, or its tree is not watched any more): their
	 * watches close, their fingerprints go.
	 */
	#unwatchDirs(dir: string): void {
		for (const tracked of this.#tracked) {
			if (tracked !== dir && !inside(dir, tracked)) continue;
			this.#watchers.get(tracked)?.close();
			this.#watchers.delete(tracked);
			this.#identities.delete(tracked);
			this.#seenOf(tracked).releaseDirectory(tracked);
			this.#tracked.delete(tracked);
		}
	}

	/**
	 * Watching failed: reported once; every watch stops, and changes are seen by the sweeps alone (an apply still finds
	 * every save before it).
	 */
	#failed(error: unknown): void {
		this.#stopWatching();
		if (this.#reported) return;
		this.#reported = true;
		this.#options.failed(error);
	}

	/** The marks changed: one publication per microtask turn while someone watches or derives from them. */
	#changed(): void {
		this.#value = undefined;
		if (this.#scheduled || (!this.watched && this.dependents.size === 0)) return;
		this.#scheduled = true;
		queueMicrotask(() => {
			this.#scheduled = false;
			this.batch.within(() => this.changed(), BACKGROUND_CONTEXT);
		});
	}
}

/** A change of a plugin file at `path`, or of everything beneath the directory at `path`, at `generation`. */
type Change = { readonly kind: "file" | "beneath"; readonly path: string; readonly generation: number };

/** Whether `change` concerns one of `files`. */
function touches(change: Change, files: ReadonlySet<string>): boolean {
	return change.kind === "file" ? files.has(change.path) : readsIn(files, [change.path]);
}

/** Whether one of `files` lies in one of `dirs`. */
function readsIn(files: ReadonlySet<string>, dirs: readonly string[]): boolean {
	for (const file of files) for (const dir of dirs) if (inside(dir, file)) return true;
	return false;
}

/** The directory of `plugin` when it is a directory plugin; `undefined` for a single-file plugin. */
function directoryOf(plugin: Plugin): string | undefined {
	return plugin.layout === "directory" ? plugin.dir : undefined;
}

/** Puts `path` in `set` or takes it out (`present`): whether that changed `set`. */
function toggle(set: Set<string>, path: string, present: boolean): boolean {
	if (present === set.has(path)) return false;
	if (present) set.add(path);
	else set.delete(path);
	return true;
}

/** Whether `path` is `plugin`'s: in its directory, or one of a single-file plugin's files. */
function owns(plugin: Plugin, path: string): boolean {
	if (plugin.layout === "file") return Object.values(plugin.facets).includes(path);
	return plugin.dir === path || inside(plugin.dir, path);
}

/**
 * Whether `path` is a directory, never following a link (as the scan of a tree does not); one that cannot be read (gone,
 * a link loop, no access) is none: a watch callback must not throw.
 */
function isDirectory(path: string): boolean {
	try {
		return lstatSync(path, { throwIfNoEntry: false })?.isDirectory() === true;
	} catch {
		return false;
	}
}

/** Whether `path` lies under a directory never watched (`node_modules`, `.git`). */
function ignored(path: string): boolean {
	return path.split(sep).some((part) => IGNORED.has(part));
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
 * What a comparison records for something at a base path whose bytes cannot be what ran (a pipe, a socket, a device, a
 * directory, no access): a hash no bytes have, so it differs, and it is there (a new one in a base directory counts).
 */
const NOT_A_FILE = "not a readable regular file";

/**
 * The hash of the bytes of the regular file at `path` now (synchronously), `undefined` when there is none: opened
 * without blocking (a pipe put there does not wait for a writer) and checked to be a regular file on that descriptor.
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

/** Whether `content` is not the bytes one of `hashes` stands for (a reader with no hash known always differs). */
function differs(content: ContentRead, hashes: readonly (string | undefined)[]): boolean {
	return content.kind !== "bytes" || hashes.some((hash) => hash !== content.hash);
}

/** The inode of the directory at `path`, not following a link; -1 when there is none. */
function inodeOf(path: string): number {
	try {
		return lstatSync(path).ino;
	} catch {
		return -1;
	}
}

/** The reader key of a plugin's `package.json` (its discovery). */
const MANIFEST = "manifest";

/**
 * The identity of the directory at `path`: its inode and birth time (an inode is reused at once by a directory made
 * again; its birth time is new), not following a link; `undefined` when there is none.
 */
function identityOf(path: string): string | undefined {
	try {
		const stats = lstatSync(path, { bigint: true });
		return `${stats.ino}:${stats.birthtimeNs}`;
	} catch {
		return undefined;
	}
}

/** `dir` absolute and by its real path; as given (absolute) when it does not exist. */
function real(dir: string): string {
	try {
		return realpathSync(dir);
	} catch {
		return resolve(dir);
	}
}
