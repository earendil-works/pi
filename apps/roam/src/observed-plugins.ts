// The one plugins component every caller in the base uses: Chord's `Plugins`, called through and seen after each call.
// Chord replaces its `discovery` with a new object at every discovery, each one judged by the selection's hook before
// Chord installs it (`SelectionHook`: a discovery whose files can't be read is refused, nothing installed); the hook's
// judgement of the installed discovery's choices is taken synchronously whenever the installed discovery changed: after
// each call, before each rollout step reloads, and at each read of the rows. It becomes `ControlPlugins`' rows,
// published only when a row changed, and its folders' claims the selection's last (`adopt`). No polling: a discovery
// happens only inside a call, and every call passes here.
//
// Beside the rows it keeps which folder each kind runs (`AppliedPlugins`): each kind's first set as its baseline, the
// server load's failures dropped. A baseline is named only by the judgement of the discovery whose files its set was
// built from: Chord builds a first set from the files as they are (a save not applied, an apply refused), and a plugin
// with no set holds no mark, so a kind's first take discovers first; when that discovery is refused the kind stays
// without a baseline until a step or a later first take records one (an older judgement's names would label code built
// from other files, for good: such code is no longer dirty). After the close nothing is taken or recorded.
//
// Base files count as changed only when their code changed: each base record is hashed as code beside Chord's record
// and never waited for (a file still being hashed counts as changed). The marks are one value fed by one watch of
// Chord's `state` (started by the first follower, stopped at the close); a file Chord names already is not published
// again when its bytes change once more, so a code edit after an edit that changed no code shows at the next apply:
// the apply path compares afresh once per apply (`changedBaseNow`, its record's `restartNeeded`), and the marks take
// that comparison. Their `restart` (installs only a restart loads: `restartOnly`) is judged on the installed discovery,
// again after each call that installed another. Marks that equal those shown are not published again.

import type { Context } from "@earendil-works/chord/context";
import type {
	AcceptInstall,
	AppliedChanges,
	BaseInputs,
	Built,
	HostPackages,
	PluginChoice,
	PluginScript,
	PluginSource,
	Plugins,
	PluginsDiscovery,
	PluginsState,
	RolloutResult,
	RolloutStep,
} from "@earendil-works/chord/plugins";
import type { WatchHandle } from "@earendil-works/chord/watch";
import {
	BACKGROUND_CONTEXT,
	type ConfigSource,
	type FailedPlugin,
	type FollowAttach,
	type Host,
	type LoadReport,
	type PluginFacet,
	type PluginManifest,
	type PluginMarks,
	type PluginName,
	type PluginPath,
	type PluginRow,
	type PluginSwitch,
	type PluginVerdict,
	type Principal,
	type ProblemRow,
	type ReloadReport,
	type Watchable,
} from "@earendil-works/pi-roam/v1";
import type { DiscoveryRows } from "@earendil-works/pi-roam/v1/server";
import { restartOnly } from "./accepted-installs.ts";
import { type AppliedIdentity, AppliedPlugins, type NameOf } from "./applied-plugins.ts";
import { BaseCodeChanges } from "./base-code-changes.ts";
import { FollowedValue } from "./followed-value.ts";
import type { PluginFailures } from "./plugin-failures.ts";
import { sameRequiresFrom } from "./plugin-manifest.ts";
import { type PluginRows, pluginRows } from "./plugin-rows.ts";
import { folderKey, type SelectionSnapshot } from "./plugin-selection.ts";

/** The selection's hook as this component reads it (`SelectionHook`). */
type Judgements = {
	/** The judgement that answered `choices`: what Chord installed with them. */
	of(choices: ReadonlyMap<string, PluginChoice>): SelectionSnapshot | undefined;
	/**
	 * Takes the installed discovery's judgement (as `of` answered it: its discovery the object the hook judged, not
	 * Chord's installed copy) as the last: its claims as the folders', its roots as the installed ones.
	 */
	adopt(snapshot: SelectionSnapshot): void;
	/** Takes the installed discovery's required plugins as delivered to the running hosts: its rollout began. */
	delivered(): void;
};

/** No folder claims a name: before any judgement. */
const NO_NAMES: NameOf = () => null;

/** Chord's plugins component, seen after each call: its discovery judged as rows, and the page's first web scripts. */
export class ObservedPlugins implements Plugins {
	readonly #inner: Plugins;
	readonly #failures: PluginFailures;
	readonly #judgements: Judgements;
	/** The installed discovery's judgement (Chord's empty first discovery's: no rows): what the rows are. */
	#snapshot: SelectionSnapshot;
	/** The name each folder of `#snapshot` claims: what a baseline of a set built from its discovery is named by. */
	#names: NameOf = NO_NAMES;
	/** The names of the judgement the last rollout's steps shipped by. */
	#rolledNames: NameOf = NO_NAMES;
	/** Whether the component closed: nothing is taken or recorded since. */
	#closed = false;
	/** The rows' lookups, made again when the snapshot or the applied record changed. */
	#rows:
		| { readonly snapshot: SelectionSnapshot; readonly applied: AppliedIdentity; readonly rows: PluginRows }
		| undefined;
	/** What `ControlPlugins` follows of the last judged discovery. */
	readonly discoveryRows: FollowedValue<DiscoveryRows>;
	/** Which folder each host kind runs. */
	readonly applied = new AppliedPlugins();
	/** Which of the base files Chord names changed their code. */
	readonly #code: BaseCodeChanges;
	/** The marks, once the first follower started their watch. */
	#marks: Promise<{ readonly value: FollowedValue<PluginMarks>; readonly watch: WatchHandle<ChordMarks> }> | undefined;
	/** The last base list compared for the marks: Chord's array, the records it was compared with, the files kept. */
	#marksBase: { readonly named: readonly string[]; readonly records: number; readonly changed: string[] } = {
		named: [],
		records: 0,
		changed: [],
	};
	/** The marks' last comparison started: only its outcome is set. */
	#marksSeq = 0;
	/** The plugins whose install only a restart loads, judged on the last discovery the marks saw. */
	#restart: RestartVerdict;
	/** The base files' last comparison started: only its outcome is kept as the marks'. */
	#compareSeq = 0;

	/**
	 * Over `inner`, whose discoveries `judgements` (the selection's hook, its `select`) judged; `code` compares the base
	 * files' code (a test's own while it holds a record open).
	 */
	constructor(inner: Plugins, failures: PluginFailures, judgements: Judgements, code = new BaseCodeChanges()) {
		this.#inner = inner;
		this.#failures = failures;
		this.#judgements = judgements;
		this.#code = code;
		this.#snapshot = { discovery: inner.discovery, verdicts: [], rows: [], locations: new Map() };
		this.#restart = { discovery: inner.discovery, names: restartOnly(inner.discovery) };
		this.discoveryRows = new FollowedValue(rowsOf(this.#snapshot));
	}

	get state(): Watchable<PluginsState> {
		return this.#inner.state;
	}

	get discovery(): PluginsDiscovery {
		return this.#inner.discovery;
	}

	/** The installed discovery judged: each folder read and its verdict (what a source's candidate check starts from). */
	get snapshot(): SelectionSnapshot {
		this.#sync();
		return this.#snapshot;
	}

	/** The installed discovery's rows and lookups, with the applied identity. */
	rows(): PluginRows {
		this.#sync();
		const applied = this.applied.value;
		const known = this.#rows;
		if (known !== undefined && known.snapshot === this.#snapshot && known.applied === applied) return known.rows;
		const rows = pluginRows(this.#snapshot, applied);
		this.#rows = { snapshot: this.#snapshot, applied, rows };
		return rows;
	}
	/**
	 * The marks as `ControlPlugins` follows them: Chord's, their `base` the files whose code changed, their `restart` the
	 * plugins marked for install whose install only a restart loads, judged on the installed discovery (given on again
	 * when another is installed): never kept past the mark or the package it was judged on.
	 */
	readonly marks: FollowAttach<PluginMarks> = async (observer, context) => {
		this.#marks ??= this.#followMarks();
		return (await this.#marks).value.attach(observer, context);
	};

	/** Starts the one watch of Chord's marks, each value given on with its base files compared. */
	async #followMarks() {
		// Chord's marks are `PluginMarks`' JSON (its plugin names the discovery's, entering Pi Roam here): its readonly
		// arrays are values never changed once given. Stopped at the close.
		const watch = await (this.#inner.state as Watchable<ChordMarks>).watch(BACKGROUND_CONTEXT);
		const value = new FollowedValue(await this.#withCodeChanges(watch.value));
		watch.start(async (call) => {
			// Chord's marks are computed in its process: they never fail; a failed call keeps the last value.
			if (call.kind === "value") await this.#setMarks(value, call.value);
		});
		return { value, watch };
	}

	/**
	 * Sets `value` to Chord's `marks` with their base files compared. Chord's next value and a record's end each compare
	 * on their own: one started later always wins, so a slower earlier one never sets a stale list.
	 */
	async #setMarks(value: FollowedValue<PluginMarks>, marks: ChordMarks): Promise<void> {
		const seq = ++this.#marksSeq;
		const shown = await this.#withCodeChanges(marks);
		if (seq === this.#marksSeq && !sameMarks(value.value, shown)) value.set(shown);
	}

	/**
	 * `marks` with their base files those whose code changed, compared again when the list or the records changed, and
	 * `restart` those marked for install whose install only a restart loads by the installed discovery.
	 */
	async #withCodeChanges(marks: ChordMarks): Promise<PluginMarks> {
		const last = this.#marksBase;
		const changed =
			marks.base !== last.named || this.#code.records !== last.records
				? await this.#compare(marks.base)
				: last.changed;
		const { names } = this.#restartNow();
		return { ...marks, restart: marks.install.filter((name) => names.has(name)), base: changed };
	}

	/** `#restart`, judged again when Chord installed another discovery. */
	#restartNow(): RestartVerdict {
		const discovery = this.#inner.discovery;
		if (this.#restart.discovery !== discovery) this.#restart = { discovery, names: restartOnly(discovery) };
		return this.#restart;
	}

	/**
	 * Compares the code of `named` (Chord's changed base files) now, kept as the marks' comparison unless a later one
	 * started meanwhile (a slower earlier one never replaces it).
	 */
	async #compare(named: readonly string[]): Promise<string[]> {
		const seq = ++this.#compareSeq;
		const records = this.#code.records;
		const changed = await this.#code.changed(named);
		if (seq === this.#compareSeq) this.#marksBase = { named, records, changed };
		return changed;
	}

	build(names: readonly string[], context: Context): Promise<Built> {
		return this.#seenAfter(this.#inner.build(names, context));
	}

	/**
	 * The current set of `kind` (the first use's discovery refused: "pi-roam: the plugins could not be read: …"): the
	 * set's first use is `kind`'s baseline of what runs (the server's at the start, before anything loads), named by its
	 * discovery's judgement (the file's head). A caller takes a kind's set through here while the kind has no baseline.
	 */
	async scripts(kind: string, context: Context): Promise<readonly PluginScript[]> {
		const fresh = this.applied.has(kind) || (await this.#freshForBaseline(context));
		const scripts = await this.#seenAfter(this.#inner.scripts(kind, context));
		if (fresh) this.#baseline(kind, scripts);
		if (this.#closed) return scripts;
		// The page's first set: later web sets are a rollout's web step, whose report the apply's record has.
		if (kind === WEB_KIND) this.#failures.webStarted(servedPlugins(scripts), failedBuilds(scripts));
		return scripts;
	}

	/**
	 * Whether a kind's first set may be named by the installed discovery's judgement. Chord builds a set from its
	 * plugins' files as they are now, which may differ from what the installed discovery read (a save not applied, an
	 * apply refused), and a plugin with no set yet holds no mark: so the first set discovers first (but the first use,
	 * which discovers anyway), and its names are judged from the files it builds. `false` when that discovery was
	 * refused: no baseline from this set.
	 */
	async #freshForBaseline(context: Context): Promise<boolean> {
		if (this.#inner.discovery.choices === undefined) return true;
		return this.#seenAfter(this.#inner.build([], context)).then(
			() => true,
			() => false,
		);
	}

	/** Takes `scripts` as `kind`'s baseline, named by the installed discovery's judgement, while open. */
	#baseline(kind: string, scripts: readonly PluginScript[]): void {
		if (!this.#closed) this.applied.baseline(kind, scripts, this.#names);
	}

	current(kind: string): readonly PluginScript[] | undefined {
		return this.#inner.current(kind);
	}

	/** Loads `host`'s set of `options.kind`: the plugins whose evaluation failed there don't run, by the applied record. */
	async load<P extends Principal>(
		host: Host<P>,
		options: { readonly kind: string; readonly core: readonly PluginFacet<P>[]; readonly modules: HostPackages },
		context: Context,
	): Promise<LoadReport> {
		const report = await this.#seenAfter(this.#inner.load(host, options, context));
		if (this.#closed) return report;
		// The kind's baseline unless `scripts` took it already (the server's start does, before it loads).
		const current = this.#inner.current(options.kind);
		if (current !== undefined) this.#baseline(options.kind, current);
		this.applied.failedToLoad(
			options.kind,
			report.failed.map(({ plugin }) => plugin),
		);
		return report;
	}

	reload<P extends Principal>(host: Host<P>, built: Built, context: Context): Promise<ReloadReport> {
		return this.#seenAfter(this.#inner.reload(host, built, context));
	}

	step<P extends Principal>(name: string, host: Host<P>): RolloutStep {
		return this.#inner.step(name, host);
	}

	rollout(steps: readonly RolloutStep[], built: Built, context: Context): Promise<RolloutResult> {
		return this.#seenAfter(
			this.#inner.rollout(
				steps.map((step) => this.#namedStep(step)),
				built,
				context,
			),
		);
	}

	/**
	 * Chord's apply: its `restartNeeded` is Chord's list, files whose code is the same included; the apply path compares
	 * their code once per apply (`changedBaseNow`).
	 */
	apply(steps: readonly RolloutStep[], context: Context): Promise<AppliedChanges> {
		return this.#seenAfter(
			this.#inner.apply(
				steps.map((step) => this.#namedStep(step)),
				context,
			),
		);
	}

	/** Chord's scoped apply (`apply` for the plugins `which` takes), its steps named as `apply`'s. */
	applyOnly(
		which: (name: string) => boolean,
		steps: readonly RolloutStep[],
		context: Context,
	): Promise<AppliedChanges> {
		return this.#seenAfter(
			this.#inner.applyOnly(
				which,
				steps.map((step) => this.#namedStep(step)),
				context,
			),
		);
	}

	/**
	 * `step` taking the apply's judgement before it reloads (Chord installed the apply's discovery, judged by the hook,
	 * before its rollout), and a kind's first set made in it as that kind's baseline (also when its reload throws: Chord
	 * made the set before it).
	 */
	#namedStep(step: RolloutStep): RolloutStep {
		return {
			...step,
			reload: async (built, context) => {
				try {
					this.#sync();
					this.#judgements.delivered();
					this.#rolledNames = this.#names;
					return await step.reload(built, context);
				} finally {
					for (const kind of step.kinds) {
						const current = this.#inner.current(kind);
						if (current !== undefined) this.#baseline(kind, current);
					}
				}
			},
		};
	}

	/** The name each folder claimed in the judgement the last rollout's steps shipped by: what its delivery records. */
	rolledNames(): NameOf {
		return this.#rolledNames;
	}

	installDependencies(name: string, context: Context): Promise<void> {
		return this.#seenAfter(this.#inner.installDependencies(name, context));
	}

	acceptInstall(accept: AcceptInstall, context: Context): Promise<void> {
		return this.#seenAfter(this.#inner.acceptInstall(accept, context));
	}

	/**
	 * Chord's record of a base; its code is hashed beside it, never waited for: once it is, the marks compare again (its
	 * files count as changed meanwhile).
	 */
	watchBase(inputs: BaseInputs): Promise<void> {
		void this.#code.record(inputs, () => {
			void this.#marks?.then(({ value, watch }) => this.#setMarks(value, watch.value));
		});
		return this.#inner.watchBase(inputs);
	}

	/**
	 * The base files whose code a restart would load, as Chord's last scan left its list (an apply's verify), without a
	 * scan of its own, compared afresh: Chord publishes no new list when a file it names already changes again (a code
	 * edit after a comment-only one), so the marks would keep an older comparison; they show this one.
	 */
	async changedBaseNow(): Promise<string[]> {
		const changed = await this.#compare(this.#inner.state.value.base);
		void this.#marks?.then(({ value, watch }) => this.#setMarks(value, watch.value));
		return changed;
	}

	async changedBase(context: Context): Promise<readonly string[]> {
		return this.#code.changed(await this.#inner.changedBase(context));
	}

	installPlugin(source: PluginSource, root: string, context: Context): Promise<readonly string[]> {
		return this.#seenAfter(this.#inner.installPlugin(source, root, context));
	}

	close(): void {
		this.#closed = true;
		void this.#marks?.then(({ watch }) => watch.stop());
		this.#inner.close();
	}

	/**
	 * `call`'s outcome, once the discovery it may have made is taken (also when it rejected: a discovery may stand): its
	 * rows, and the marks' `restart` judged on it.
	 */
	async #seenAfter<T>(call: Promise<T>): Promise<T> {
		try {
			return await call;
		} finally {
			this.#sync();
			if (this.#inner.discovery !== this.#restart.discovery)
				void this.#marks?.then(({ value, watch }) => this.#setMarks(value, watch.value));
		}
	}

	/**
	 * Takes the hook's judgement of the installed discovery when Chord installed another (Chord's empty first discovery,
	 * which no hook answered, has no rows), unless closed.
	 */
	#sync(): void {
		const discovery = this.#inner.discovery;
		if (discovery === this.#snapshot.discovery || discovery.choices === undefined || this.#closed) return;
		const judged = this.#judgements.of(discovery.choices);
		if (judged === undefined) return;
		// The judgement as the hook made it, its discovery the one it judged (Chord installs a copy of it): what judged it
		// knows it by.
		this.#judgements.adopt(judged);
		this.#take({ ...judged, discovery });
	}

	/** Takes `snapshot` as the rows, published when they differ from the last ones, field by field. */
	#take(snapshot: SelectionSnapshot): void {
		this.#snapshot = snapshot;
		this.#names = namesOf(snapshot);
		const rows = rowsOf(snapshot);
		const last = this.discoveryRows.value;
		if (
			sameRows(rows.plugins, last.plugins, samePlugin) &&
			sameRows(rows.problems, last.problems, sameProblem) &&
			sameRows(rows.requiresFrom ?? [], last.requiresFrom ?? [], sameSources)
		)
			return;
		this.discoveryRows.set(rows);
	}
}

/** The plugins' files could not be read: what the selection's hook refuses a discovery with (a start fails with it). */
export function unread(error: unknown): Error {
	const why = error instanceof Error ? error.message : String(error);
	return new Error(`pi-roam: the plugins could not be read: ${why}`, { cause: error });
}

/** The name each folder of `snapshot` claims, for the applied record: by its root and real path, looked up in one map. */
function namesOf(snapshot: SelectionSnapshot): NameOf {
	const names = new Map<string, PluginName>();
	for (const { candidate, claim } of snapshot.verdicts)
		if (claim !== undefined) names.set(folderKey(candidate.plugin.root, candidate.plugin.dir), claim);
	return (plugin) => names.get(folderKey(plugin.root, plugin.dir)) ?? null;
}

/** The facet kind the page's scripts are. */
const WEB_KIND = "web";

/** A judged discovery as rows: each plugin folder (by Chord name, then root) and each of Chord's problems. */
function rowsOf(snapshot: SelectionSnapshot): DiscoveryRows {
	const requiresFrom = snapshot.verdicts.flatMap(({ candidate: { plugin }, manifest }) => {
		const from = manifest?.requiresFrom;
		// The discovery names the plugins it found: a plugin's Chord name enters Pi Roam here.
		return from === undefined ? [] : [{ plugin: plugin.name as PluginPath, root: plugin.root, from: [...from] }];
	});
	return {
		plugins: [...snapshot.rows].sort((a, b) => compare(a.plugin, b.plugin) || compare(a.root, b.root)),
		problems: snapshot.discovery.problems.map(({ path, root, error }) => ({ path, root, error })),
		...(requiresFrom.length === 0 ? {} : { requiresFrom }),
	};
}

/** `a` against `b` by UTF-16 code unit, as Chord orders keys. */
function compare(a: string, b: string): number {
	return a < b ? -1 : a > b ? 1 : 0;
}

/** Whether `a` and `b` hold the same rows in the same order, compared by `same`. */
function sameRows<R>(a: readonly R[], b: readonly R[], same: (x: R, y: R) => boolean): boolean {
	return a.length === b.length && a.every((row, i) => same(row, b[i]!));
}

/** Whether two plugin rows are the same, field by field. */
function samePlugin(a: PluginRow, b: PluginRow): boolean {
	return (
		a.plugin === b.plugin &&
		a.root === b.root &&
		a.rootRequired === b.rootRequired &&
		a.dir === b.dir &&
		a.origin === b.origin &&
		sameNames(a.facets, b.facets) &&
		sameNames(a.warnings, b.warnings) &&
		a.docs.readme === b.docs.readme &&
		a.docs.changelog === b.docs.changelog &&
		sameManifest(a.manifest, b.manifest) &&
		sameVerdict(a.verdict, b.verdict) &&
		sameSwitch(a.switch, b.switch)
	);
}

/** Whether two plugins' sources of those they require are the same. */
function sameSources(a: RequirementSources, b: RequirementSources): boolean {
	return a.plugin === b.plugin && a.root === b.root && sameRequiresFrom(a.from, b.from);
}

/** Where the plugins one requires come from (`DiscoveryRows.requiresFrom`). */
type RequirementSources = NonNullable<DiscoveryRows["requiresFrom"]>[number];

/** Whether two manifests are the same, field by field. */
export function sameManifest(a: PluginManifest | null, b: PluginManifest | null): boolean {
	if (a === null || b === null) return a === b;
	return (
		a.name === b.name &&
		a.version === b.version &&
		a.title === b.title &&
		a.description === b.description &&
		a.icon === b.icon &&
		a.default === b.default &&
		sameNames(a.requires, b.requires)
	);
}

/** Whether two marks are the same, field by field. */
function sameMarks(a: PluginMarks, b: PluginMarks): boolean {
	return (
		a.set === b.set &&
		sameNames(a.dirty, b.dirty) &&
		sameNames(a.install, b.install) &&
		sameNames(a.restart, b.restart) &&
		sameNames(a.base, b.base)
	);
}

/** Chord's marks, as `PluginMarks`' JSON has them: all but Pi Roam's `restart`. */
type ChordMarks = Omit<PluginMarks, "restart">;

/** The plugins whose install only a restart loads (`restartOnly`), by Chord name, and the discovery judged. */
type RestartVerdict = { readonly discovery: PluginsDiscovery; readonly names: ReadonlySet<string> };

/** Whether two lists of names are the same, in the same order. */
function sameNames(a: readonly string[], b: readonly string[]): boolean {
	return a.length === b.length && a.every((name, i) => name === b[i]);
}

/** Whether two verdicts are the same, field by field. */
function sameVerdict(a: PluginVerdict, b: PluginVerdict): boolean {
	switch (a.kind) {
		case "chosen":
			return b.kind === "chosen";
		case "refused":
			return b.kind === "refused" && a.reason === b.reason;
		case "shadowed":
			return (
				b.kind === "shadowed" &&
				(a.by.kind === "row"
					? b.by.kind === "row" && a.by.plugin === b.by.plugin && a.by.root === b.by.root
					: b.by.kind === "problem" && a.by.path === b.by.path)
			);
	}
}

/** Whether two switches are the same, field by field. */
function sameSwitch(a: PluginSwitch | null, b: PluginSwitch | null): boolean {
	if (a === null || b === null) return a === b;
	switch (a.kind) {
		case "required":
			return b.kind === "required" && sameRequiredWhy(a.why, b.why);
		case "free":
			return b.kind === "free" && a.on === b.on && a.from === b.from;
		case "locked":
			return b.kind === "locked" && a.on === b.on && sameLock(a.by, b.by);
	}
}

/** Whether two reasons a plugin is required are the same, field by field. */
function sameRequiredWhy(
	a: Extract<PluginSwitch, { kind: "required" }>["why"],
	b: Extract<PluginSwitch, { kind: "required" }>["why"],
): boolean {
	switch (a.kind) {
		case "base":
			return b.kind === "base";
		case "admin":
			return b.kind === "admin" && sameSource(a.origin, b.origin);
		case "admin_source":
			return b.kind === "admin_source" && a.source === b.source && sameSource(a.origin, b.origin);
		case "required_by":
			return b.kind === "required_by" && a.parent === b.parent && a.seed === b.seed;
	}
}

/** Whether two switch locks are the same, field by field. */
function sameLock(
	a: Extract<PluginSwitch, { kind: "locked" }>["by"],
	b: Extract<PluginSwitch, { kind: "locked" }>["by"],
): boolean {
	switch (a.kind) {
		case "file":
			return b.kind === "file" && sameSource(a.origin, b.origin);
		case "denied":
			return b.kind === "denied" && sameSource(a.origin, b.origin);
		case "base":
			return b.kind === "base" && a.reason === b.reason;
	}
}

/** Whether two config sources are the same, field by field. */
function sameSource(a: ConfigSource, b: ConfigSource): boolean {
	switch (a.kind) {
		case "file":
			return b.kind === "file" && a.path === b.path;
		case "managed-preferences":
			return b.kind === "managed-preferences" && a.domain === b.domain && a.plist === b.plist;
		case "registry":
			return b.kind === "registry" && a.key === b.key;
	}
}

/** Whether two problem rows are the same, field by field. */
function sameProblem(a: ProblemRow, b: ProblemRow): boolean {
	return a.path === b.path && a.root === b.root && a.error === b.error;
}

/** The plugins of `scripts` whose build succeeded: those the pages are served. */
function servedPlugins(scripts: readonly PluginScript[]): string[] {
	return scripts.flatMap(({ plugin, built }) => (built.kind === "script" ? [plugin.name] : []));
}

/** The plugins of `scripts` whose build failed, with its errors as the web step reports them. */
function failedBuilds(scripts: readonly PluginScript[]): FailedPlugin[] {
	return scripts.flatMap(({ plugin, built }) =>
		// A script names the plugin it was built of: a plugin's name enters Pi Roam here.
		built.kind === "failed" ? [{ plugin: plugin.name as PluginPath, lines: [...built.errors] }] : [],
	);
}
