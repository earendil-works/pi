// The plugins component (slice 7c §4, §5; decision "Slice 7c's points"; slice 10 D11, D12; slice 12 §1, §5): discovery,
// builds checked against the app's API, installs and the watcher, and per kind the complete current set of scripts
// (built on first use, updated by every rollout that ships the kind), which its plugin runtime loads and reloads hosts
// with: unchanged plugins as the same facet objects, removed ones left out, a failed build or evaluation keeping the
// plugin's loaded facet. `rollout` runs the app's steps in order (one result per host) and hands the watcher what now
// runs: the facets of the plugins applied on every host of every step.

import {
	awaitWithContext,
	type Context,
	withAbortSignal,
	withCancel,
	withoutAbortSignal,
} from "../../context/index.ts";
import type { Principal } from "../../data/index.ts";
import type { Host, LoadReport, PluginFacet, PluginFailure, ReloadReport } from "../../host/index.ts";
import { Batch, type BatchError } from "../../state/internal.ts";
import type { Watchable } from "../../watch.ts";
import type { BaseInputs } from "./base-inputs.ts";
import { type AppApi, type BuiltFacet, buildFacet } from "./build.ts";
import type { CodeCache } from "./code-cache.ts";
import {
	chooseAmong,
	type Discovery,
	type DiscoveryOptions,
	discoveryIo,
	facetKey,
	facetKeys,
	installedRoot,
	type ListedRoot,
	listPluginRoot,
	mergeRootListings,
	NO_DISCOVERY,
	nameHolders,
	type Plugin,
	type PluginChoice,
	type PluginRoot,
	type PluginsDiscovery,
	type RootDiscovery,
	type RootListing,
	samePlugin,
	stackOf,
} from "./discover.ts";
import type { HostPackages } from "./evaluate.ts";
import type { FacetCache } from "./facet-cache.ts";
import type { HostExports } from "./host-exports.ts";
import { type InstallOptions, installDependencies, installPlugin, type PluginSource } from "./install.ts";
import { createPluginRuntime, PluginError, type PluginRuntime, type PluginScript } from "./runtime.ts";
import { type PluginsState, PluginWatcher } from "./watcher.ts";

/** What `createPlugins` takes. */
export type PluginsOptions = {
	/**
	 * The directories plugins are listed in, in order: the first root's plugin wins a duplicate name (a problem, or, when
	 * both roots are of one `stack`, the later one shadowed). A root marked `required` (`{ path, required: true }`, the
	 * app's own) makes `load` reject when one of its plugins fails (unless `select` chooses otherwise) or discovery
	 * reports a problem in it; one marked `installed` (shipped with the app: changed only by an upgrade, which restarts)
	 * is listed once, never watched and never read at an apply (D26, D210). Every other root is source.
	 */
	readonly roots: readonly PluginRoot[];
	/**
	 * The app's API (`{ name: "@acme/app", versions: ["v3", "v2"] }`, newest first): plugins import it at a listed
	 * version, its per-kind modules from their kind only, one version per facet, and never Chord directly. Without one,
	 * plugins import the host packages as listed.
	 */
	readonly api?: AppApi;
	/**
	 * The app's facet kinds (one file per kind in a plugin), each with where its builds run and the host packages they
	 * keep external: `{ server: { platform: "node", hostPackages: ["@earendil-works/chord", "@app/core"] }, … }`.
	 */
	readonly kinds: Readonly<Record<string, KindDefinition>>;
	/**
	 * The server's own base code, files and directories, hashed when the component is created: `base` names each file that
	 * differs from it and each source file new in one of the directories (the app restarts its hosts; Chord restarts
	 * nothing).
	 */
	readonly base?: readonly string[];
	/** Where the app serves browser builds' assets: the URL prefix their imports evaluate to. */
	readonly publicPath?: string;
	/** How `installDependencies` runs npm. */
	readonly install?: InstallOptions;
	/**
	 * A test harness's facet build cache (`FacetCache`): a facet one of the run's processes built is taken from it while
	 * it fits. Production passes none.
	 */
	readonly cache?: FacetCache;
	/** The app's code cache of facet scripts (`CodeCache`): the facets this component loads compile from it. */
	readonly codeCache?: CodeCache;
	/**
	 * The host packages' names as the app's hosts load them (`HostExports`): every build's ES imports of a host package
	 * are checked against them, so a name the package lacks fails the build. One may serve several components (a test
	 * harness's, for its process); without, no host package is checked.
	 */
	readonly hostExports?: HostExports;
	/**
	 * Chooses which discovered plugins load, after every discovery: `found`, the merged discovery before the app's choice
	 * (the candidates, what a more specific root shadows, the problems), read-only; only `found.plugins` are chosen among
	 * (a name two roots have is a problem or a shadow already). An excluded plugin is one discovery did not find, on every
	 * host: never built, no facet of it loaded as that plugin, removed by the next apply that takes it when it runs,
	 * listed in `discovery.excluded` with the reason, and no failure or problem; it still owns its paths (a copy of its
	 * file stays its root's, an edit inside it is no other plugin's). One it does not name loads, required as its root
	 * says. It rejects only when it has no answer (it could not read: out of descriptors) or for what must stop the app
	 * (a required plugin missing, a policy that failed closed): a rejection fails that discovery (the first use's: `load`
	 * rejects with it; an apply's: nothing ships; the next use asks again). A plugin it can judge as bad (an invalid
	 * manifest) is excluded with its reason, not a rejection. It publishes nothing of its own: the app pairs what it
	 * judged with the discovery Chord installed through `discovery.choices`. It reads `found` only: a call of the
	 * component's discovering methods from it waits for itself until the close. Discoveries run one at a time, so its
	 * answers are installed in the order they were asked: the next starts once the one before installed, failed or was
	 * cancelled (its caller's abort ends an active discovery and drops its late answer; a first use's runs in the
	 * component's own context, so a first-use caller's abort ends only its own wait), or the close. A hook that never
	 * settles holds every later discovery until its caller aborts or the component closes. Unlike a folder
	 * `PluginRoot.only` leaves out (not discovered at all), an excluded plugin is listed and owns its paths.
	 */
	readonly select?: (found: Discovery, context: Context) => Promise<ReadonlyMap<string, PluginChoice>>;
	/** The watcher cannot watch (reported once), and the marks' watch listeners that threw. */
	readonly onError: (error: PluginsError) => void;
};

/**
 * Whether an app accepts the install at install top `top` as done (`Plugins.acceptInstall`), judged with `sharers`, the
 * plugins installing there (excluded ones too) as one discovery read them.
 */
export type AcceptInstall = (top: string, sharers: readonly Plugin[], context: Context) => Promise<boolean>;

/** One facet kind: Node or browser builds, and the host packages (by specifier) its builds keep external. */
export type KindDefinition = { readonly platform: "node" | "browser"; readonly hostPackages: readonly string[] };

/** What the component reports. */
export type PluginsError =
	| BatchError
	| { readonly kind: "watch_failed"; readonly error: unknown }
	/**
	 * Paths the watcher or discovery could not read for want of descriptors (the process is out of them elsewhere):
	 * their marks stayed as they were, an apply's answer did not count them, a root whose listing met one kept its last
	 * complete listing (D207), and the next scan or discovery reads them again.
	 */
	| { readonly kind: "compare_failed"; readonly paths: readonly string[]; readonly error: unknown };

/**
 * A build of some plugins, plain data (a clone of it reloads the same): every facet of each, the plugins as its
 * discovery saw them by name (what a reload evaluates with), and the plugins no longer discovered (that the discovery
 * before it had, or that a kind's current set still holds: a removal no rollout shipped yet).
 */
export type Built = {
	readonly facets: readonly BuiltFacet[];
	readonly plugins: Readonly<Record<string, Plugin>>;
	readonly removed: readonly string[];
};

/**
 * What a rollout step did on one of its hosts (`host` named by the step): `reloaded` with its reload's report;
 * `stopped` when the host stopped cleanly during the step (it gets the current set at its next start); `failed` when
 * it crashed or its reload failed (every plugin of the step's kinds in the build counts as failed there).
 */
export type RolloutHost =
	| { readonly kind: "reloaded"; readonly host: string; readonly report: ReloadReport }
	| { readonly kind: "stopped"; readonly host: string }
	| { readonly kind: "failed"; readonly host: string; readonly error: unknown };

/** What a rollout step does: reloads its hosts with the facets of its kinds, one result per host (D12). */
export type RolloutStep = {
	readonly name: string;
	readonly kinds: readonly string[];
	reload(built: Built, context: Context): Promise<{ readonly hosts: readonly RolloutHost[] }>;
};

/** What a rollout did: each step's hosts in order, and the step it stopped at (rejected), if it stopped. */
export type RolloutResult = {
	readonly steps: readonly { readonly name: string; readonly hosts: readonly RolloutHost[] }[];
	readonly stopped: { readonly step: string; readonly error: unknown } | undefined;
};

/** What an apply answers: its rollout, and the base files changed since the start (restart needed), in order. */
export type AppliedChanges = RolloutResult & { readonly restartNeeded: readonly string[] };

/** The plugins component. */
export interface Plugins {
	/**
	 * The marks: `{ dirty, install, set, base }`, a JSON watchable computed by comparing disk with what runs; `base`
	 * names the changed base files as the file watcher's scans left them (following it reads nothing).
	 */
	readonly state: Watchable<PluginsState>;
	/**
	 * The plugins of the last discovery: the chosen ones in `plugins`, the excluded ones in `excluded` (`select`), those a
	 * more specific root shadows in `shadowed`.
	 */
	readonly discovery: PluginsDiscovery;
	/**
	 * Builds every facet of `names` (and of plugins chosen since the last build, or that build otherwise now: moved, won
	 * by another root, required otherwise; discovery runs again first, in full but an installed root's, D191, through the
	 * watcher's limiter until the close, D207, `select` asked again): plain data. It changes no current set: a rollout
	 * ships it. A plugin whose last build copied a file of a plugin no longer discovered is marked dirty and built too:
	 * it fails naming the file and keeps its loaded facet. A `Built` reflects the discovery it was made from: an app
	 * serializes its direct calls of `build`, `rollout` and `reload` with its applies and never ships a `Built` after a
	 * later discovery excluded one of its plugins (that would bring it back until the next apply taking it).
	 */
	build(names: readonly string[], context: Context): Promise<Built>;
	/**
	 * The complete current set of `kind`: every chosen plugin's facet of it (built on first use, once for every first use
	 * at once, from the latest discovery), as the last rollout or reload shipping `kind` left it; what a worker starts
	 * with.
	 */
	scripts(kind: string, context: Context): Promise<readonly PluginScript[]>;
	/**
	 * `kind`'s current set now, synchronously (`undefined` before its first use): a rollout step reads it as the rollout
	 * applied its build, before another rollout can change it.
	 */
	current(kind: string): readonly PluginScript[] | undefined;
	/**
	 * Loads `host` with `kind`'s current set, evaluated with `modules` (the host packages, this process's instances, by
	 * specifier; kept for the host's reloads), and `core` (the app's own facets): a plugin whose build or evaluation
	 * fails is left out and reported with the host's report. A required plugin failing (`Plugin.required`: the app's
	 * choice, else its root's), and a problem discovery reported in a required root (missing, an invalid package, a name
	 * another root has), reject the load with a `PluginError` once the host's load settled.
	 */
	load<P extends Principal>(
		host: Host<P>,
		options: { readonly kind: string; readonly core: readonly PluginFacet<P>[]; readonly modules: HostPackages },
		context: Context,
	): Promise<LoadReport>;
	/**
	 * Applies `built` to the current set of `host`'s kind (loaded by `load`) and reloads `host` with that complete set,
	 * after its earlier reloads (`PluginRuntime.reload`). The host's report. What runs of the facets it took elsewhere is
	 * not known: their plugins stay dirty until a rollout ships them everywhere. Never with a `Built` made before a
	 * later discovery excluded one of its plugins (`build`).
	 */
	reload<P extends Principal>(host: Host<P>, built: Built, context: Context): Promise<ReloadReport>;
	/** An in-process rollout step named `name`: `reload(host, built)`, one host named `name`. */
	step<P extends Principal>(name: string, host: Host<P>): RolloutStep;
	/**
	 * Runs `steps` in order with `built`, applying it to the current set of each step's kinds right before that step,
	 * and stops at one that rejects; failed plugins and hosts do not stop it. The facets of the built plugins applied on
	 * every host of every step (not failed on any, every built kind of theirs shipped by a step) become what runs of
	 * them; the others stay dirty until a rollout ships them everywhere, as do all it shipped when it stops, or when it
	 * was given a copy of a build (no build the watcher knows). Never with a `Built` made before a later discovery
	 * excluded one of its plugins (`build`).
	 */
	rollout(steps: readonly RolloutStep[], built: Built, context: Context): Promise<RolloutResult>;
	/**
	 * Builds the dirty plugins and rolls them out with `steps`, one apply at a time: a call starts once the previous
	 * one ended (a later build rolled out before an earlier one would leave the older code deployed, nothing dirty). It
	 * first verifies (`PluginWatcher.verify`: every watched directory scanned, every file what runs read read again):
	 * every save completed before its turn counts, whatever events were delivered and whatever the files' stamps say.
	 * A caller whose context aborts while it waits or verifies stops and its build never starts; the next call still
	 * waits for the one before. A facet of its build that a newer build replaced meanwhile (a worker's first use) is not
	 * shipped, and its plugin stays dirty while that facet is discovered. It answers the rollout and the base files
	 * changed (`restartNeeded`, as `changedBase` names them, after this apply's verify); once the rollout ran it never
	 * rejects.
	 */
	apply(steps: readonly RolloutStep[], context: Context): Promise<AppliedChanges>;
	/**
	 * `apply`, for the plugins whose Chord names `which` takes (a switch: `(name) => name === "ssh"`; a source: its
	 * link's name and the names below it): queued with `apply`, it verifies, discovers (`select` asked again), builds each
	 * taken plugin that is dirty, new or builds otherwise now, and removes each taken name that still runs and is no
	 * longer chosen or found. Other plugins are neither built nor removed: their marks stay for the next apply. The one
	 * limit: a kind's first set, made at its first use (the first worker, or this apply's step of a kind not used yet),
	 * takes every chosen plugin of it from the latest discovery (a facet built earlier reused, its edit since pending).
	 */
	applyOnly(
		which: (name: string) => boolean,
		steps: readonly RolloutStep[],
		context: Context,
	): Promise<AppliedChanges>;
	/**
	 * Installs chosen plugin `name`'s dependencies at its package's install top (`installDependencies`), then credits
	 * them: what every plugin sharing that top installs from (an excluded one too) counts as installed as the discovery
	 * before it read it (an edit made while it ran still asks again; a plugin found at another directory since keeps its
	 * own record). The chosen plugins installing at that top when it ends are dirty, as is every running facet that
	 * bundled a package from it; an excluded sharer gets the credit, no mark.
	 */
	installDependencies(name: string, context: Context): Promise<void>;
	/**
	 * Accepts installs someone else ran (an author's own `npm install` in their folder, which nothing under
	 * `node_modules` being watched can show): one discovery, then for each install top a plugin of it (chosen or
	 * excluded) asks an install for, by the bytes that discovery read, `accept` judges with every plugin sharing that top
	 * as it read them; each top it accepts is credited as `installDependencies` credits (its sharers' bytes as read
	 * count as installed, its chosen sharers and every running facet that bundled from it dirty), so the next apply
	 * builds them from `node_modules` as it is then. One verify after: an edit made since that discovery asks again. The
	 * caller's abort or the close rejects it at once, also while a judge runs: no judge starts after it, and the tops
	 * credited before it stay credited. A `chord.external` package a facet loaded stays in Node's module cache: only a
	 * new process loads its new version.
	 */
	acceptInstall(accept: AcceptInstall, context: Context): Promise<void>;
	/**
	 * Adds a running base artifact's record (a base bundle's `inputs`, beside `base`): `base` names each of its files
	 * that differs from the bytes it read or is gone; each is compared once a scan saw it (settles then).
	 * Files under `node_modules` are never watched.
	 */
	watchBase(inputs: BaseInputs): Promise<void>;
	/**
	 * The files `base` names now: a recorded base file that differs from the bytes a running base artifact read (or
	 * is gone), and a source file new in one of the `base` directories, in order, after a verify (every save completed
	 * before the call counts). What an app answers as "restart needed". The marks' `base` is the same list as the scans
	 * left it, without the verify. Rejects at `context`'s abort, and at the component's close while its verify runs;
	 * called once closed, it answers what the watcher knew at its close, reading nothing.
	 */
	changedBase(context: Context): Promise<readonly string[]>;
	/**
	 * Installs new plugins from git or npm into `root`, one of the roots (`installPlugin`), and marks `set`: the next
	 * build discovers and builds them. Returns their names.
	 */
	installPlugin(source: PluginSource, root: string, context: Context): Promise<readonly string[]>;
	/**
	 * Stops the watcher and ends the component's work under way: a first making of a kind's set, a discovery (no call
	 * of it starts after the close, and its caller stops waiting).
	 */
	close(): void;
}

/** Creates the plugins component (and its plugin runtime) and starts the watcher. Discovery runs at first use. */
export function createPlugins(options: PluginsOptions, context: Context): Plugins {
	return new PluginsComponent(options, context);
}

/** What `build` and `apply` take of the plugins: every one. */
const EVERY_PLUGIN: (name: string) => boolean = () => true;

class PluginsComponent implements Plugins {
	readonly #options: PluginsOptions;
	readonly #watcher: PluginWatcher;
	readonly #runtime: PluginRuntime;
	#discovery: PluginsDiscovery = NO_DISCOVERY;
	#discovered = false;
	/** The first discovery while under way: every first use meanwhile waits for it, none lists again (D207). */
	#first: Promise<void> | undefined;
	/**
	 * Each root's last complete listing, by its index in `roots`: what a root whose listing found no descriptor keeps
	 * (D207).
	 */
	#listings: readonly ListedRoot[] = [];
	/**
	 * Each installed root's listing, by its index in `roots`, made once (in the component's own context, shared while
	 * under way, dropped when it failed or found no descriptor): an installed root changes only by an upgrade, which
	 * restarts (D26), so no later discovery reads it again (D191, D210).
	 */
	readonly #installed = new Map<number, Promise<RootListing>>();
	/** The latest build of every (plugin, kind) built so far, by `facetKey`. */
	readonly #built = new Map<string, BuiltFacet>();
	/**
	 * The latest build started of every (plugin, kind), by `facetKey`: only it publishes what it built (the
	 * cache above, the watcher's record), so a late, older build never replaces a newer one's or revives a facet
	 * discovery forgot (D122).
	 */
	readonly #latest = new Map<string, number>();
	/** The number the next build started takes. */
	#builds = 0;
	/** The current set of each kind used so far, by plugin name. */
	readonly #current = new Map<string, Map<string, PluginScript>>();
	/** Each kind's first set while it is made: every first use meanwhile waits for the same builds. */
	readonly #making = new Map<string, Promise<Map<string, PluginScript>>>();
	/** The kind each loaded host was loaded with, held as long as the host is. */
	readonly #kinds = new WeakMap<object, string>();
	/** The latest apply, settled to nothing: the next one starts after it. */
	#applying: Promise<void> = Promise.resolve();
	/** The latest discovery, settled to nothing: the next one starts after it. */
	#discovering: Promise<void> = Promise.resolve();
	/** The component's own work (a first making), not any caller's: it ends at `close`. */
	readonly #own: { readonly context: Context; readonly cancel: (reason?: unknown) => void };

	constructor(options: PluginsOptions, context: Context) {
		this.#options = options;
		this.#own = withCancel(withoutAbortSignal(context));
		this.#runtime = createPluginRuntime(options.codeCache === undefined ? {} : { codeCache: options.codeCache });
		const batch = new Batch((error) => options.onError(error), undefined);
		this.#watcher = new PluginWatcher(
			{
				roots: options.roots,
				base: options.base ?? [],
				kinds: Object.keys(options.kinds),
				failed: (error) => options.onError({ kind: "watch_failed", error }),
				compareFailed: (paths, error) => options.onError({ kind: "compare_failed", paths, error }),
			},
			batch,
		);
	}

	get state(): Watchable<PluginsState> {
		// Its value is a `PluginsState`.
		return this.#watcher as unknown as Watchable<PluginsState>;
	}

	get discovery(): PluginsDiscovery {
		return this.#discovery;
	}

	build(names: readonly string[], context: Context): Promise<Built> {
		return this.#build(names, EVERY_PLUGIN, context);
	}

	/**
	 * `build`, for the plugins whose names `which` takes: only they are built (named, new, read a gone plugin's file, or
	 * building otherwise now) or named removed; the others keep their marks.
	 */
	async #build(names: readonly string[], which: (name: string) => boolean, context: Context): Promise<Built> {
		// `before`: the chosen plugins as of the call (an apply's dirty marks were computed from them), taken before any
		// discovery, a concurrent one's too, can replace them: a plugin another discovery found otherwise meanwhile still
		// builds otherwise now.
		const before = this.#watcher.plugins;
		const made = new Set(this.#current.keys());
		// Discovery runs again in full (an installed root's kept): whatever discovery would find, a build finds, whatever
		// events came (D191).
		const now = (await this.#discover(context)).plugins;
		// A kind's first set made while this build waited for its discovery came from a discovery in between, which
		// `before` doesn't show: what it holds otherwise than `now` builds too.
		const fresh = [...this.#current].filter(([kind]) => !made.has(kind));
		const kept = new Set(now.map((plugin) => plugin.name));
		// Removed: what the last discovery had, and what still runs (a removal an earlier rollout did not deliver).
		const removed = [...new Set([...before.keys(), ...this.#watcher.running()])].filter(
			(name) => !kept.has(name) && which(name),
		);
		// What copied a file of a removed plugin builds again (marked at the discovery that found it gone, this one or an
		// earlier one, until a build of it runs): else it keeps running code the app no longer has.
		const readers = this.#watcher.readers();
		// A plugin that builds otherwise now is built again too: its files moved (a single file became a directory, a
		// facet file came or went), another root wins it (its import rules are that root's), or the app made it required
		// or not (a host's `load` reads the record).
		const wanted = now.filter((plugin) => {
			if (!which(plugin.name)) return false;
			const previous = before.get(plugin.name);
			return (
				names.includes(plugin.name) ||
				readers.includes(plugin.name) ||
				previous === undefined ||
				!samePlugin(previous, plugin) ||
				fresh.some(([kind, set]) => heldOtherwise(set, kind, plugin))
			);
		});
		const facets = await Promise.all(
			wanted.flatMap((plugin) => Object.keys(plugin.facets).map((kind) => this.#buildOne(plugin, kind, context))),
		);
		const plugins = Object.fromEntries(wanted.map((plugin) => [plugin.name, plugin]));
		return { facets, plugins, removed };
	}

	async scripts(kind: string, context: Context): Promise<readonly PluginScript[]> {
		return [...(await this.#set(kind, context)).values()];
	}

	current(kind: string): readonly PluginScript[] | undefined {
		const set = this.#current.get(kind);
		return set === undefined ? undefined : [...set.values()];
	}

	async load<P extends Principal>(
		host: Host<P>,
		options: { readonly kind: string; readonly core: readonly PluginFacet<P>[]; readonly modules: HostPackages },
		context: Context,
	): Promise<LoadReport> {
		const { kind, core, modules } = options;
		const scripts = await this.scripts(kind, context);
		this.#kinds.set(host, kind);
		// A required root guarantees its listing: what discovery reported in one (missing, an invalid package) is as fatal
		// as a required plugin that failed; which plugins are required is each record's (`Plugin.required`).
		const problems = this.#discovery.problems.filter(({ required }) => required);
		let report: LoadReport;
		try {
			report = await this.#runtime.load(host, { kind, core, scripts, modules }, context);
		} catch (error) {
			if (!(error instanceof PluginError)) throw error;
			// The host's load settled: what it loaded runs there (an addition no host had taken among it).
			this.#watcher.reached(loaded(scripts, error.failed));
			if (problems.length === 0) throw error;
			throw new PluginError(error.required, error.failed, problems);
		}
		this.#watcher.reached(loaded(scripts, report.failed));
		if (problems.length > 0) throw new PluginError([], report.failed, problems);
		return report;
	}

	async reload<P extends Principal>(host: Host<P>, built: Built, context: Context): Promise<ReloadReport> {
		const kind = this.#kinds.get(host);
		if (kind === undefined) throw new Error("plugins.reload: the host was not loaded by this component");
		const set = await this.#set(kind, context);
		// Applied and read in one step: two reloads started together each pass the set their own build made.
		ship(set, kind, built);
		this.#watcher.sets(this.#members());
		// One host reloaded alone: what runs elsewhere of the facets it took is not known.
		this.#watcher.notRunning(built.facets.filter(({ facet }) => facet === kind));
		// The scripts this reload passes, kept: another reload may change the set while this one runs.
		const given = [...set.values()];
		let report: ReloadReport;
		try {
			report = await this.#runtime.reload(host, given, context);
		} catch (error) {
			// It may have committed before it rejected: what it passed may run on the host.
			this.#watcher.reached(given.map(({ built: script }) => script));
			throw error;
		}
		this.#watcher.reached(taken(given, [report]));
		return report;
	}

	step<P extends Principal>(name: string, host: Host<P>): RolloutStep {
		const kind = this.#kinds.get(host);
		if (kind === undefined) throw new Error("plugins.step: the host was not loaded by this component");
		return {
			name,
			kinds: [kind],
			reload: async (built, context) => ({
				hosts: [{ kind: "reloaded", host: name, report: await this.reload(host, built, context) }],
			}),
		};
	}

	rollout(steps: readonly RolloutStep[], built: Built, context: Context): Promise<RolloutResult> {
		return this.#rollout(steps, built, () => false, context);
	}

	/**
	 * `rollout`, leaving out at each step the facets `superseded` says a newer build replaced (apply's own builds): they
	 * are not shipped, and their plugins stay dirty while discovered, with a retry mark if they had none (also when a
	 * step stops the rollout; a forgotten one is never dirtied again).
	 */
	async #rollout(
		steps: readonly RolloutStep[],
		built: Built,
		superseded: (facet: BuiltFacet) => boolean,
		context: Context,
	): Promise<RolloutResult> {
		const done: { readonly name: string; readonly hosts: readonly RolloutHost[] }[] = [];
		const outcome: RolloutOutcome = {
			failed: new Set(),
			shipped: new Set(),
			undelivered: new Set(),
			reached: new Set(),
			left: new Set(),
		};
		for (const step of steps) {
			let shipping: Built | undefined;
			let hosts: readonly RolloutHost[];
			// The complete sets of the step's kinds as it is given them: a host reloads with its kind's whole set.
			let given: readonly PluginScript[] = [];
			try {
				const sets = [];
				for (const kind of step.kinds) sets.push({ kind, set: await this.#set(kind, context) });
				shipping = withoutSuperseded(built, superseded, outcome.left);
				for (const { kind, set } of sets) ship(set, kind, shipping);
				this.#watcher.sets(this.#members());
				given = sets.flatMap(({ set }) => [...set.values()]);
				hosts = (await step.reload(shipping, context)).hosts;
				// What a host reports it added or changed reached it, this build's facets or not.
				this.#watcher.reached(taken(given, reportsOf(hosts)));
			} catch (error) {
				// Stopped: what this step shipped may run on its hosts or not, and so may anything of the sets it was
				// given (a host may have committed its reload before the step threw).
				const uncertain = shipping?.facets.filter(({ facet }) => step.kinds.includes(facet)) ?? [];
				this.#watcher.reached(given.map(({ built: script }) => script));
				this.#stopped(built, outcome, uncertain);
				return { steps: done, stopped: { step: step.name, error } };
			}
			recordStep(step, shipping, hosts, built, outcome);
			done.push({ name: step.name, hosts });
		}
		this.#handOver(built, outcome);
		return { steps: done, stopped: undefined };
	}

	/**
	 * A rollout of `built` stopped at a step that shipped `uncertain`: the facets the steps before shipped stay dirty,
	 * those their hosts took or this step shipped may run somewhere (`notRunning`), the others ran nowhere; a facet left
	 * out so far still needs its retry mark.
	 */
	#stopped(built: Built, outcome: RolloutOutcome, uncertain: readonly BuiltFacet[]): void {
		const unsure = new Set(uncertain);
		const before = built.facets.filter(({ facet }) => outcome.shipped.has(facet));
		this.#watcher.notRunning([...before.filter((facet) => outcome.reached.has(facet)), ...uncertain]);
		this.#watcher.ranNowhere(before.filter((facet) => !outcome.reached.has(facet) && !unsure.has(facet)));
		this.#retryLeft(outcome.left);
	}

	/**
	 * A rollout of `built` ran every step: the facets of the plugins applied everywhere become what runs, the others stay
	 * dirty (those a host took may run somewhere, the others ran nowhere), and what no longer runs in the kinds delivered
	 * to every host goes.
	 */
	#handOver(built: Built, outcome: RolloutOutcome): void {
		const { failed, shipped, undelivered, reached, left } = outcome;
		// A plugin with a built kind no step shipped is not applied everywhere it runs: it stays dirty (a failed build
		// holds the watcher's retry mark). So does one whose facet a newer build superseded, while discovered.
		for (const { plugin, facet } of built.facets) if (!shipped.has(facet)) failed.add(plugin);
		for (const plugin of this.#retryLeft(left)) failed.add(plugin);
		// What every host runs now: the facets of the plugins applied everywhere become their running records (a copy of
		// a build has no build the watcher knows: what runs of it is not known). Own properties only, as `ship` takes
		// them: a plugin may be named like one of `Object.prototype`'s.
		const runs = built.facets
			.filter((facet) => !failed.has(facet.plugin) && !left.has(facet) && Object.hasOwn(built.plugins, facet.plugin))
			.map((facet) => ({ plugin: built.plugins[facet.plugin]!, built: facet }));
		this.#watcher.adopted(runs);
		const notRun = built.facets.filter((facet) => failed.has(facet.plugin));
		this.#watcher.notRunning(notRun.filter((facet) => reached.has(facet)));
		this.#watcher.ranNowhere(notRun.filter((facet) => !reached.has(facet)));
		// What no longer runs in the kinds delivered to every host (a host that stopped takes the current set at its next
		// start): removed plugins, and kinds a plugin was rebuilt without. A removal not delivered keeps its records: the
		// plugin stays dirty, and the next build names it removed again.
		const gone: string[] = [];
		for (const kind of shipped) {
			if (undelivered.has(kind)) continue;
			for (const name of built.removed) gone.push(facetKey(name, kind));
			for (const [name, plugin] of Object.entries(built.plugins))
				if (plugin.facets[kind] === undefined && !failed.has(name)) gone.push(facetKey(name, kind));
		}
		this.#watcher.retired(gone);
	}

	/**
	 * The plugins in each kind's current set, by kind: what runs somewhere (a removal not shipped everywhere among them),
	 * and what a made kind lacks.
	 */
	#members(): Map<string, ReadonlySet<string>> {
		return new Map([...this.#current].map(([kind, set]) => [kind, new Set(set.keys())]));
	}

	/**
	 * The plugins of the facets `left` out as superseded that discovery still has (a forgotten one is never dirtied
	 * again), each given a retry mark: a plugin first discovered by the build had no mark to keep (a newer one is kept).
	 */
	#retryLeft(left: ReadonlySet<BuiltFacet>): string[] {
		if (left.size === 0) return [];
		const facets = facetKeys(this.#discovery);
		const plugins = [...left]
			.filter(({ plugin, facet }) => facets.has(facetKey(plugin, facet)))
			.map(({ plugin }) => plugin);
		this.#watcher.retry(plugins);
		return plugins;
	}

	apply(steps: readonly RolloutStep[], context: Context): Promise<AppliedChanges> {
		return this.#apply(EVERY_PLUGIN, steps, context);
	}

	applyOnly(
		which: (name: string) => boolean,
		steps: readonly RolloutStep[],
		context: Context,
	): Promise<AppliedChanges> {
		return this.#apply(which, steps, context);
	}

	/** `apply` for the plugins whose names `which` takes (`applyOnly`), on the one queue. */
	#apply(which: (name: string) => boolean, steps: readonly RolloutStep[], context: Context): Promise<AppliedChanges> {
		const previous = this.#applying;
		const applied = awaitWithContext(previous, context)
			// Aborted as its turn came (the wait resolved first): rejected as a wait is, nothing built.
			.then(() => awaitWithContext(Promise.resolve(), context))
			.then(async () => {
				// Until its rollout starts the component's close ends it too: nothing rolls out after the close.
				// `withCancel` gives its context a signal.
				const own = this.#own.context.abortSignal!;
				const live = withAbortSignal(own, context);
				await this.#watcher.verify(live);
				const built = await this.#build(this.state.value.dirty.filter(which), which, live);
				own.throwIfAborted();
				// A facet of this build that a newer build replaced meanwhile (a worker's first use) is not the latest: its
				// cache entry is the newer one's, or gone with its plugin.
				const superseded = (facet: BuiltFacet) => this.#built.get(facetKey(facet.plugin, facet.facet)) !== facet;
				const result = await this.#rollout(steps, built, superseded, context);
				return { ...result, restartNeeded: this.#watcher.changedBaseNow() };
			});
		// A caller that stopped waiting ran nothing: the next one waits for the apply before it.
		this.#applying = Promise.allSettled([previous, applied]).then(() => {});
		return applied;
	}

	watchBase(inputs: BaseInputs): Promise<void> {
		return this.#watcher.recordBase(inputs);
	}

	changedBase(context: Context): Promise<readonly string[]> {
		return this.#watcher.changedBase(context);
	}

	async installDependencies(name: string, context: Context): Promise<void> {
		// A discovery first, so the install counts the bytes on disk as installed (not an older discovery's), and a change
		// after its reads asks again.
		const discovery = await this.#discover(context);
		const plugin = discovery.plugins.find((each) => each.name === name);
		if (plugin === undefined) throw new Error(`plugins.installDependencies: no plugin "${name}"`);
		await installDependencies(plugin, context, this.#options.install);
		const top = plugin.package?.top;
		if (top === undefined) return;
		// Committed before anything the caller may stop waiting for: the install happened. Its sharers as this discovery
		// read them, excluded ones too: a later discovery's bytes were not installed. Then the package files are read
		// again whatever their stamps: an edit made while the install ran asks again, the bytes it installed do not.
		this.#watcher.installed(top, sharersOf(discovery).get(top) ?? []);
		await this.#watcher.verify(context);
	}

	async acceptInstall(accept: AcceptInstall, context: Context): Promise<void> {
		// The caller's abort or the close ends the wait on a judge, as on the discovery: no judge starts after it.
		const live = withAbortSignal(this.#own.context.abortSignal!, context);
		const discovery = await this.#discover(context);
		let credited = false;
		for (const [top, sharers] of sharersOf(discovery)) {
			if (!sharers.some((plugin) => this.#watcher.asksInstallAsFound(plugin))) continue;
			live.abortSignal?.throwIfAborted();
			if (!(await awaitWithContext(accept(top, sharers, live), live))) continue;
			// Committed at once, as an install's credit: a caller going away after the judgement loses none of it.
			this.#watcher.installed(top, sharers);
			credited = true;
		}
		// An edit made since the discovery read the package files asks again (as after an install).
		if (credited) await this.#watcher.verify(context);
	}

	async installPlugin(source: PluginSource, root: string, context: Context): Promise<readonly string[]> {
		const roots = this.#options.roots.map((each) => (typeof each === "string" ? each : each.path));
		if (!roots.includes(root)) throw new Error(`plugins.installPlugin: ${root} is not one of the roots`);
		const options = { ...this.#options.install, roots: this.#options.roots };
		const names = await installPlugin(source, root, Object.keys(this.#options.kinds), context, options);
		this.#watcher.added();
		return names;
	}

	close(): void {
		this.#watcher.close();
		this.#own.cancel(new Error("plugins: the component closed"));
	}

	/**
	 * Discovers the plugins again (`#discoverNow`), one discovery at a time: it starts once the one before it installed
	 * or failed, so the app's answers are installed in the order they were asked. A caller whose context aborts, or the
	 * close, ends its discovery (an active one publishes nothing, a late answer of `select` is dropped) or its wait; a
	 * discovery queued after it still waits for the one before to settle. Answers the discovery installed.
	 */
	#discover(context: Context): Promise<PluginsDiscovery> {
		// `withCancel` gives its context a signal.
		const live = withAbortSignal(this.#own.context.abortSignal!, context);
		const previous = this.#discovering;
		const current = awaitWithContext(previous, live).then(() => this.#discoverNow(live));
		this.#discovering = Promise.allSettled([previous, current]).then(() => {});
		return current;
	}

	/**
	 * Discovers the plugins again in `live` (the caller's context and the close), every root listed but an installed one
	 * (listed once, D191, D210), each call through the watcher's limiter, and asks the app's `select`; the changes of the
	 * plugin set seen until now clear. A root whose listing found no descriptor keeps its last complete listing, and its
	 * path is reported once (`compare_failed`), and the set mark stays (what it stands for may be in that root); one with
	 * none yet fails the discovery (the next use tries again, D207); so does `select` rejecting. An abort ends it: no
	 * call starts after it, the caller's wait ends, nothing is published (a late answer of `select` neither).
	 */
	async #discoverNow(live: Context): Promise<PluginsDiscovery> {
		// After the roots' first scans: whatever came or went after them, the watcher sees as a change of the set.
		await this.#watcher.treesScanned(live);
		const seen = this.#watcher.discoverySnapshot();
		const { listings, unread, error } = await awaitWithContext(this.#listRoots(live), live);
		live.abortSignal?.throwIfAborted();
		const roots = this.#options.roots;
		const merged = mergeRootListings(
			listings.map((listed, index): RootDiscovery => ({ ...listed, stack: stackOf(roots[index]!) })),
		);
		const select = this.#options.select;
		const choices = select === undefined ? undefined : await awaitWithContext(select(merged, live), live);
		// Aborted or closed as the listings or the choices came in: nothing is published.
		live.abortSignal?.throwIfAborted();
		this.#listings = listings;
		const previous = this.#watcher.plugins;
		const previousOwners = this.#watcher.owners;
		this.#discovery =
			choices === undefined ? { ...merged, excluded: [], choices: undefined } : chooseAmong(merged, choices);
		this.#discovered = true;
		this.#dropBuilds(previous);
		// A root without an answer may hold the change the set mark stands for: it stays (D207).
		this.#watcher.know(this.#discovery, unread.length === 0 ? seen : undefined);
		// Every discovery, a build's or an install's: the running readers of a plugin directory gone are marked.
		this.#watcher.markReaders(previousOwners, this.#watcher.owners);
		if (unread.length > 0) this.#options.onError({ kind: "compare_failed", paths: unread, error });
		return this.#discovery;
	}

	/**
	 * Drops the builds, those under way too, of each facet no longer discovered (its plugin gone, or only its file) and of
	 * each plugin whose record is not `samePlugin` as the one in `previous` (moved, its facet files or package folder
	 * changed, another root's copy winning its name): a facet found again is built anew, and a kind's first set never
	 * pairs a record with another record's build. Sets made already keep their scripts; the plugin is dirty there until
	 * an apply ships it.
	 */
	#dropBuilds(previous: ReadonlyMap<string, Plugin>): void {
		const facets = facetKeys(this.#discovery);
		const drop = (key: string): void => {
			this.#built.delete(key);
			this.#latest.delete(key);
		};
		for (const keys of [this.#built.keys(), this.#latest.keys()])
			for (const key of keys) if (!facets.has(key)) drop(key);
		for (const plugin of this.#discovery.plugins) {
			const before = previous.get(plugin.name);
			if (before === undefined || samePlugin(before, plugin)) continue;
			for (const kind of Object.keys(this.#options.kinds)) drop(facetKey(plugin.name, kind));
		}
	}

	/**
	 * Every root's listing for a discovery in `context` (D207): the last complete one of a root whose listing found no
	 * descriptor, its path in `unread`; rejects when such a root has none yet.
	 */
	async #listRoots(context: Context): Promise<{ listings: ListedRoot[]; unread: string[]; error: unknown }> {
		const io = discoveryIo((call) => this.#watcher.reads.perform(call, context));
		const options = { kinds: Object.keys(this.#options.kinds) };
		const listings: ListedRoot[] = [];
		const unread: string[] = [];
		let error: unknown;
		for (const [index, root] of this.#options.roots.entries()) {
			const listed = installedRoot(root)
				? await this.#installedListing(index, root, options, context)
				: await listPluginRoot(root, options, io, context);
			if (listed.kind === "listed") {
				listings.push(listed.listing);
				continue;
			}
			const last = this.#listings[index];
			if (last === undefined) throw listed.error;
			listings.push(last);
			unread.push(listed.path);
			error = listed.error;
		}
		return { listings, unread, error };
	}

	/**
	 * The listing of installed root `root` (at `index` of `roots`), made at its first use in the component's own context
	 * and kept (D26, D191, D210); one that failed or found no descriptor is dropped (the next discovery lists it again).
	 */
	#installedListing(
		index: number,
		root: PluginRoot,
		options: DiscoveryOptions,
		context: Context,
	): Promise<RootListing> {
		let made = this.#installed.get(index);
		if (made === undefined) {
			const own = this.#own.context;
			const listing = listPluginRoot(
				root,
				options,
				discoveryIo((call) => this.#watcher.reads.perform(call, own)),
				own,
			);
			const drop = (): void => {
				if (this.#installed.get(index) === listing) this.#installed.delete(index);
			};
			listing.then((listed) => {
				if (listed.kind === "unknown") drop();
			}, drop);
			this.#installed.set(index, listing);
			made = listing;
		}
		return awaitWithContext(made, context);
	}

	/**
	 * The first discovery, once: every caller until it ends waits for the same one (it runs in the component's own
	 * context, each caller waiting in its own); a failed one is forgotten, the next use tries again.
	 */
	#discoverFirst(context: Context): Promise<void> {
		if (this.#discovered) return Promise.resolve();
		if (this.#first === undefined) {
			const first = this.#discover(this.#own.context).then(() => {});
			const forget = (): void => {
				if (this.#first === first) this.#first = undefined;
			};
			first.then(forget, forget);
			this.#first = first;
		}
		return awaitWithContext(this.#first, context);
	}

	/**
	 * `kind`'s current set, made at its first use from every chosen plugin's facet of it (built if needed). First
	 * uses at once (a server's start resuming many workers) share one making: each facet is built once, not once per
	 * caller. It runs in the component's own context, each caller waiting in its own: a caller going away fails only its
	 * own wait. A making that failed is forgotten: the next use tries again.
	 */
	async #set(kind: string, context: Context): Promise<Map<string, PluginScript>> {
		const set = this.#current.get(kind);
		if (set !== undefined) return set;
		let making = this.#making.get(kind);
		if (making === undefined) {
			making = this.#makeSet(kind, this.#own.context);
			this.#making.set(kind, making);
			// The one writer adds only when none is there: the making settling is still the one in the map.
			const forget = (): void => void this.#making.delete(kind);
			making.then(forget, forget);
		}
		return awaitWithContext(making, context);
	}

	/**
	 * Makes `kind`'s first set from the latest discovery and keeps it as the current one, unless `context` (the
	 * component's) aborted meanwhile: a close during the making publishes nothing, also when every build it needed was
	 * done already. A discovery published during its builds has it made again from that one (its builds reused).
	 */
	async #makeSet(kind: string, context: Context): Promise<Map<string, PluginScript>> {
		await this.#discoverFirst(context);
		let discovery: PluginsDiscovery;
		let scripts: PluginScript[];
		// A discovery published while the builds ran (a plugin excluded or chosen, another copy, other requiredness): the
		// set is assembled again from it, the builds still valid reused. Else an apply that already read the newer
		// discovery would neither remove nor add what this set carries otherwise.
		do {
			discovery = this.#discovery;
			const plugins = discovery.plugins.filter((plugin) => plugin.facets[kind] !== undefined);
			scripts = await Promise.all(
				plugins.map(async (plugin): Promise<PluginScript> => {
					const built =
						this.#built.get(facetKey(plugin.name, kind)) ?? (await this.#buildOne(plugin, kind, context));
					return { plugin, built };
				}),
			);
			context.abortSignal?.throwIfAborted();
		} while (discovery !== this.#discovery);
		const set = new Map(scripts.map((script) => [script.plugin.name, script]));
		this.#current.set(kind, set);
		// The kind's first set is what its hosts load: its facets run.
		this.#watcher.firstSet(kind, scripts);
		this.#watcher.sets(this.#members());
		return set;
	}

	/**
	 * Builds `plugin`'s facet of `kind`. While it is the latest build started of that facet, the watcher learns what it
	 * used and saw (`PluginWatcher.built`, which looks at the build's paths again) and it is kept as the latest; built
	 * against a discovery that changed meanwhile, it is marked dirty when it copied a file of a plugin that discovery no
	 * longer has. A build that read from a test folder the watcher skipped is made again once that folder is listed. A
	 * superseded or forgotten build only returns its result.
	 */
	async #buildOne(plugin: Plugin, kind: string, context: Context): Promise<BuiltFacet> {
		const { kinds, publicPath, api, hostExports } = this.#options;
		// Discovery finds facet files of the app's kinds only.
		const { platform, hostPackages } = kinds[kind]!;
		const owners = this.#watcher.owners;
		const options = {
			hostPackages,
			platform,
			// Shadowed plugins too: a repository linked into the root stays the root's while another root's copy wins.
			plugins: owners,
			...(api === undefined ? {} : { api }),
			...(publicPath === undefined ? {} : { publicPath }),
			...(hostExports === undefined ? {} : { hostExports }),
		} as const;
		const key = facetKey(plugin.name, kind);
		const build = ++this.#builds;
		this.#latest.set(key, build);
		const cache = this.#options.cache;
		let built: BuiltFacet;
		// Once more when it read from a test folder the watcher skipped: built again with that folder listed.
		for (;;) {
			const start = await this.#watcher.building(plugin, context);
			built = await (cache === undefined
				? buildFacet(plugin, kind, options, context)
				: cache.facet(plugin, kind, options, context));
			if (this.#latest.get(key) !== build) return built;
			if ((await this.#watcher.built(plugin, built, start, context)) === "kept") break;
		}
		// A newer build may have started while the watcher looked again.
		if (this.#latest.get(key) !== build) return built;
		this.#built.set(key, built);
		if (owners !== this.#watcher.owners) {
			// A discovery ran while it built: a plugin it copied a file of may be gone already (`build`'s own check ran
			// before this build said what it used).
			this.#watcher.markReaders(owners, this.#watcher.owners);
		}
		return built;
	}
}

/**
 * Whether `set`, `kind`'s current set, holds `plugin` otherwise than this record: without it though it has a facet of
 * `kind`, with it though it has none (another copy's facet), or as another record (another copy, other requiredness).
 */
function heldOtherwise(set: ReadonlyMap<string, PluginScript>, kind: string, plugin: Plugin): boolean {
	if (plugin.facets[kind] === undefined) return set.has(plugin.name);
	const script = set.get(plugin.name);
	return script === undefined || !samePlugin(script.plugin, plugin);
}

/**
 * The facets of `given` (the complete sets hosts were reloaded with) that their reloads (`reports`) added or changed:
 * a host takes its kind's whole set, so a script shipped earlier that no host took may reach one with any build.
 */
function taken(given: readonly PluginScript[], reports: readonly ReloadReport[]): BuiltFacet[] {
	const names = new Set(reports.flatMap(({ plugins }) => [...plugins.added, ...plugins.changed]));
	return given.flatMap(({ plugin, built }) => (names.has(plugin.name) ? [built] : []));
}

/** The facets of `scripts` a host's load took: all but those it reports `failed`. */
function loaded(scripts: readonly PluginScript[], failed: readonly PluginFailure[]): BuiltFacet[] {
	const left = new Set(failed.map(({ plugin }) => plugin));
	return scripts.flatMap(({ plugin, built }) => (left.has(plugin.name) ? [] : [built]));
}

/** The plugins of `discovery` holding names (chosen and excluded), by the install top of their package. */
function sharersOf(discovery: PluginsDiscovery): Map<string, Plugin[]> {
	const byTop = new Map<string, Plugin[]>();
	for (const plugin of nameHolders(discovery)) {
		const top = plugin.package?.top;
		if (top === undefined) continue;
		const sharers = byTop.get(top);
		if (sharers === undefined) byTop.set(top, [plugin]);
		else sharers.push(plugin);
	}
	return byTop;
}

/** The reports of the hosts that reloaded. */
function reportsOf(hosts: readonly RolloutHost[]): ReloadReport[] {
	return hosts.flatMap((entry) => (entry.kind === "reloaded" ? [entry.report] : []));
}

/**
 * Applies `built` to `set`, `kind`'s current set: its removed plugins and those rebuilt without a facet of `kind` leave
 * it, its facets of `kind` replace theirs.
 */
function ship(set: Map<string, PluginScript>, kind: string, built: Built): void {
	for (const name of built.removed) set.delete(name);
	for (const [name, plugin] of Object.entries(built.plugins)) if (plugin.facets[kind] === undefined) set.delete(name);
	for (const facet of built.facets) {
		// Own properties only: a plugin may be named like one of `Object.prototype`'s (`constructor`).
		if (facet.facet === kind && Object.hasOwn(built.plugins, facet.plugin)) {
			set.set(facet.plugin, { plugin: built.plugins[facet.plugin]!, built: facet });
		}
	}
}

/**
 * `built` without the facets `superseded` says a newer build replaced (each added to `left`); `built` itself when none
 * is.
 */
function withoutSuperseded(built: Built, superseded: (facet: BuiltFacet) => boolean, left: Set<BuiltFacet>): Built {
	const kept = built.facets.filter((facet) => {
		if (!superseded(facet)) return true;
		left.add(facet);
		return false;
	});
	return kept.length === built.facets.length ? built : { ...built, facets: kept };
}

/**
 * What a rollout's steps did so far: the plugins failed somewhere, the kinds shipped, the kinds a host failed in (what
 * the build removes from them is not delivered there), the facets a host took (they may run somewhere), and the facets
 * left out as superseded.
 */
type RolloutOutcome = {
	readonly failed: Set<string>;
	readonly shipped: Set<string>;
	readonly undelivered: Set<string>;
	readonly reached: Set<BuiltFacet>;
	readonly left: Set<BuiltFacet>;
};

/**
 * Records into `outcome` what `step` did with `shipping` (of `built`) on its `hosts`: a facet is taken by a host that
 * reloaded without failing it, or stopped (it takes the current set at its next start); a step with no host has none
 * to fail it (hosts that start load the current set). Each host's failures are read once.
 */
function recordStep(
	step: RolloutStep,
	shipping: Built,
	hosts: readonly RolloutHost[],
	built: Built,
	outcome: RolloutOutcome,
): void {
	for (const kind of step.kinds) outcome.shipped.add(kind);
	const failedOn: ReadonlySet<string>[] = [];
	for (const entry of hosts) {
		if (entry.kind === "reloaded") {
			const names = new Set(entry.report.failed.map(({ plugin }) => plugin));
			for (const name of names) outcome.failed.add(name);
			failedOn.push(names);
		} else if (entry.kind === "failed") {
			for (const plugin of builtOf(built, step.kinds)) outcome.failed.add(plugin);
			for (const kind of step.kinds) outcome.undelivered.add(kind);
		}
	}
	const any = hosts.length === 0 || hosts.some(({ kind }) => kind === "stopped");
	for (const facet of shipping.facets)
		if (step.kinds.includes(facet.facet) && (any || failedOn.some((names) => !names.has(facet.plugin))))
			outcome.reached.add(facet);
}

/** The plugins of `built` with a facet of one of `kinds`. */
function builtOf(built: Built, kinds: readonly string[]): string[] {
	return built.facets.filter(({ facet }) => kinds.includes(facet)).map(({ plugin }) => plugin);
}
