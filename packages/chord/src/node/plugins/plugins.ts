// The plugins component (slice 7c §4, §5; decision "Slice 7c's points"; slice 10 D11, D12; slice 12 §1, §5): discovery,
// builds checked against the app's API, installs and the watcher, and per kind the complete current set of scripts
// (built on first use, updated by every rollout that ships the kind), which its plugin runtime loads and reloads hosts
// with: unchanged plugins as the same facet objects, removed ones left out, a failed build or evaluation keeping the
// plugin's loaded facet. `rollout` runs the app's steps in order (one result per host) and clears the marks of plugins
// applied on every host of every step.

import { access } from "node:fs/promises";
import { join } from "node:path";
import {
	awaitWithContext,
	type Context,
	withAbortSignal,
	withCancel,
	withoutAbortSignal,
} from "../../context/index.ts";
import type { Principal } from "../../data/index.ts";
import type { Host, LoadReport, PluginFacet, ReloadReport } from "../../host/index.ts";
import { Batch, type BatchError } from "../../state/internal.ts";
import type { Watchable } from "../../watch.ts";
import type { BaseInputs } from "./base-inputs.ts";
import { type AppApi, type BuiltFacet, buildFacet } from "./build.ts";
import {
	type Discovery,
	discoverPlugins,
	facetKey,
	facetKeys,
	type Plugin,
	type PluginRoot,
	sameFiles,
} from "./discover.ts";
import type { HostPackages } from "./evaluate.ts";
import { type InstallOptions, installDependencies, installPlugin, type PluginSource } from "./install.ts";
import { createPluginRuntime, PluginError, type PluginRuntime, type PluginScript } from "./runtime.ts";
import { type MarkSnapshot, type PluginsState, PluginWatcher } from "./watcher.ts";

/** What `createPlugins` takes. */
export type PluginsOptions = {
	/**
	 * The directories plugins are listed in, in order: the first root's plugin wins a duplicate name. A root marked
	 * `required` (`{ path, required: true }`, the app's own) makes `load` reject when one of its plugins fails.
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
	 * The server's own base code, files and directories, hashed when the component is created: `base` is set while one
	 * differs from it or a source file is new in one of the directories (the app restarts its hosts; Chord restarts
	 * nothing).
	 */
	readonly base?: readonly string[];
	/** Where the app serves browser builds' assets: the URL prefix their imports evaluate to. */
	readonly publicPath?: string;
	/** How `installDependencies` runs npm. */
	readonly install?: InstallOptions;
	/** The watcher cannot watch (reported once), and the marks' watch listeners that threw. */
	readonly onError: (error: PluginsError) => void;
};

/** One facet kind: Node or browser builds, and the host packages (by specifier) its builds keep external. */
export type KindDefinition = { readonly platform: "node" | "browser"; readonly hostPackages: readonly string[] };

/** What the component reports. */
export type PluginsError =
	| BatchError
	| { readonly kind: "watch_failed"; readonly error: unknown }
	/**
	 * Files the watcher could not read for want of descriptors (the process is out of them elsewhere): their marks
	 * stayed as they were, an apply's answer did not count them, and the next sweep or event reads them again.
	 */
	| { readonly kind: "compare_failed"; readonly paths: readonly string[]; readonly error: unknown };

/**
 * A build of some plugins, plain data (a clone of it reloads the same): every facet of each, the plugins as its
 * discovery saw them by name (what a reload evaluates with), and the plugins no longer discovered.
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
	/** The marks: `{ dirty, install, set, base }`, a JSON watchable. */
	readonly state: Watchable<PluginsState>;
	/** The plugins of the last discovery. */
	readonly discovery: Discovery;
	/**
	 * Builds every facet of `names` (and of plugins discovered since the last build; discovery runs again first when
	 * the plugin set changed, or when a named plugin is unknown to it or its files are gone before the watcher said
	 * so): plain data. It changes no current set: a rollout ships it. A plugin whose last build copied a file of a plugin
	 * no longer discovered is marked dirty and built too: it fails naming the file and keeps its loaded facet.
	 */
	build(names: readonly string[], context: Context): Promise<Built>;
	/**
	 * The complete current set of `kind`: every discovered plugin's facet of it (built on first use, once for every
	 * first use at once), as the last rollout or reload shipping `kind` left it; what a worker starts with.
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
	 * fails is left out and reported with the host's report. A required root's plugin failing, and a problem discovery
	 * reported in a required root (missing, an invalid package, a name another root has), reject the load with a
	 * `PluginError` once the host's load settled.
	 */
	load<P extends Principal>(
		host: Host<P>,
		options: { readonly kind: string; readonly core: readonly PluginFacet<P>[]; readonly modules: HostPackages },
		context: Context,
	): Promise<LoadReport>;
	/**
	 * Applies `built` to the current set of `host`'s kind (loaded by `load`) and reloads `host` with that complete set,
	 * after its earlier reloads (`PluginRuntime.reload`). The host's report.
	 */
	reload<P extends Principal>(host: Host<P>, built: Built, context: Context): Promise<ReloadReport>;
	/** An in-process rollout step named `name`: `reload(host, built)`, one host named `name`. */
	step<P extends Principal>(name: string, host: Host<P>): RolloutStep;
	/**
	 * Runs `steps` in order with `built`, applying it to the current set of each step's kinds right before that step,
	 * and stops at one that rejects; failed plugins and hosts do not stop it. Clears the dirty marks of the built
	 * plugins applied on every host of every step (not failed on any, every built kind of theirs shipped by a step)
	 * that did not change since the build.
	 */
	rollout(steps: readonly RolloutStep[], built: Built, context: Context): Promise<RolloutResult>;
	/**
	 * Builds the dirty plugins and rolls them out with `steps`, one apply at a time: a call starts once the previous
	 * one ended (a later build rolled out before an earlier one would leave the older code deployed, nothing dirty). It
	 * first sweeps every path the watcher tracks (`PluginWatcher.sweep`): every save completed before its turn counts,
	 * whatever events were delivered. A caller whose context aborts while it waits or sweeps stops and its build never
	 * starts; the next call still waits for the one before. A facet of its build that a newer build replaced meanwhile
	 * (a worker's first use) is not shipped, and its plugin stays dirty while that facet is discovered. It answers the
	 * rollout and the base files changed (`restartNeeded`, as `changedBase` names them, after this apply's sweep); once
	 * the rollout ran it never rejects (the base answer waits for the comparisons under way, or the close).
	 */
	apply(steps: readonly RolloutStep[], context: Context): Promise<AppliedChanges>;
	/** Installs plugin `name`'s dependencies (`installDependencies`): its install mark clears, and it is dirty. */
	installDependencies(name: string, context: Context): Promise<void>;
	/**
	 * Adds a running base artifact's record (a base bundle's `inputs`, beside `base`): `base` is set while one of its
	 * files differs from the bytes it read or is gone; each is compared once now (settles once those comparisons did).
	 * Files under `node_modules` are never watched.
	 */
	watchBase(inputs: BaseInputs): Promise<void>;
	/**
	 * The files that set `base` now: a recorded base file that differs from the bytes a running base artifact read (or
	 * is gone), and a source file new in one of the `base` directories, in order, after a sweep of the base paths
	 * (every save completed before the call counts) and the comparisons it and events started. What an app answers as
	 * "restart needed". Rejects at `context`'s abort; at the close it answers what it knows.
	 */
	changedBase(context: Context): Promise<readonly string[]>;
	/**
	 * Installs new plugins from git or npm into `root`, one of the roots (`installPlugin`), and marks `set`: the next
	 * build discovers and builds them. Returns their names.
	 */
	installPlugin(source: PluginSource, root: string, context: Context): Promise<readonly string[]>;
	/** Stops the watcher and aborts a first making of a kind's set still under way. */
	close(): void;
}

/** Creates the plugins component (and its plugin runtime) and starts the watcher. Discovery runs at first use. */
export function createPlugins(options: PluginsOptions, context: Context): Plugins {
	return new PluginsComponent(options, context);
}

class PluginsComponent implements Plugins {
	readonly #options: PluginsOptions;
	readonly #watcher: PluginWatcher;
	readonly #runtime: PluginRuntime;
	#discovery: Discovery = { plugins: [], problems: [], manifests: new Map() };
	#discovered = false;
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
	/** The marks each build started from, held as long as its result is (a rollout given a copy clears none). */
	readonly #snapshots = new WeakMap<Built, MarkSnapshot>();
	/** The latest apply, settled to nothing: the next one starts after it. */
	#applying: Promise<void> = Promise.resolve();
	/** The component's own work (a first making), not any caller's: it ends at `close`. */
	readonly #own: { readonly context: Context; readonly cancel: (reason?: unknown) => void };

	constructor(options: PluginsOptions, context: Context) {
		this.#options = options;
		this.#own = withCancel(withoutAbortSignal(context));
		this.#runtime = createPluginRuntime();
		const batch = new Batch((error) => options.onError(error), undefined);
		this.#watcher = new PluginWatcher(
			{
				roots: options.roots.map((root) => (typeof root === "string" ? root : root.path)),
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

	get discovery(): Discovery {
		return this.#discovery;
	}

	async build(names: readonly string[], context: Context): Promise<Built> {
		const before = new Map(this.#discovery.plugins.map((plugin) => [plugin.name, plugin]));
		const rediscover = !this.#discovered || this.#watcher.needsDiscovery || (await unseen(names, before));
		if (rediscover) await this.#discover(context);
		const now = this.#discovery.plugins;
		const removed = [...before.keys()].filter((name) => !now.some((plugin) => plugin.name === name));
		// What copied a file of a removed plugin builds again: else it keeps running code the app no longer has, its mark
		// latched until someone named it.
		const readers = rediscover ? this.#watcher.markReaders(before.values(), now) : [];
		// A plugin whose files moved (a single file became a directory, a facet file came or went) is built again too.
		const wanted = now.filter((plugin) => {
			const previous = before.get(plugin.name);
			return (
				names.includes(plugin.name) ||
				readers.includes(plugin.name) ||
				previous === undefined ||
				!sameFiles(previous, plugin)
			);
		});
		const snapshot = this.#watcher.snapshot([...wanted.map(({ name }) => name), ...removed]);
		const facets = await Promise.all(
			wanted.flatMap((plugin) => Object.keys(plugin.facets).map((kind) => this.#buildOne(plugin, kind, context))),
		);
		const plugins = Object.fromEntries(wanted.map((plugin) => [plugin.name, plugin]));
		const built: Built = { facets, plugins, removed };
		this.#snapshots.set(built, snapshot);
		return built;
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
		// A required root guarantees its plugins: what discovery reported in one is as fatal as a plugin that failed.
		const problems = this.#discovery.problems.filter(({ required }) => required);
		let report: LoadReport;
		try {
			report = await this.#runtime.load(host, { kind, core, scripts, modules }, context);
		} catch (error) {
			if (!(error instanceof PluginError) || problems.length === 0) throw error;
			throw new PluginError(error.required, error.failed, problems);
		}
		if (problems.length > 0) throw new PluginError([], report.failed, problems);
		return report;
	}

	async reload<P extends Principal>(host: Host<P>, built: Built, context: Context): Promise<ReloadReport> {
		const kind = this.#kinds.get(host);
		if (kind === undefined) throw new Error("plugins.reload: the host was not loaded by this component");
		const set = await this.#set(kind, context);
		// Applied and read in one step: two reloads started together each pass the set their own build made.
		ship(set, kind, built);
		return this.#runtime.reload(host, [...set.values()], context);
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
		const failed = new Set<string>();
		const shipped = new Set<string>();
		const left = new Set<BuiltFacet>();
		for (const step of steps) {
			let hosts: readonly RolloutHost[];
			try {
				const sets = [];
				for (const kind of step.kinds) sets.push({ kind, set: await this.#set(kind, context) });
				const shipping = withoutSuperseded(built, superseded, left);
				for (const { kind, set } of sets) ship(set, kind, shipping);
				hosts = (await step.reload(shipping, context)).hosts;
			} catch (error) {
				// Stopped: no mark clears, but a facet left out so far still needs its retry mark.
				this.#retryLeft(left);
				return { steps: done, stopped: { step: step.name, error } };
			}
			for (const kind of step.kinds) shipped.add(kind);
			for (const entry of hosts) {
				if (entry.kind === "reloaded") for (const { plugin } of entry.report.failed) failed.add(plugin);
				else if (entry.kind === "failed") for (const plugin of builtOf(built, step.kinds)) failed.add(plugin);
			}
			done.push({ name: step.name, hosts });
		}
		// A plugin with a built kind no step shipped is not applied everywhere it runs: it stays dirty (a failed build
		// holds the watcher's retry mark). So does one whose facet a newer build superseded, while discovered.
		for (const { plugin, facet } of built.facets) if (!shipped.has(facet)) failed.add(plugin);
		for (const plugin of this.#retryLeft(left)) failed.add(plugin);
		const snapshot = this.#snapshots.get(built);
		if (snapshot !== undefined) {
			this.#watcher.applied(
				[...snapshot.plugins.keys()].filter((name) => !failed.has(name)),
				snapshot,
			);
		}
		return { steps: done, stopped: undefined };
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
		const previous = this.#applying;
		const applied = awaitWithContext(previous, context)
			// Aborted as its turn came (the wait resolved first): rejected as a wait is, nothing built.
			.then(() => awaitWithContext(Promise.resolve(), context))
			.then(async () => {
				// Until its rollout starts the component's close ends it too: nothing rolls out after the close.
				// `withCancel` gives its context a signal.
				const own = this.#own.context.abortSignal!;
				const live = withAbortSignal(own, context);
				await this.#watcher.sweep(live);
				const built = await this.build(this.state.value.dirty, live);
				own.throwIfAborted();
				// A facet of this build that a newer build replaced meanwhile (a worker's first use) is not the latest: its
				// cache entry is the newer one's, or gone with its plugin.
				const superseded = (facet: BuiltFacet) => this.#built.get(facetKey(facet.plugin, facet.facet)) !== facet;
				const result = await this.#rollout(steps, built, superseded, context);
				return { ...result, restartNeeded: await this.#watcher.changedBaseNow() };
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
		if (!this.#discovered) await this.#discover(context);
		const plugin = this.#discovery.plugins.find((each) => each.name === name);
		if (plugin === undefined) throw new Error(`plugins.installDependencies: no plugin "${name}"`);
		await installDependencies(plugin, context, this.#options.install);
		this.#watcher.installed(name);
	}

	async installPlugin(source: PluginSource, root: string, context: Context): Promise<readonly string[]> {
		const roots = this.#options.roots.map((each) => (typeof each === "string" ? each : each.path));
		if (!roots.includes(root)) throw new Error(`plugins.installPlugin: ${root} is not one of the roots`);
		const options = { ...this.#options.install, kinds: Object.keys(this.#options.kinds), roots: this.#options.roots };
		const names = await installPlugin(source, root, context, options);
		this.#watcher.added();
		return names;
	}

	close(): void {
		this.#watcher.close();
		this.#own.cancel(new Error("plugins: the component closed"));
	}

	/** Discovers the plugins again; the changes of the plugin set and of `package.json`s seen until now clear. */
	async #discover(context: Context): Promise<void> {
		const seen = this.#watcher.discoverySnapshot();
		this.#discovery = await discoverPlugins(
			this.#options.roots,
			{ kinds: Object.keys(this.#options.kinds) },
			context,
		);
		this.#discovered = true;
		// A facet no longer discovered (its plugin gone, or only its file) loses its builds, those under way too: a facet
		// added again is built anew, never served an old build.
		const facets = facetKeys(this.#discovery);
		for (const keys of [this.#built.keys(), this.#latest.keys()]) {
			for (const key of keys) {
				if (facets.has(key)) continue;
				this.#built.delete(key);
				this.#latest.delete(key);
			}
		}
		this.#watcher.know(this.#discovery, seen);
	}

	/**
	 * `kind`'s current set, made at its first use from every discovered plugin's facet of it (built if needed). First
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
	 * Makes `kind`'s first set and keeps it as the current one, unless `context` (the component's) aborted meanwhile: a
	 * close during the making publishes nothing, also when every build it needed was done already.
	 */
	async #makeSet(kind: string, context: Context): Promise<Map<string, PluginScript>> {
		if (!this.#discovered) await this.#discover(context);
		const plugins = this.#discovery.plugins.filter((plugin) => plugin.facets[kind] !== undefined);
		const scripts = await Promise.all(
			plugins.map(async (plugin): Promise<PluginScript> => {
				const built = this.#built.get(facetKey(plugin.name, kind)) ?? (await this.#buildOne(plugin, kind, context));
				return { plugin, built };
			}),
		);
		context.abortSignal?.throwIfAborted();
		const set = new Map(scripts.map((script) => [script.plugin.name, script]));
		this.#current.set(kind, set);
		return set;
	}

	/**
	 * Builds `plugin`'s facet of `kind`. While it is the latest build started of that facet (D122), it is kept as the
	 * latest and the watcher learns what it used; built against a discovery that changed meanwhile, it is marked dirty
	 * when it copied a file of a plugin that discovery no longer has. A superseded or forgotten build only returns its
	 * result.
	 */
	async #buildOne(plugin: Plugin, kind: string, context: Context): Promise<BuiltFacet> {
		const { kinds, publicPath, api } = this.#options;
		// Discovery finds facet files of the app's kinds only.
		const { platform, hostPackages } = kinds[kind]!;
		const options = {
			hostPackages,
			platform,
			kinds: Object.keys(kinds),
			plugins: this.#discovery.plugins,
			...(api === undefined ? {} : { api }),
			...(publicPath === undefined ? {} : { publicPath }),
		} as const;
		const key = facetKey(plugin.name, kind);
		const build = ++this.#builds;
		this.#latest.set(key, build);
		const discovery = this.#discovery;
		const since = this.#watcher.building();
		let built: BuiltFacet | undefined;
		try {
			built = await buildFacet(plugin, kind, options, context);
		} finally {
			const latest = this.#latest.get(key) === build;
			this.#watcher.built(latest ? built : undefined, since);
			if (latest && built !== undefined) this.#built.set(key, built);
		}
		if (this.#latest.get(key) === build && discovery !== this.#discovery) {
			// A discovery ran while it built: a plugin it copied a file of may be gone already (`build`'s own check ran
			// before this build said what it used).
			this.#watcher.markReaders(discovery.plugins, this.#discovery.plugins);
		}
		return built;
	}
}

/**
 * Whether a named plugin changed in a way the watcher has not reported yet (its events lag behind the files, more on
 * some platforms than others): discovery does not know it, or a file discovery found for it is gone. A build of named
 * plugins never trusts the watcher's timing for them.
 */
async function unseen(names: readonly string[], known: ReadonlyMap<string, Plugin>): Promise<boolean> {
	for (const name of names) {
		const plugin = known.get(name);
		if (plugin === undefined) return true;
		const files = [
			...Object.values(plugin.facets),
			...(plugin.layout === "directory" ? [join(plugin.dir, "package.json")] : []),
		];
		for (const file of files) if (!(await exists(file))) return true;
	}
	return false;
}

/** Whether `path` exists. */
const exists = (path: string): Promise<boolean> =>
	access(path).then(
		() => true,
		() => false,
	);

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

/** The plugins of `built` with a facet of one of `kinds`. */
function builtOf(built: Built, kinds: readonly string[]): string[] {
	return built.facets.filter(({ facet }) => kinds.includes(facet)).map(({ plugin }) => plugin);
}
