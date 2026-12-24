// The plugins' marks (slice 7c §5, slice 12 §4; decision "One file watcher: changed is what differs from what runs";
// design §21): what to rebuild, install, discover and restart for, computed by comparing disk with what runs. A file
// watcher (`../files/`) keeps what is in the roots, the base directories, the plugin repositories linked from outside
// the roots and the directories of the files what runs read; its events only ask it to look again. A plugin is dirty
// while one of its facets' running records (`running-records.ts`: the build a rollout shipped everywhere, or the kind's
// first set) differs from disk, was built as another plugin record (`samePlugin`), or is missing once its kind's set
// exists; while it still runs though discovery no longer has it (a removal to ship); or while it holds a latched mark
// that nothing on disk can show: a failed or superseded build (until a successful one ships), a copy of a plugin
// directory discovery no longer has, an install of its dependencies. A latched mark clears once every facet of its
// plugin that runs comes from a build started after the mark. A plugin asks for an install while the bytes of its
// `package.json` (with its install top's) are not the ones installed (`package-records.ts`). `set` (discover again) is
// latched: raised by an entry that came or went where discovery looks and by a changed `package.json`, cleared by a
// discovery that read every root after it. `base` names the base files that differ from what runs (`base-records.ts`).
// A root the app marks `installed` (shipped with it, changed only by an upgrade, which restarts) and a plugin it links
// are never watched, nor is a plugin's `test/` folder once discovery found the plugin, unless a build read from it (no
// build reads a plugin's tests; one that does has the folder watched from then on, and is built again with it
// listed). The marks are a JSON watchable, published at most once per microtask turn when they changed.

import { realpathSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { BACKGROUND_CONTEXT, type Context, withAbortSignal } from "../../context/index.ts";
import { isPluginName } from "../../host/staging.ts";
import type { JsonValue } from "../../json.ts";
import { type Batch, Source } from "../../state/internal.ts";
import type { ContentReads } from "../files/content-reads.ts";
import type { FileChanges, Layout } from "../files/file-snapshot.ts";
import { ignored, type ScanTarget, sameSet } from "../files/file-targets.ts";
import { FileWatcher } from "../files/file-watcher.ts";
import type { BaseInputs } from "./base-inputs.ts";
import { BaseRecords } from "./base-records.ts";
import type { BuiltFacet } from "./build.ts";
import {
	FACET_EXTENSIONS,
	facetKey,
	inside,
	installedRoot,
	NO_DISCOVERY,
	nameHolders,
	type Plugin,
	type PluginRoot,
	type PluginsDiscovery,
	pathOwners,
	SOURCE_FOLDER,
	samePlugin,
} from "./discover.ts";
import { PackageRecords } from "./package-records.ts";
import {
	type BuildView,
	directoriesOf,
	type RunningRecord,
	RunningRecords,
	testFoldersRead,
	testsOf,
	viewedParts,
	viewOf,
} from "./running-records.ts";
import type { PluginScript } from "./runtime.ts";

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

/** When a discovery started: the latest raise of `set` then (a later one is not cleared by it). */
export type DiscoverySnapshot = { readonly set: number };

/**
 * What a build started from: the latched marks' count then, the file watcher's layout then (what its view is taken
 * from), the plugins owning paths then (a plugin directory gone since means a copy of it is no longer the app's), and
 * the test folders skipped then (a build that read from one is made again: its start's layout did not list it).
 */
export type BuildStart = {
	readonly since: number;
	readonly layout: Layout;
	readonly owners: readonly Plugin[];
	readonly skipped: ReadonlySet<string>;
};

/** What the watcher watches and how it reports: the roots, the base code, the facet kinds, a failure to watch. */
export type WatcherOptions = {
	/** The plugin roots: watched but those marked `installed`. */
	readonly roots: readonly PluginRoot[];
	/** The server's own base code, files and directories: hashed when the watcher starts, the first base record. */
	readonly base: readonly string[];
	readonly kinds: readonly string[];
	/** The watcher cannot watch (the system's limit): reported once, after which its scans at a verify see changes. */
	readonly failed: (error: unknown) => void;
	/** Paths a scan could not read for want of descriptors: what was seen there stays; once per scan. */
	readonly compareFailed: (paths: readonly string[], error: unknown) => void;
};

/**
 * What a successful build keeps until it runs: its start's count, the plugin directories its copied files lay in as
 * its discovery had them (one gone since means its copy is no longer the app's), and what it saw (`BuildView`).
 */
type Kept = { readonly since: number; readonly owners: readonly string[]; readonly view: BuildView };

/** The marks as a JSON watchable over the file watcher's view of disk and what runs. */
export class PluginWatcher extends Source {
	readonly #options: WatcherOptions;
	/** The roots' real paths. */
	readonly #roots: readonly string[];
	/** Discovery looks throughout a root and its linked repositories, or just in the folders `only` names. */
	readonly #discoveryTrees = new Set<string>();
	/** Entries on the way to a selected folder, including the repository's manifest. */
	readonly #ways = new Set<string>();
	/** The real paths of the roots marked `installed`: their plugins are never watched or compared. */
	readonly #installedRoots: ReadonlySet<string>;
	readonly #files: FileWatcher;
	readonly #records: RunningRecords;
	readonly #base: BaseRecords;
	readonly #packages: PackageRecords;
	#closed = false;
	/** Aborted at the close: what waits on the file watcher ends there. */
	readonly #closing = new AbortController();
	readonly #closingContext = withAbortSignal(this.#closing.signal, BACKGROUND_CONTEXT);
	/** The count of latched marks: each mark takes the next, each build its start's. */
	#count = 1;
	/** Each latched plugin with the count of its latest mark. */
	readonly #latched = new Map<string, number>();
	/** What each successful build keeps until it runs or is collected (dropped at the close). */
	#kept = new WeakMap<BuiltFacet, Kept>();
	/** The kinds whose first set was made: a facet of one without a record was never built. */
	readonly #made = new Set<string>();
	/**
	 * The plugins in each kind's current set, by kind: one discovery no longer has still runs (a removal to ship), one a
	 * made kind's set lacks does not run there (a removal shipped, then chosen again).
	 */
	#members: ReadonlyMap<string, ReadonlySet<string>> = new Map();
	/** The plugins latched as readers of a plugin directory discovery no longer has: a build builds them unnamed. */
	readonly #readers = new Set<string>();
	/**
	 * The latest install at each install top a discovered plugin has, by count: a build started before it bundled older
	 * packages. A top no discovered plugin has any more is dropped, its count kept in `#retiredInstall`.
	 */
	readonly #installs = new Map<string, number>();
	/** The latest count of an install at a dropped top: a build started before it may have bundled from that top. */
	#retiredInstall = 0;
	/** The latest raise of `set` not yet cleared (0: none). */
	#set = 0;
	#discovery: PluginsDiscovery = NO_DISCOVERY;
	/**
	 * The last discovery's chosen plugins by name; of the plugins owning paths (excluded and shadowed ones too), directory
	 * ones by directory, files by file.
	 */
	#plugins: ReadonlyMap<string, Plugin> = new Map();
	#owners: readonly Plugin[] = [];
	#byDirectory = new Map<string, Plugin>();
	#byFile = new Map<string, Plugin>();
	/** The plugin repositories linked from outside the roots, watched as trees. */
	#linked = new Set<string>();
	/** The directory plugins' test folders, skipped (`#skipTests`). */
	#tests: ReadonlySet<string> = new Set();
	/**
	 * The test folders a build read a file in or went through a link in: watched like any plugin folder from then on
	 * (what a facet resolves there changes what it builds), for the watcher's life.
	 */
	readonly #testsRead = new Set<string>();
	#value: PluginsState | undefined;
	#stale = true;
	/** The value last delivered (or seen by the first follower): a publication with the same is none. */
	#delivered: PluginsState | undefined;
	#scheduled = false;

	constructor(options: WatcherOptions, batch: Batch) {
		super(batch);
		this.#options = options;
		const paths = options.roots.map((root) => real(typeof root === "string" ? root : root.path));
		this.#roots = paths;
		for (const [index, root] of options.roots.entries()) {
			const path = paths[index]!;
			if (typeof root === "string" || root.only === undefined) this.#discoveryTrees.add(path);
			else this.#select(path, root.only);
		}
		this.#installedRoots = new Set(paths.filter((_, index) => installedRoot(options.roots[index]!)));
		this.#files = new FileWatcher({
			changed: (changes) => this.#changedOnDisk(changes),
			failed: options.failed,
			unread: options.compareFailed,
		});
		this.#records = new RunningRecords(this.#files);
		this.#packages = new PackageRecords(this.#files, this.#installedRoots, this.#closingContext, () =>
			this.#changed(),
		);
		for (const root of this.#watchedRoots()) this.#files.watchTree(root);
		// Base code under `node_modules` or `.git` is installed or not code: never watched, recorded or read.
		const base = options.base.map(real).filter((path) => !ignored(path));
		this.#base = new BaseRecords(this.#files, base, () => this.#changed());
		void this.#base.inventory(this.#closingContext).catch(() => {});
	}

	get value(): JsonValue {
		// Plain JSON: its arrays are never changed once handed out.
		return this.#marks() as unknown as JsonValue;
	}

	deliver(context: Context): void {
		const marks = this.#marks();
		this.#delivered = marks;
		const value = marks as unknown as JsonValue;
		this.publish(value, [["r", value]], false, context);
	}

	/** Its read limiter: the plugins component's discovery calls take their descriptors from it too. */
	get reads(): ContentReads {
		return this.#files.reads;
	}

	/** How many paths it holds for comparisons (the file watcher's targets and wanted paths): none once closed. */
	get tracked(): number {
		return this.#files.tracked;
	}

	/**
	 * Waits until every watched tree (the roots, the linked repositories) had its first scan: a discovery made after it
	 * sees what that scan saw, and every entry coming or going after it is a change the scans report (`set`).
	 */
	async treesScanned(context: Context): Promise<void> {
		for (const tree of [...this.#watchedRoots(), ...this.#linked]) await this.#files.scannedOver(tree, context);
	}

	/** What a discovery that starts now has seen. */
	discoverySnapshot(): DiscoverySnapshot {
		return { set: this.#set };
	}

	/**
	 * The plugins discovery found and the app chose: marks are for them, and for the ones still running (a removal to
	 * ship; their records go when it ships: an excluded plugin that runs is one); a removed plugin, or one that is a
	 * single file now, loses what is installed for it; `set` clears when the discovery read every root (`seen`;
	 * `undefined`: a root kept its last listing) and no raise came after it started. Its `owners` (`pathOwners`: the
	 * excluded and shadowed plugins too) own their paths: an edit inside one asks for nothing but its folder's entries,
	 * their repositories linked from outside the roots are watched as trees, their install tops kept. The packages of the
	 * plugins holding their names (`nameHolders`: an excluded one's edit asks for an install once it is chosen) are
	 * wanted (through links), their discovered bytes the latest until a scan started after it read them (asked for now).
	 */
	know(discovery: PluginsDiscovery, seen: DiscoverySnapshot | undefined): void {
		// A discovery ending after the close (its apply abandoned) leaves nothing.
		if (this.#closed) return;
		this.#discovery = discovery;
		const holders = nameHolders(discovery);
		const owners = pathOwners(holders, discovery.shadowed);
		this.#owners = owners;
		this.#plugins = new Map(discovery.plugins.map((plugin) => [plugin.name, plugin]));
		this.#byDirectory = new Map();
		this.#byFile = new Map();
		for (const plugin of owners) {
			if (plugin.layout === "directory") this.#byDirectory.set(plugin.dir, plugin);
			else for (const file of Object.values(plugin.facets)) this.#byFile.set(file, plugin);
		}
		this.#retireTops(owners);
		if (seen !== undefined && this.#set === seen.set) this.#set = 0;
		// Linked repositories first: their manifests' reread needs their trees held.
		this.#watchLinked(owners);
		this.#skipTests(owners);
		this.#packages.know(holders);
		this.#changed();
	}

	/**
	 * The plugins of the last discovery that own paths (`pathOwners`), one array per discovery: what builds' copy rules
	 * and the marks read.
	 */
	get owners(): readonly Plugin[] {
		return this.#owners;
	}

	/** The chosen plugins of the last discovery by name, one map per discovery (a discovery replaces it, never edits). */
	get plugins(): ReadonlyMap<string, Plugin> {
		return this.#plugins;
	}

	/**
	 * A build of `plugin` starts: once the trees were scanned and its folder is listed, what it starts from (the latched
	 * marks' count, the layout and the discovery).
	 */
	async building(plugin: Plugin, context: Context): Promise<BuildStart> {
		if (!this.#closed) {
			await this.treesScanned(context);
			if (plugin.layout === "directory") await this.#files.listed(plugin.dir, context);
		}
		return { since: this.#count, layout: this.#files.layout(), owners: this.#owners, skipped: this.#tests };
	}

	/**
	 * The latest build of `plugin`'s facet, started as `start`, ended with `built`: a failed one gives its plugin a
	 * latched mark until a successful build ships; a script keeps what it saw for its record, should it run: its view of
	 * the start's layout, checked against the layout after a rescan of what the view looks at (a change made during the
	 * build that no scan saw yet counts; one undone again before that rescan is seen by esbuild alone). A build that
	 * read a file or went through a link in a test folder skipped at its start (`#skipTests`; another build may have
	 * read from it since) keeps nothing: that folder is watched from now on and listed, and `again` asks for the build
	 * once more, so its view has what resolution saw there; so does one whose view looks at a directory its start's
	 * layout did not list but the end's does: such a test folder (another build unskipped it just before), or a copied
	 * file's outside the watched trees (another facet that copied from it started running meanwhile, which has it
	 * watched). One that stays unlisted asks for nothing. Rejects at `context`'s abort or the close while the rescan
	 * runs, keeping nothing.
	 */
	async built(plugin: Plugin, built: BuiltFacet, start: BuildStart, context: Context): Promise<"kept" | "again"> {
		if (this.#closed) return "kept";
		if (built.kind === "failed") {
			this.#latch([built.plugin]);
			return "kept";
		}
		const tests = testFoldersRead(built, start.skipped);
		if (tests.length > 0) {
			for (const dir of tests) this.#testsRead.add(dir);
			this.#skipTests(this.#owners);
			await this.#files.rescan(
				tests.map((path): ScanTarget => ({ kind: "tree", path })),
				context,
			);
			return "again";
		}
		await this.#files.rescan(viewedParts(plugin, built), context);
		if (this.#closed) return "kept";
		const end = this.#files.layout();
		// Not watched as this build started, listed since for another facet: unseen, not changed.
		const listedSince = [...testFoldersRead(built, this.#testsRead), ...directoriesOf(built.copied)].some(
			(dir) => start.layout.names.get(dir) === undefined && end.names.get(dir) !== undefined,
		);
		if (listedSince) return "again";
		const view = viewOf(plugin, built, start.layout, end);
		this.#kept.set(built, { since: start.since, owners: this.#ownersOf(built.copied, start.owners), view });
		return "kept";
	}

	/**
	 * `kind`'s first set was made and runs: `scripts` become their facets' records (`adopted`), and facets of `kind`
	 * without one count as never built from now on.
	 */
	firstSet(kind: string, scripts: readonly PluginScript[]): void {
		if (this.#closed) return;
		this.#made.add(kind);
		this.adopted(scripts);
	}

	/**
	 * `scripts` run now on every host (a kind's first set, or a rollout's facets shipped everywhere): each successful one
	 * whose build is known becomes its facet's record; one not known (a copy of a build) leaves its record's facet
	 * unsettled. A record from a build started before a plugin directory it copied from went (a reader, built unnamed
	 * like those `markReaders` finds), or before an install at a top it bundled from, latches its plugin. A plugin's
	 * latched mark clears once every facet of it that runs comes from a build started after the mark.
	 */
	adopted(scripts: readonly PluginScript[]): void {
		if (this.#closed) return;
		const plugins = new Set<string>();
		for (const { plugin, built } of scripts) {
			const key = facetKey(plugin.name, built.facet);
			const kept = built.kind === "script" ? this.#kept.get(built) : undefined;
			// A failed build runs nowhere (its host keeps an older facet, if any); a copy of a build runs, unknown.
			if (built.kind !== "script") {
				this.#unsettleRecorded(key, plugin.name);
				continue;
			}
			if (kept === undefined) {
				this.#records.unsettle(key, plugin.name);
				continue;
			}
			this.#records.set(key, this.#recordOf(plugin, built, kept));
			const stale = this.#staleOnArrival(built, kept);
			if (stale !== undefined) this.#latch([plugin.name]);
			if (stale === "reader") this.#readers.add(plugin.name);
			plugins.add(plugin.name);
		}
		for (const name of plugins) this.#clearLatch(name);
		this.#changed();
	}

	/**
	 * `facets` were shipped but are not known to run everywhere (a host failed them, a rollout stopped after shipping
	 * them, a host was reloaded alone), and may run somewhere: their plugins are dirty until a rollout ships them to every
	 * host (their records stay watched meanwhile; a script without one is kept by its key, its plugin running; a failed
	 * build runs nowhere).
	 */
	notRunning(facets: readonly BuiltFacet[]): void {
		if (this.#closed || facets.length === 0) return;
		for (const built of facets) {
			const key = facetKey(built.plugin, built.facet);
			// Only a script can have started running somewhere; a failed build only leaves an older record unsettled.
			if (built.kind === "script") this.#records.unsettle(key, built.plugin);
			else this.#unsettleRecorded(key, built.plugin);
		}
		this.#changed();
	}

	/**
	 * `facets` were shipped but no host took them (each failed them, or no step shipped their kind): a record of theirs
	 * is unsettled (the current set, which hosts that start load, holds the new build); one without a record runs
	 * nowhere, so nothing of it is kept.
	 */
	ranNowhere(facets: readonly BuiltFacet[]): void {
		if (this.#closed || facets.length === 0) return;
		for (const { plugin, facet } of facets) this.#unsettleRecorded(facetKey(plugin, facet), plugin);
		this.#changed();
	}

	/**
	 * `facets` reached a host, or may have: a reload reported it added or changed them (it takes its kind's complete
	 * set, a build's facets or not), a load took them, or a step or reload that threw was given them. One with no record
	 * (no host had taken it before) may run now, so its plugin counts as running (a removal of it is named and
	 * delivered) until a rollout ships it everywhere; a recorded one keeps its record, a failed build is none.
	 */
	reached(facets: readonly BuiltFacet[]): void {
		if (this.#closed || facets.length === 0) return;
		for (const built of facets) {
			const key = facetKey(built.plugin, built.facet);
			if (built.kind === "script" && this.#records.get(key) === undefined) this.#records.unsettle(key, built.plugin);
		}
		this.#changed();
	}

	/** Unsettles facet `key`'s record (of `plugin`), if it has one: without one, nothing of it runs. */
	#unsettleRecorded(key: string, plugin: string): void {
		if (this.#records.get(key) !== undefined) this.#records.unsettle(key, plugin);
	}

	/**
	 * The plugins in each kind's current set now, by kind: one discovery no longer has still runs, and stays dirty until
	 * its removal ships; a chosen plugin with a facet of a made kind whose set lacks it is dirty (its removal shipped
	 * there, a host failed the step so its records stayed, and it was chosen again: nothing else would ship it).
	 */
	sets(members: ReadonlyMap<string, ReadonlySet<string>>): void {
		if (this.#closed) return;
		this.#members = members;
		this.#changed();
	}

	/**
	 * The plugins that still run somewhere: in a kind's current set, or with a running record (a removal a rollout
	 * shipped to no host, or not to every host, keeps its records). One discovery no longer has is a removal to ship.
	 */
	running(): Set<string> {
		const names = new Set<string>();
		for (const members of this.#members.values()) for (const name of members) names.add(name);
		for (const name of this.#records.plugins()) names.add(name);
		return names;
	}

	/**
	 * The facets `gone` (keys) no longer run anywhere (their plugin's removal, or a kind it was rebuilt without, delivered
	 * to every host): their records go, and the latched marks of plugins neither discovered nor running any more.
	 */
	retired(gone: readonly string[]): void {
		if (this.#closed) return;
		for (const key of gone) this.#records.delete(key);
		const running = this.running();
		for (const name of this.#latched.keys()) if (!this.#plugins.has(name) && !running.has(name)) this.#unlatch(name);
		this.#changed();
	}

	/**
	 * After a discovery, latches the plugins whose running facets copied a file of a plugin directory `before` had and
	 * `now` has not (the plugins owning paths: a contract copied by relative path, its plugin gone): their code is no
	 * longer the app's, and a build builds them though no one names them (`readers`) until their mark clears. A
	 * single-file plugin has no directory of its own.
	 */
	markReaders(before: Iterable<Plugin>, now: readonly Plugin[]): void {
		const gone = goneDirectories(before, now);
		if (gone.length === 0) return;
		const readers = new Set<string>();
		for (const [, { plugin, copied }] of this.#records.records()) {
			if (readers.has(plugin.name)) continue;
			if (copied.some((file) => gone.some((dir) => inside(dir, file)))) readers.add(plugin.name);
		}
		this.#latch([...readers]);
		for (const name of readers) this.#readers.add(name);
	}

	/** The plugins latched as readers of a plugin directory discovery no longer has (`markReaders`), in order. */
	readers(): string[] {
		return [...this.#readers].sort();
	}

	/** Latches each of `names` (a facet superseded at a rollout) unless it holds a mark already (a newer one is kept). */
	retry(names: readonly string[]): void {
		this.#latch(names.filter((name) => !this.#latched.has(name)));
	}

	/**
	 * Whether `plugin` (of the last discovery, or excluded by it) asks for an install by the bytes that discovery read:
	 * what an install accepted now would count as installed.
	 */
	asksInstallAsFound(plugin: Plugin): boolean {
		return this.#packages.foundOtherwise(plugin);
	}

	/**
	 * The dependencies at install top `top` were installed, reading the `package.json` files of `plugins` (those sharing
	 * that top, as the discovery the install started from found them): each counts as installed as found (unless found
	 * at another directory since). Latched: each plugin of the last discovery installing at that top (not one another
	 * copy won meanwhile), every plugin whose running facets bundled a package from that top, and every build of one
	 * started before it that runs later. Committed at once: a caller going away after the install loses none of it.
	 */
	installed(top: string, plugins: readonly Plugin[]): void {
		if (this.#closed) return;
		// Its own count, latched names or not: a build started after it never counts as started before it.
		this.#installs.set(top, this.#count++);
		this.#packages.installed(plugins);
		const names = new Set<string>();
		for (const plugin of this.#plugins.values()) if (plugin.package?.top === top) names.add(plugin.name);
		for (const [, { plugin, tops }] of this.#records.records()) if (tops.includes(top)) names.add(plugin.name);
		this.#latch([...names]);
	}

	/** Plugins were installed into a root: discovery runs at the next build (without waiting for the watch's events). */
	added(): void {
		this.#raiseSet();
	}

	/**
	 * Adds the record of a running base artifact (a base bundle's `inputs`): `base` names each of its files that differs
	 * from it. Settles once a scan saw its files and they were compared.
	 */
	recordBase(inputs: BaseInputs): Promise<void> {
		if (this.#closed) return Promise.resolve();
		return this.#base.record(new Map([...inputs].map(([file, hash]) => [real(file), hash])), this.#closingContext);
	}

	/**
	 * Reads every path the records name and lists every watched directory (`FileWatcher.verify`): an apply's first step,
	 * so it sees every save completed before it, whatever events came. Rejects at `context`'s abort or the close.
	 */
	verify(context: Context): Promise<void> {
		return this.#files.verify(context);
	}

	/**
	 * The base files that differ now (changed or gone) and the source files new in a base directory, in order, after a
	 * verify (every save completed before the call counts). Rejects at `context`'s abort and at the close while its
	 * scan runs; called once closed, it answers what the watcher knew at its close, reading nothing.
	 */
	async changedBase(context: Context): Promise<readonly string[]> {
		context.abortSignal?.throwIfAborted();
		if (this.#closed) return this.#base.list();
		await this.#files.verify(context);
		return this.#base.list();
	}

	/** The base files `changedBase` names, without a scan: for an apply whose own verify came first. */
	changedBaseNow(): readonly string[] {
		return this.#base.list();
	}

	/**
	 * Stops watching: what waits on the file watcher ends, the records and what builds kept go; a closed watcher answers
	 * what it knew, its marks as they were at the close.
	 */
	close(): void {
		this.#value = this.#marks();
		this.#closed = true;
		this.#closing.abort(new Error("plugins: the watcher closed"));
		this.#files.close();
		this.#records.clear();
		this.#kept = new WeakMap();
		this.#installs.clear();
	}

	protected override followed(): void {
		// The first follower sees the marks as they are: the same marks are no change to publish.
		this.#delivered = this.#marks();
	}

	/** The roots that are watched: all but the installed ones and those under an ignored directory. */
	#watchedRoots(): string[] {
		return this.#roots.filter((root) => !this.#installedRoots.has(root) && !ignored(root));
	}

	/** Latches each of `names` with the next count. */
	#latch(names: readonly string[]): void {
		if (names.length === 0) return;
		for (const name of names) this.#latched.set(name, this.#count++);
		this.#changed();
	}

	/** Clears `name`'s latched mark (a reader's too). */
	#unlatch(name: string): void {
		this.#latched.delete(name);
		this.#readers.delete(name);
	}

	/** Clears `name`'s latched mark when every running facet of it comes from a build started after the mark. */
	#clearLatch(name: string): void {
		const mark = this.#latched.get(name);
		const plugin = this.#plugins.get(name);
		if (mark === undefined || plugin === undefined) return;
		for (const kind of this.#made) {
			if (plugin.facets[kind] === undefined) continue;
			const record = this.#records.get(facetKey(name, kind));
			if (record === undefined || record.since <= mark) return;
		}
		this.#unlatch(name);
	}

	/**
	 * Why `built` (kept as `kept`) was made against what no longer is by the time it runs, if it was: it copied a file of
	 * a plugin directory gone since its start (a reader), or bundled a package from a top installed since (a top dropped
	 * since counts as installed at the latest dropped install's count: no history of dropped tops is kept).
	 */
	#staleOnArrival(built: Extract<BuiltFacet, { kind: "script" }>, kept: Kept): "reader" | "install" | undefined {
		if (kept.owners.some((dir) => !this.#byDirectory.has(dir))) return "reader";
		if (built.tops.some((top) => (this.#installs.get(top) ?? this.#retiredInstall) >= kept.since)) return "install";
		return undefined;
	}

	/**
	 * The directories of `start` (the plugins owning paths at a build's start) that `copied` files lie in: what
	 * `#staleOnArrival` checks, kept instead of the whole list.
	 */
	#ownersOf(copied: readonly string[], start: readonly Plugin[]): string[] {
		if (copied.length === 0) return [];
		const dirs =
			start === this.#owners
				? this.#byDirectory
				: new Set(start.flatMap((plugin) => (plugin.layout === "directory" ? [plugin.dir] : [])));
		const owners = new Set<string>();
		for (const file of copied)
			for (let at = dirname(file); at !== dirname(at); at = dirname(at))
				if (dirs.has(at)) {
					owners.add(at);
					break;
				}
		return [...owners];
	}

	/** Drops the install tops no plugin of `plugins` has (their counts kept as one `#retiredInstall`). */
	#retireTops(plugins: readonly Plugin[]): void {
		if (this.#installs.size === 0) return;
		const live = new Set(plugins.flatMap((plugin) => (plugin.package === undefined ? [] : [plugin.package.top])));
		for (const [top, count] of this.#installs) {
			if (live.has(top)) continue;
			this.#installs.delete(top);
			this.#retiredInstall = Math.max(this.#retiredInstall, count);
		}
	}

	/** Raises `set`. */
	#raiseSet(): void {
		this.#set = this.#count++;
		this.#changed();
	}

	/** `built` of `plugin` (kept as `kept`) as its facet's running record. */
	#recordOf(plugin: Plugin, built: Extract<BuiltFacet, { kind: "script" }>, kept: Kept): RunningRecord {
		const inputs = new Map<string, string>();
		for (const { file, hash } of built.inputs) if (!ignored(file)) inputs.set(file, hash);
		return {
			plugin,
			inputs,
			copied: built.copied.filter((file) => !ignored(file)),
			tops: built.tops,
			links: built.links.filter((link) => !ignored(link)),
			since: kept.since,
			view: kept.view,
			watched: !this.#installedRoots.has(plugin.root),
		};
	}

	/** The marks now: the last value kept while it says the same (its identity is what followers compare). */
	#marks(): PluginsState {
		if (this.#closed && this.#value !== undefined) return this.#value;
		if (this.#stale || this.#value === undefined) {
			this.#stale = false;
			const next = this.#compute();
			if (this.#value === undefined || !sameMarks(next, this.#value)) this.#value = next;
		}
		return this.#value;
	}

	/** The marks computed now. */
	#compute(): PluginsState {
		const dirty: string[] = [];
		const install: string[] = [];
		for (const plugin of this.#discovery.plugins) {
			if (this.#dirty(plugin)) dirty.push(plugin.name);
			if (this.#packages.asksInstall(plugin)) install.push(plugin.name);
		}
		// A plugin still running that discovery no longer has: its removal is a change to apply.
		for (const name of this.running()) if (!this.#plugins.has(name)) dirty.push(name);
		return { dirty: dirty.sort(), install, set: this.#set > 0, base: this.#base.list() };
	}

	/**
	 * Whether `plugin` (as discovered) is dirty: a latched mark, or a facet of a made kind not running as it is now (or
	 * missing from that kind's current set).
	 */
	#dirty(plugin: Plugin): boolean {
		if (this.#latched.has(plugin.name)) return true;
		for (const kind of this.#made) {
			const key = facetKey(plugin.name, kind);
			const record = this.#records.get(key);
			if (plugin.facets[kind] === undefined) {
				// A facet rebuilt away that still runs (a record, or a facet shipped somewhere without one), or that the
				// kind's current set still holds (a failed build, an addition no host took: what new hosts would load).
				if (record !== undefined || this.#records.differs(key)) return true;
				if (this.#members.get(kind)?.has(plugin.name) === true) return true;
				continue;
			}
			if (record === undefined || !samePlugin(record.plugin, plugin) || this.#records.differs(key)) return true;
			if (this.#members.get(kind)?.has(plugin.name) === false) return true;
		}
		return false;
	}

	/**
	 * Skips the test folders of the directory plugins of `plugins` (`testsOf`) but those a build read from
	 * (`#testsRead`): no build reads a plugin's tests, so a change there marks nothing. Set when the set of folders
	 * changes: before any build of the discovery takes its view.
	 */
	#skipTests(plugins: readonly Plugin[]): void {
		const tests = new Set(plugins.flatMap((plugin) => (plugin.layout === "directory" ? [testsOf(plugin)] : [])));
		for (const dir of this.#testsRead) tests.delete(dir);
		if (sameSet(tests, this.#tests)) return;
		this.#tests = tests;
		this.#files.skip(tests);
	}

	/** Where discovery looks in `root` with `only`, even before a named plugin exists. */
	#select(root: string, only: readonly string[]): void {
		for (const name of only) {
			// Discovery reports invalid names. Never take one (`..`) for a path.
			if (!isPluginName(name)) continue;
			const folder = join(root, name);
			this.#discoveryTrees.add(folder);
			for (let at = dirname(folder); ; at = dirname(at)) {
				this.#ways.add(at);
				this.#ways.add(join(at, "package.json"));
				if (at === root || at === dirname(at)) break;
			}
		}
	}

	/** Watches the repositories of `plugins` linked from outside the roots as trees (a link is not followed). */
	#watchLinked(plugins: readonly Plugin[]): void {
		const linked = new Set<string>();
		for (const repo of this.#linked) this.#discoveryTrees.delete(repo);
		for (const { repo, root, layout } of plugins) {
			if (layout !== "directory" || ignored(repo) || this.#installedRoots.has(root)) continue;
			if (this.#roots.some((each) => each === repo || inside(each, repo))) continue;
			linked.add(repo);
			// With `only`, just the linked repository's discovered plugins ask for discovery.
			if (this.#discoveryTrees.has(root)) this.#discoveryTrees.add(repo);
		}
		for (const repo of linked) if (!this.#linked.has(repo)) this.#files.watchTree(repo);
		for (const repo of this.#linked) if (!linked.has(repo)) this.#files.unwatchTree(repo);
		this.#linked = linked;
	}

	/** The file watcher committed `changes`: the records and the base compare, and `set` rises where discovery looks. */
	#changedOnDisk(changes: FileChanges): void {
		if (this.#closed) return;
		this.#records.changed(changes);
		this.#base.changed(changes);
		const edited = this.#packages.changed(changes);
		if (edited || changes.entries.some((path) => this.#asksDiscovery(path))) this.#raiseSet();
		else this.#changed();
	}

	/**
	 * Whether an entry that came or went at `path` asks for discovery: anything under a root or a linked repository
	 * outside every plugin (a folder, a repository's files, a single-file plugin's file appearing), a plugin's folder or
	 * its `src/` itself, a facet file at its top or in its `src/`, or a single-file plugin's file. With `only`, outside
	 * discovered plugins just the selected folders and the way to them. Copies still compare through the records.
	 */
	#asksDiscovery(path: string): boolean {
		const looked = [...this.#roots, ...this.#linked];
		if (!looked.some((dir) => dir === path || inside(dir, path))) return false;
		if (this.#byFile.has(path)) return true;
		let lookedOutside = this.#ways.has(path);
		for (let at = path; ; at = dirname(at)) {
			const plugin = this.#byDirectory.get(at);
			if (plugin !== undefined) {
				const source = join(plugin.dir, SOURCE_FOLDER);
				if (path === plugin.dir || path === source) return true;
				const top = dirname(path) === plugin.dir || dirname(path) === source;
				return top && this.#isFacetFile(basename(path));
			}
			if (this.#discoveryTrees.has(at)) lookedOutside = true;
			if (at === dirname(at)) return lookedOutside;
		}
	}

	/** Whether `file` (at a plugin's top) is named as a facet file of one of the app's kinds. */
	#isFacetFile(file: string): boolean {
		return this.#options.kinds.some((kind) => FACET_EXTENSIONS.some((extension) => file === `${kind}${extension}`));
	}

	/** The marks may have changed: computed again when read, published once per microtask turn when they did. */
	#changed(): void {
		this.#stale = true;
		if (this.#scheduled || (!this.watched && this.dependents.size === 0)) return;
		this.#scheduled = true;
		queueMicrotask(() => {
			this.#scheduled = false;
			if (this.#marks() === this.#delivered) return;
			this.batch.within(() => this.changed(), BACKGROUND_CONTEXT);
		});
	}
}

/** The plugin directories `before` had and `now` has not (a single-file plugin has no directory of its own). */
function goneDirectories(before: Iterable<Plugin>, now: readonly Plugin[]): string[] {
	const dirs = new Set(now.flatMap((plugin) => (plugin.layout === "directory" ? [plugin.dir] : [])));
	const gone: string[] = [];
	for (const plugin of before) if (plugin.layout === "directory" && !dirs.has(plugin.dir)) gone.push(plugin.dir);
	return gone;
}

/** Whether two marks say the same: the same names in order, the same `set`, the very same `base` array. */
function sameMarks(a: PluginsState, b: PluginsState): boolean {
	return a.set === b.set && a.base === b.base && sameNames(a.dirty, b.dirty) && sameNames(a.install, b.install);
}

/** Whether two lists hold the same names in the same order. */
function sameNames(a: readonly string[], b: readonly string[]): boolean {
	return a.length === b.length && a.every((name, index) => name === b[index]);
}

/**
 * `path` absolute and by its real path, as discovery's `realpath` names it (the native one: Windows' short names
 * expanded); as given (absolute) when it does not exist.
 */
function real(path: string): string {
	try {
		return realpathSync.native(path);
	} catch {
		return resolve(path);
	}
}
