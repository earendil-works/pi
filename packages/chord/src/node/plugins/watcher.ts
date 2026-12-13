// The watcher and its marks (slice 7c §5, slice 12 §4): `fs.watch` on every directory of the plugin roots and the app's
// base code, `node_modules` and `.git` never watched (a directory appearing later gets its watch), marks what changed
// and never applies it. A changed file dirties every plugin whose facets used it (read or copied; changes during a
// build are matched against what it then says it used; a directory removed or replaced dirties what was used beneath
// it), whose directory contains it or which is a single-file plugin of it; a changed `package.json` a plugin's
// dependencies come from (or its install top's) asks for that plugin's install (a discovery that finds its bytes
// changed asks for it too); a plugin directory, a facet file or a
// single-file plugin's file added or removed asks for discovery again, after which the builds that copied a file of a
// plugin directory gone are marked (`markReaders`); every build discovers again in full anyway (D191: whatever
// discovery would find, a build finds). Base code is compared, not latched: `base` (the app restarts its hosts) names
// exactly the files that differ from what a running base artifact read (its bytes' hash: the server's own code hashed
// at start, each base bundle's record), are gone, or are source files new in a base directory (ones the start's
// inventory lacks); checked once when its watch starts and again at each event and sweep, the reads of one path in
// order; following the marks reads nothing (ERNDL-1315), and `changedBase` answers the same files after a sweep of its
// own. A file a base read and a plugin uses marks both. The marks are a JSON watchable; each plugin mark
// records the generation of its latest change (generations only increase), so a change during a build keeps its mark,
// however late an older build's rollout clears. A root the app marks `installed` (shipped with it, changed only by an
// upgrade, which restarts; D26, D210), and a plugin it links to, are never watched. Events are not relied on alone: an
// apply first sweeps what it tracks (`sweep`): it reads every tracked file and compares its bytes with each reader's
// hash (`fingerprints.ts`: a build's, a record's), lists every tracked directory, and marks what changed as its event
// would have, so it sees every save completed before it, also one whose event is not delivered yet or was lost (no
// timestamps); a directory new to it is tracked with the listing that named its files to compare. Nothing under
// `node_modules` or `.git` is tracked or read. An event says only that something about an entry changed, and Windows
// reports a read as one (it updates the file's last access time), so an event that changed no plugin's code marks
// nothing: a directory still the one tracked there changed only its attributes (its entries' changes are events of its
// own watch), a file every plugin reader read with the bytes it holds now changed none of them (`#markIfChanged`: its
// size and modification time tell first, then its bytes, as the sweep compares them), and a file no build read is no
// code of a plugin that has builds (`#outsideBuilds`).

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
	statSync,
	type WatchEventType,
	watch,
} from "node:fs";
import { basename, dirname, extname, join, resolve, sep } from "node:path";
import { awaitWithContext, BACKGROUND_CONTEXT, type Context, withAbortSignal } from "../../context/index.ts";
import type { JsonValue } from "../../json.ts";
import { type Batch, Source } from "../../state/internal.ts";
import { type BaseInputs, contentHash } from "./base-inputs.ts";
import type { BuiltFacet } from "./build.ts";
import { type ContentRead, ContentReads, entriesNow, identityOf, outOfDescriptors } from "./content-reads.ts";
import {
	type Discovery,
	FACET_EXTENSIONS,
	facetKey,
	facetKeys,
	inside,
	installedRoot,
	type Plugin,
	type PluginRoot,
	SOURCE_FOLDER,
	samePlugin,
} from "./discover.ts";
import { type DirectoryState, Fingerprints, type Listed, type Look, listedWithout, UNLISTED } from "./fingerprints.ts";

/**
 * The marks: plugins to rebuild, plugins to install, whether to discover again, and the base files changed since the
 * start (restart needed), in order: empty when none.
 */
export type PluginsState = {
	readonly dirty: readonly string[];
	readonly install: readonly string[];
	readonly set: boolean;
	readonly base: readonly string[];
};

/**
 * Why a plugin asks for an install: an event at a `package.json` it installs from (at `generation`), or a discovery
 * that found other bytes than are installed.
 */
type InstallMark = { readonly kind: "event"; readonly generation: number } | { readonly kind: "bytes" };

/** The generation of each dirty plugin's latest change when a build started: what its rollout may clear. */
export type MarkSnapshot = { readonly plugins: ReadonlyMap<string, number> };

/**
 * When a discovery started: the latest change of the plugin set, and the generation the next change gets (a mark older
 * than it was seen by that discovery's reads).
 */
export type DiscoverySnapshot = { readonly set: number; readonly generation: number };

/** What the watcher watches and how it reports: the roots, the base code, the facet kinds, a failure to watch. */
export type WatcherOptions = {
	/** The plugin roots: watched but those marked `installed` (D26, D210). */
	readonly roots: readonly PluginRoot[];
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

/** The files of a base directory that are code: one added there is named in `base` (a swap file or a note is not). */
const SOURCE_EXTENSIONS = new Set([".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs", ".json", ".css"]);

/** The files an installed root's plugin's facet holds for the sweeps: none (D26). */
const NOTHING_HELD: ReadonlySet<string> = new Set();

/**
 * The watcher and the marks (`state`), a JSON watchable published at most once per microtask turn with changes. It
 * marks for the plugins of the last discovery (`know`) and the files their last builds read (`used`).
 */
export class PluginWatcher extends Source {
	readonly #options: WatcherOptions;
	readonly #roots: readonly string[];
	/** The real paths of the roots marked `installed`: their plugins are never watched or fingerprinted. */
	readonly #installedRoots: ReadonlySet<string>;
	/** The base directories (watched as trees): a source file new in one is named in `base`. */
	readonly #baseDirs: readonly string[];
	/** What each running base artifact read: each file's bytes' hash, by real path (the server's own first). */
	readonly #records: BaseInputs[] = [];
	/** The server's own record: `base`'s files and the source files of its directories at start (their inventory). */
	readonly #own: BaseInputs;
	/** Every file a record names. */
	readonly #recorded = new Set<string>();
	/** The recorded files that differ now (changed or gone): named in `base`. */
	readonly #differing = new Set<string>();
	/** The source files new in a base directory (not in the start's inventory): named in `base`. */
	readonly #added = new Set<string>();
	/**
	 * `#differing` and `#added` in order, each file once: the marks' `base` and `changedBase`'s answer, one array shared
	 * with every reader and never mutated, kept until a comparison makes a file enter or leave it (a change of plugin
	 * marks only, or of why a file is named, keeps it).
	 */
	#base: string[] | undefined;
	/**
	 * The base files whose last comparison found no descriptor to read them: compared again by every sweep until one
	 * answers (a source file new in a base directory has nothing else that brings it back once its listing is taken).
	 */
	readonly #unverified = new Set<string>();
	/** Each path's comparison under way: the next one runs after it (the latest read decides). */
	readonly #comparing = new Map<string, Promise<unknown>>();
	/**
	 * Each plugin file an event's check found with the bytes its readers read, with its size and modification time then
	 * (`stampOf`): the next event finding the same reads nothing. Dropped once a reader takes new bytes or lets it go.
	 */
	readonly #unchanged = new Map<string, string>();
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
	/** The fingerprints of the plugin paths (files builds used, the roots' directories). */
	readonly #pluginSeen = new Fingerprints();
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
	/** Each plugin asking for an install, with the generation of its latest reason. */
	readonly #install = new Map<string, InstallMark>();
	/**
	 * What is installed for each plugin with a package: its package's hash (`PluginPackage.hash`) as found when first
	 * discovered, or as the last install of its top read it.
	 */
	readonly #installed = new Map<string, string>();
	/** The start of the latest discovery that read every root: an install event older than it was seen by it. */
	#covered = 0;
	/** The plugins each `package.json` a plugin's install reads gives dependencies to, by path (its own and its top's). */
	#packageFiles = new Map<string, string[]>();
	/** The latest change of the plugin set since the last discovery (0: none). */
	#set = 0;
	#discovery: Discovery = { plugins: [], problems: [] };
	/** The last discovery's plugins by name. */
	#plugins = new Map<string, Plugin>();
	/** The files each built facet's last successful build used (its inputs and copies), by `facetKey`. */
	readonly #used = new Map<
		string,
		{ readonly plugin: string; readonly files: ReadonlySet<string>; readonly tops: ReadonlySet<string> }
	>();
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
		const paths = options.roots.map((root) => real(typeof root === "string" ? root : root.path));
		this.#roots = paths;
		this.#installedRoots = new Set(paths.filter((_, index) => installedRoot(options.roots[index]!)));
		// Base code under `node_modules` or `.git` is installed or not code: never watched, recorded or read (D26).
		const base = options.base.map(real).filter((path) => !ignored(path));
		this.#baseDirs = base.filter(isDirectory);
		const watched = paths.filter((root) => !this.#installedRoots.has(root) && !ignored(root));
		for (const dir of [...watched, ...this.#baseDirs]) this.#watchTree(dir);
		this.#own = this.#recordOwn(base);
	}

	get value(): JsonValue {
		this.#value ??= {
			dirty: [...this.#dirty.keys()].sort(),
			install: [...this.#install.keys()].sort(),
			set: this.#set > 0,
			base: this.#changedFiles(),
		};
		return this.#value;
	}

	deliver(context: Context): void {
		const value = this.value;
		this.publish(value, [["r", value]], false, context);
	}

	/** Its read limiter: the plugins component's discovery calls take their descriptors from it too (D207). */
	get reads(): ContentReads {
		return this.#reads;
	}

	/** What a discovery that starts now has seen. */
	discoverySnapshot(): DiscoverySnapshot {
		return { set: this.#set, generation: this.#generation };
	}

	/**
	 * The plugins discovery found: marks are for them (the install of a removed one, or of one that is a single file now,
	 * clears); the changes of the plugin set it had seen (`seen`) clear. A discovery that kept a root's last listing (a
	 * call found no descriptor, D207) verified no change of the set: given `undefined`, the set mark stays until a
	 * discovery reads every root.
	 */
	know(discovery: Discovery, seen: DiscoverySnapshot | undefined): void {
		// A discovery ending after the close (its apply abandoned) leaves nothing: no marks, nothing held.
		if (this.#closed) return;
		// A plugin that builds otherwise now (its files moved, another root wins it: `samePlugin`) is dirty.
		const generation = this.#generation++;
		const previous = this.#plugins;
		const plugins = new Map(discovery.plugins.map((plugin) => [plugin.name, plugin]));
		if (seen !== undefined) this.#covered = seen.generation;
		for (const plugin of discovery.plugins) {
			const before = previous.get(plugin.name);
			if (before !== undefined && !samePlugin(before, plugin)) this.#dirty.set(plugin.name, generation);
			this.#compareInstalled(plugin, before);
		}
		for (const name of this.#installed.keys()) if (!plugins.has(name)) this.#installed.delete(name);
		this.#packageFiles = packageFilesOf(discovery.plugins);
		// A facet no longer discovered (its plugin gone, or only its file): what its builds used no longer dirties anything.
		const facets = facetKeys(discovery);
		for (const key of this.#used.keys()) if (!facets.has(key)) this.#forget(key);
		this.#discovery = discovery;
		this.#plugins = plugins;
		if (seen !== undefined && this.#set === seen.set) this.#set = 0;
		// A removed plugin has nothing to install.
		for (const name of this.#install.keys()) if (!plugins.has(name)) this.#install.delete(name);
		// A plugin's repository linked from outside the roots: a tree of its own (a symlink is not followed).
		const linked = new Set(
			discovery.plugins
				.filter(
					({ repo, root, layout }) =>
						layout === "directory" &&
						!ignored(repo) &&
						!this.#installedRoots.has(root) &&
						!this.#roots.some((each) => each === repo || inside(each, repo)),
				)
				.map(({ repo }) => repo),
		);
		for (const repo of linked) this.#watchTree(repo);
		for (const tree of this.#trees) {
			const kept = this.#roots.includes(tree) || this.#baseDirs.includes(tree) || linked.has(tree);
			if (!kept) this.#unwatchTree(tree);
		}
		this.#changed();
	}

	/**
	 * Compares what plugin `plugin` (as a discovery found it; `before`: as the last one did, none when it is new to the
	 * watcher) installs from with what is installed for it (`#settleInstall`). A plugin first found counts as installed
	 * as it is; one without a package has nothing to install.
	 */
	#compareInstalled(plugin: Plugin, before: Plugin | undefined): void {
		const now = plugin.package?.hash;
		if (now === undefined) {
			this.#installed.delete(plugin.name);
			this.#install.delete(plugin.name);
			return;
		}
		if (before === undefined && !this.#installed.has(plugin.name)) this.#installed.set(plugin.name, now);
		this.#settleInstall(plugin.name, now);
	}

	/**
	 * Plugin `name`'s install mark from what is installed for it and `latest`, the bytes the latest discovery found:
	 * other bytes ask for an install; the same bytes clear the mark, but for an event no discovery has seen yet (one at
	 * or after `#covered`): its edit may not be read.
	 */
	#settleInstall(name: string, latest: string): void {
		const marked = this.#install.get(name);
		if (marked?.kind === "event" && marked.generation >= this.#covered) return;
		if (this.#installed.get(name) !== latest) this.#install.set(name, { kind: "bytes" });
		else this.#install.delete(name);
	}

	/** Whether plugin `name`'s files are fingerprinted: all but an installed root's (D26: never watched). */
	#fingerprinted(name: string): boolean {
		const plugin = this.#plugins.get(name);
		return plugin === undefined || !this.#installedRoots.has(plugin.root);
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
		// The links its imports went through: not read (a sweep sees one retargeted in its directory's listing), but a
		// change at one dirties the facet.
		const resolved = new Set([...files, ...built.links]);
		const before = this.#used.get(key)?.files;
		// The facet is the reader of its files, each with the hash its build read: a file the last build read too takes
		// the new hash; one only the last read is let go. An installed root's plugin is never fingerprinted (D26): a file
		// it shares with another reader is tracked for that one, and what its facet held while another root won the plugin
		// is let go (D207). A file under `node_modules` (a plugin's dependency) is never read by a sweep.
		const held = this.#fingerprinted(built.plugin) ? files : NOTHING_HELD;
		for (const file of held) {
			if (ignored(file)) continue;
			this.#pluginSeen.holdFile(file, key, hashes.get(file));
			this.#unchanged.delete(file);
		}
		for (const file of before ?? []) if (!held.has(file)) this.#releasePluginFile(file, key);
		this.#used.set(key, { plugin: built.plugin, files: resolved, tops: new Set(built.tops) });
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

	/**
	 * The dependencies at install top `top` were installed, reading the `package.json` files of `plugins` (those sharing
	 * that top, as the discovery the install started from found them): each counts as installed as found, and its mark
	 * follows the latest bytes known for it (`#settleInstall`: an edit a later discovery found, or an event none has seen
	 * yet, keeps it). Each is dirty, as is every facet whose last build bundled a package from that top (a file it
	 * copied from another plugin imports one).
	 */
	installed(top: string, plugins: readonly Plugin[]): void {
		const generation = this.#generation++;
		for (const plugin of plugins) {
			const hash = plugin.package?.hash;
			if (hash !== undefined) this.#installed.set(plugin.name, hash);
			const latest = this.#plugins.get(plugin.name)?.package?.hash;
			if (latest !== undefined) this.#settleInstall(plugin.name, latest);
			this.#dirty.set(plugin.name, generation);
		}
		for (const { plugin, tops } of this.#used.values()) if (tops.has(top)) this.#dirty.set(plugin, generation);
		this.#changed();
	}

	/** Plugins were installed into a root: discovery runs at the next build (without waiting for the watch's events). */
	added(): void {
		this.#set = this.#generation++;
		this.#changed();
	}

	/**
	 * Adds the record of a running base artifact (a base bundle's `inputs`): `base` names each of its files that differs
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
	 * sweep of the base paths (`sweepBase`: every save completed before the call counts) and the comparisons it and events
	 * started. Rejects at `context`'s abort, and at the close while its sweep runs; a close after its sweep ends its wait
	 * for the comparisons under way and it answers what the comparisons that finished before the close found (one still
	 * reading is dropped); called once closed, it answers what the watcher knew at its close, reading nothing.
	 */
	async changedBase(context: Context): Promise<readonly string[]> {
		context.abortSignal?.throwIfAborted();
		if (this.#closed) return this.#changedFiles();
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
		return this.#changedFiles();
	}

	/**
	 * Reads every path it tracks (the recorded base files, the files builds used) and lists every tracked directory, and
	 * marks what changed as the event would have: an apply's first step, so it sees every save completed before it
	 * whether or not its event was delivered (what discovery reads, the apply discovers again itself). Rejects at
	 * `context`'s abort or the close, reads still waiting dropped, nothing marked (a base comparison a finished read
	 * settled stands).
	 */
	async sweep(context: Context): Promise<void> {
		await this.#sweep([this.#baseSeen, this.#pluginSeen], withAbortSignal(this.#closing.signal, context));
	}

	/** `sweep` over the base paths only (`changedBase`): the recorded base files and the base directories. */
	async sweepBase(context: Context): Promise<void> {
		await this.#sweep([this.#baseSeen], withAbortSignal(this.#closing.signal, context));
	}

	/**
	 * Sweeps the base files and what `seen` tracks, one read per path (D172, D179). First every file `seen` holds is read
	 * (but the base files: their comparisons read them) and every directory listed, and the directories new to the
	 * watcher are listed too (`#observe`); then, through their comparisons (in order with the ones events start), the
	 * known base files (recorded, added, unverified), the base files plugins read, and those the listings show new or
	 * changed. Then, as the events would have: what was observed is tracked (`#track`), the listings' changes are marked
	 * as events in their directories, a file whose bytes are not what one of its plugin readers got (a base file checked
	 * with its comparison's read) as a change of it (a save of the same bytes marks nothing), and the listings are
	 * committed. What a read or listing found no descriptor for changes nothing (read again next time) and the sweep
	 * reports it, once. Nothing is marked or tracked once closed or aborted (a comparison a finished read settled stands).
	 */
	async #sweep(seen: readonly Fingerprints[], context: Context): Promise<void> {
		// A base file is read by its comparison alone, also when a plugin reads it: the recorded, added and unverified
		// ones, and a source file in a base directory (new there, or a plugin's added since the start).
		const looks = await Promise.all(
			seen.map((each) => each.look(this.#reads, (path) => this.#comparedHere(path), context)),
		);
		const observed = await this.#observe(looks, context);
		// Every base file known (an addition rechecked too: removed again, it is no longer new), every plugin file left to
		// its comparison, and the source files the listings show new in a base directory.
		const compares = new Set([...this.#recorded, ...this.#unverified, ...this.#added]);
		for (const look of looks) for (const path of look.elsewhere.keys()) compares.add(path);
		for (const file of observed.files) if (this.#comparedHere(file)) compares.add(file);
		const base = [...compares];
		const compared = await awaitWithContext(Promise.all(base.map((path) => this.#compare(path, context))), context);
		context.abortSignal?.throwIfAborted();
		if (this.#closed) return;
		const unknown = new Set([...looks.flatMap(({ unlisted }) => unlisted), ...observed.unlisted]);
		let failure = looks.find(({ unlisted }) => unlisted.length > 0)?.error ?? observed.error;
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
		this.#track(observed);
		for (const path of observed.changed) this.#markPlugins(path);
		for (const path of marked) if (!observed.changed.has(path)) this.#markPlugins(path);
		for (const look of looks) look.commit(observed.omitted);
		this.#report(unknown, failure);
	}

	/**
	 * What the looks' directory changes mean, observed without changing anything: the paths changed (as their events
	 * would name them), the directories gone or replaced (`stale`: what was tracked beneath them goes), the directories
	 * new to the watcher with what was seen of them (`adopt`: listed now through the limiter, recursively, so the listing
	 * that names their files is the one they are tracked with), and the files those listings show new. A directory it
	 * could not list for want of descriptors is adopted unlisted (listed again by the next sweep) and reported; one its
	 * parent's listing names but its own listing finds gone (tracked or new) is `omitted`: left out of its parent's
	 * listing, so one made there later is new.
	 */
	async #observe(looks: readonly Look[], context: Context): Promise<Observed> {
		const changes = looks.flatMap(({ directories }) => directories);
		const stale = changes.flatMap((change) =>
			change.kind === "went" || (change.kind === "new" && change.replaced) ? [change.path] : [],
		);
		const beneathStale = (path: string) => stale.some((dir) => inside(dir, path));
		const observed: Observed = {
			changed: new Set(),
			stale,
			adopt: new Map(),
			files: [],
			unlisted: [],
			omitted: new Map(),
			error: undefined,
		};
		// Two observations disagree: the parent's listing names the directory, its own finds it gone.
		const omit = (dir: string) => {
			const names = observed.omitted.get(dirname(dir));
			if (names === undefined) observed.omitted.set(dirname(dir), new Set([basename(dir)]));
			else names.add(basename(dir));
		};
		// Each directory to list once, however many changes name it.
		let next = new Set<string>();
		// The entries `names` of directory `dir` as `listing` shows them, new to the watcher: files to compare, and
		// directories not tracked (or tracked beneath a stale one) to list.
		const take = (dir: string, listing: Listed, names: Iterable<string>) => {
			for (const name of names) {
				const path = join(dir, name);
				if (IGNORED.has(name) || !listing.entries.has(name)) continue;
				if (!listing.directories.has(name)) observed.files.push(path);
				else if (!this.#tracked.has(path) || beneathStale(path)) next.add(path);
			}
		};
		for (const change of changes) {
			// Beneath a directory gone or replaced, the old tracking's changes say nothing: its new contents are listed anew.
			if (beneathStale(change.path)) continue;
			observed.changed.add(change.path);
			if (change.kind === "went") {
				observed.files.push(change.path);
				omit(change.path);
			} else if (change.kind === "entries") {
				for (const name of change.names) observed.changed.add(join(change.path, name));
				take(change.path, change.listing, change.names);
			} else {
				if (change.replaced || !this.#tracked.has(change.path)) observed.adopt.set(change.path, change.listing);
				take(change.path, change.listing, change.listing.entries.keys());
			}
		}
		while (next.size > 0) {
			const dirs = [...next];
			next = new Set();
			const listings = await awaitWithContext(
				Promise.all(dirs.map((dir) => this.#reads.list(dir, context))),
				context,
			);
			context.abortSignal?.throwIfAborted();
			for (const [index, dir] of dirs.entries()) {
				// Defined: a listing answers nothing only once the context ended, which rejected above.
				const listing = listings[index]!;
				if (listing.kind === "gone") {
					omit(dir);
					continue;
				}
				if (listing.kind === "unknown") {
					observed.adopt.set(dir, UNLISTED);
					observed.unlisted.push(dir);
					observed.error = listing.error;
					continue;
				}
				observed.adopt.set(dir, listing);
				take(dir, listing, listing.entries.keys());
			}
		}
		return observed;
	}

	/**
	 * Tracks what a sweep observed, with its marks: a directory gone or replaced stops being tracked, beneath it marked
	 * (as its event would); a directory new to the watcher is watched and tracked as it was seen.
	 */
	#track(observed: Observed): void {
		for (const dir of observed.stale) {
			if (!this.#tracked.has(dir)) continue;
			this.#unwatchDirs(dir);
			this.#markBeneath(dir);
		}
		for (const [dir, seen] of observed.adopt)
			this.#adopt(dir, seen.kind === "listed" ? listedWithout(dir, seen, observed.omitted) : seen);
	}

	/** Watches and tracks directory `dir` of a tree, as `seen` (not tracked yet). */
	#adopt(dir: string, seen: DirectoryState): void {
		if (this.#tracked.has(dir)) return;
		this.#watchDir(dir);
		this.#tracked.add(dir);
		this.#identities.set(dir, seen.kind === "listed" ? seen.identity : undefined);
		this.#seenOf(dir).holdDirectory(dir, seen);
	}

	/**
	 * Whether a sweep reads the file at `path` through its base comparison: a recorded, added or unverified base file, or
	 * a source file in a base directory.
	 */
	#comparedHere(path: string): boolean {
		return (
			this.#recorded.has(path) ||
			this.#added.has(path) ||
			this.#unverified.has(path) ||
			(this.#inBaseDir(path) && SOURCE_EXTENSIONS.has(extname(path)))
		);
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
		this.#unchanged.clear();
		this.#records.length = 0;
	}

	/** The base files `base` names now, in order: the kept list (`#base`), built after a comparison changed it. */
	#changedFiles(): string[] {
		this.#base ??= [...new Set([...this.#differing, ...this.#added])].sort();
		return this.#base;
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
	 * The base files an event at `path` concerns: the recorded, added and unverified ones at or under it, and the source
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
		return this.#inOrder(path, () => this.#compareNow(path, context));
	}

	/**
	 * Runs `step` (a read of `path` and what follows from it) once the steps of `path` under way are done: the reads of
	 * one path run in order, so the latest decides; `changedBaseNow` waits for them.
	 */
	#inOrder<T>(path: string, step: () => Promise<T>): Promise<T> {
		const next = (this.#comparing.get(path) ?? Promise.resolve()).then(step);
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
		// The list changes only when the file enters or leaves it: one in both sets that leaves one of them stays named,
		// and its marks keep their `base` array, unpublished.
		const named = this.#differing.has(path) || this.#added.has(path);
		toggle(this.#differing, path, differs);
		toggle(this.#added, path, added);
		if (named !== (differs || added)) {
			this.#base = undefined;
			this.#changed();
		}
		return content;
	}

	/**
	 * A change under a root, at `generation`: a `package.json` plugins' dependencies come from (or their install top's)
	 * asks for their install; in a plugin's directory, it dirties that plugin (and asks for discovery for a facet file
	 * at its top or in its `src/`); a single-file plugin's file dirties it (and asks for discovery when it is gone);
	 * elsewhere under a root (a directory or a single-file plugin's file added or removed, a directory that is no plugin
	 * yet, a repository's `package.json`), discovery; every plugin whose facets read the file is dirty too. Whether it
	 * marked anything.
	 */
	#markPlugin(path: string, generation: number): boolean {
		let marked = true;
		// Their metadata: every build discovers again.
		const installs = basename(path) === "package.json" ? (this.#packageFiles.get(path) ?? []) : [];
		for (const name of installs) this.#install.set(name, { kind: "event", generation });
		const plugin = this.#discovery.plugins.find((each) => owns(each, path));
		if (plugin === undefined) {
			// A root itself (made again) or anything under one.
			if (this.#roots.some((root) => root === path || inside(root, path))) this.#set = generation;
			else marked = installs.length > 0;
		} else if (plugin.layout === "file") {
			if (!existsSync(path)) this.#set = generation;
			this.#dirty.set(plugin.name, generation);
		} else if (!installs.includes(plugin.name)) {
			const source = join(plugin.dir, SOURCE_FOLDER);
			const top = dirname(path) === plugin.dir || dirname(path) === source;
			if (path === plugin.dir || path === source || (top && this.#isFacetFile(basename(path)))) {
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
		for (const file of used.files) this.#releasePluginFile(file, key);
	}

	/** Lets go of `key`'s hold of plugin file `path`; what an event's check knew of it goes with its last reader. */
	#releasePluginFile(path: string, key: string): void {
		this.#pluginSeen.releaseFile(path, key);
		if (this.#pluginSeen.readerHashes(path) === undefined) this.#unchanged.delete(path);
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
		this.#identities.set(dir, identityAt(dir));
	}

	/** Whether the directory at `path` is not the one watched there (created, removed, or another one now). */
	#replaced(path: string): boolean {
		return identityAt(path) !== this.#identities.get(path);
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
		// The tree's own directory stays tracked while it is missing (a hold of its own, which keeps what another hold
		// saw: a directory tracked by another tree too keeps its listing): a sweep sees it come (back).
		this.#seenOf(dir).anchorDirectory(dir);
	}

	/** Stops watching the tree at `dir`. */
	#unwatchTree(dir: string): void {
		this.#trees.delete(dir);
		this.#unwatchDirs(dir);
		this.#seenOf(dir).releaseDirectory(dir);
	}

	/**
	 * Tracks `dir` and, walking down, every directory under it but ignored ones (each not tracked yet), synchronously (the
	 * start, an event): each watched (unless watching failed) and fingerprinted with its entries as listed here (the
	 * sweep's view, whether or not events come). One it finds no descriptor to list is tracked unlisted: the next sweep
	 * lists it.
	 */
	#watchDirs(dir: string): void {
		if (this.#tracked.has(dir) || this.#closed) return;
		this.#watchDir(dir);
		let entries: Dirent[];
		try {
			entries = readdirSync(dir, { withFileTypes: true });
		} catch (error) {
			if (outOfDescriptors(error)) {
				this.#adopt(dir, UNLISTED);
				return;
			}
			// Missing or removed meanwhile: its parent's event or listing says so.
			this.#watchers.get(dir)?.close();
			this.#watchers.delete(dir);
			return;
		}
		const directories = new Set(entries.filter((entry) => entry.isDirectory()).map(({ name }) => name));
		// Listed once: the sweep's view of its entries is this listing (a directory gone meanwhile has no identity).
		const identity = identityAt(dir) ?? "";
		this.#adopt(dir, { kind: "listed", identity, entries: entriesNow(dir, entries), directories });
		for (const name of directories) if (!IGNORED.has(name)) this.#watchDirs(join(dir, name));
	}

	/** Watches tree directory `dir` (once, unless watching failed); a failure other than a missing one is reported. */
	#watchDir(dir: string): void {
		if (this.#watchers.has(dir) || this.#reported) return;
		let watcher: FSWatcher;
		try {
			watcher = watch(dir, (event, file) => {
				if (file !== null && !this.#ofItself(dir, file)) this.#changedIn(join(dir, file), event);
			});
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code !== "ENOENT") this.#failed(error);
			return;
		}
		watcher.on("error", (error) => this.#failed(error));
		this.#watchers.set(dir, watcher);
	}

	/**
	 * Whether an event naming `file` in watched directory `dir` is of the attributes of `dir` itself, which changed nothing
	 * in it: Linux names a watched directory by its own name in an event of its own. Taken so only while `dir` is still
	 * the directory watched (one removed or replaced is no attribute change) and the watcher knows of nothing by that name
	 * in it (an entry of that name removed meanwhile is left to the sweep, which lists every tracked directory).
	 */
	#ofItself(dir: string, file: string): boolean {
		const path = join(dir, file);
		return (
			file === basename(dir) &&
			!this.#tracked.has(path) &&
			this.#pluginSeen.readerHashes(path) === undefined &&
			!existsSync(path) &&
			!this.#replaced(dir)
		);
	}

	/** The fingerprints a tree directory belongs to: the base paths' inside a base directory, else the plugin paths'. */
	#seenOf(dir: string): Fingerprints {
		return this.#inBaseDir(dir) ? this.#baseSeen : this.#pluginSeen;
	}

	/**
	 * An `event` for `path` in a watched directory: a directory gets its watches (renewed when it is another directory
	 * than the one watched: removed and made again, its old watches dead, its inode possibly reused), a removed one loses
	 * them; marked, unless nothing its plugins' code is changed: a directory still the one tracked there changed only its
	 * attributes, a file plugins read is marked only once its bytes differ from theirs (`#markIfChanged`), and a file no
	 * build read is no code of a plugin that has builds (`#outsideBuilds`). A base file is compared anyway.
	 */
	#changedIn(path: string, event: WatchEventType): void {
		const sameDirectory = this.#tracked.has(path) && isDirectory(path) && !this.#replaced(path);
		this.#retrack(path);
		if (sameDirectory || ignored(path)) return;
		if (this.#isBase(path)) this.#compareAt(path);
		if (this.#pluginSeen.readerHashes(path) !== undefined) void this.#inOrder(path, () => this.#markIfChanged(path));
		else if (event !== "change" || !this.#outsideBuilds(path)) this.#markPlugins(path);
	}

	/**
	 * Whether a `change` of `path`, a file no build read, leaves its plugin's code as it is: the plugin has a record of
	 * its builds, which name every file they read (each an input), so the file is none of theirs. A plugin never built
	 * (or whose every build failed) has no record: any change there may be what it needs. A file added or removed is a
	 * `rename`, and a `package.json` asks for an install whatever the event.
	 */
	#outsideBuilds(path: string): boolean {
		if (basename(path) === "package.json") return false;
		const plugin = this.#discovery.plugins.find((each) => owns(each, path));
		if (plugin === undefined) return false;
		for (const { plugin: built } of this.#used.values()) if (built === plugin.name) return true;
		return false;
	}

	/**
	 * Marks what a change of plugin file `path` asks (`#markPlugins`) unless it holds the bytes each of its readers read:
	 * Windows reports a read as an event, and a save of the same bytes changes nothing either. Its size and modification
	 * time as they were when its bytes were last found unchanged read nothing; else it is read and compared, as the sweep
	 * compares it. A write that keeps both is left to the sweep before the next apply, which compares every tracked
	 * file's bytes whatever the events said. A read that finds no descriptor marks, as an event always did.
	 */
	async #markIfChanged(path: string): Promise<void> {
		const stamp = stampOf(path);
		if (stamp !== undefined && this.#unchanged.get(path) === stamp) return;
		const read = await this.#reads.read(path, this.#closingContext);
		// Ended with the close: nothing changes.
		if (read === undefined || this.#closed) return;
		const hashes = this.#pluginSeen.readerHashes(path);
		if (stamp !== undefined && hashes !== undefined && hashes.length > 0 && !differs(read, hashes)) {
			this.#unchanged.set(path, stamp);
			return;
		}
		this.#unchanged.delete(path);
		this.#markPlugins(path);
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

/** What a sweep observed of its directories' changes (`#observe`). */
type Observed = {
	readonly changed: Set<string>;
	readonly stale: readonly string[];
	readonly adopt: Map<string, DirectoryState>;
	readonly files: string[];
	readonly unlisted: string[];
	/** The directories whose own listing found them gone though their parent's names them, by parent (`Omitted`). */
	readonly omitted: Map<string, Set<string>>;
	error: unknown;
};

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

/** Puts `path` in `set` or takes it out (`present`). */
function toggle(set: Set<string>, path: string, present: boolean): void {
	if (present) set.add(path);
	else set.delete(path);
}

/**
 * The plugins each `package.json` an install reads gives dependencies to, by path: every plugin's own and its install
 * top's (the same file once when they are one).
 */
function packageFilesOf(plugins: readonly Plugin[]): Map<string, string[]> {
	const files = new Map<string, string[]>();
	for (const { name, package: own } of plugins) {
		if (own === undefined) continue;
		for (const dir of new Set([own.dir, own.top])) {
			const file = join(dir, "package.json");
			const users = files.get(file);
			if (users === undefined) files.set(file, [name]);
			else users.push(name);
		}
	}
	return files;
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

/**
 * The ignored directories as parts of an absolute path: inside one (`/node_modules/`), or one itself (`/node_modules` at
 * the end).
 */
const IGNORED_INSIDE = [...IGNORED].map((name) => `${sep}${name}${sep}`);
const IGNORED_AT_END = [...IGNORED].map((name) => `${sep}${name}`);

/**
 * Whether `path` (absolute) is or lies under a directory never watched (`node_modules`, `.git`). Searched as text, not
 * split into parts: it runs for every file a build read, and a split allocates an array of parts each time.
 */
function ignored(path: string): boolean {
	return IGNORED_INSIDE.some((part) => path.includes(part)) || IGNORED_AT_END.some((part) => path.endsWith(part));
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

/**
 * The size and modification time of the file at `path`, as one text (`undefined`: none there, or not readable): what a
 * read leaves as it was, and almost every write changes (the modification time to the nanosecond where the file system
 * keeps it).
 */
function stampOf(path: string): string | undefined {
	try {
		const stats = statSync(path, { bigint: true, throwIfNoEntry: false });
		return stats === undefined ? undefined : `${stats.size}:${stats.mtimeNs}`;
	} catch {
		return undefined;
	}
}

/** Whether `content` is not the bytes one of `hashes` stands for (a reader with no hash known always differs). */
function differs(content: ContentRead, hashes: readonly (string | undefined)[]): boolean {
	return content.kind !== "bytes" || hashes.some((hash) => hash !== content.hash);
}

/**
 * The identity of the directory at `path`: its inode and birth time (an inode is reused at once by a directory made
 * again; its birth time is new), not following a link; `undefined` when there is none.
 */
function identityAt(path: string): string | undefined {
	try {
		return identityOf(lstatSync(path, { bigint: true }));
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
