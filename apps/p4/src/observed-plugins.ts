// The one plugins component every caller in the base uses: Chord's `Plugins`, called through and seen after each call.
// Chord replaces its `discovery` with a new object at every discovery; a new one becomes `ControlPlugins`' rows,
// published only when a row changed. No polling: a discovery happens only inside a call, and every call passes here.
//
// Base files count as changed only when their code changed: each base record is hashed as code beside Chord's record
// and never waited for (a file still being hashed counts as changed). The marks are one value fed by one watch of
// Chord's `state` (started by the first follower, stopped at the close); a file Chord names already is not published
// again when its bytes change once more, so a code edit after an edit that changed no code shows at the next apply:
// the apply path compares afresh once per apply (`changedBaseNow`, its record's `restartNeeded`), and the marks take
// that comparison. Marks that equal those shown are not published again.

import type { Context } from "@earendil-works/chord/context";
import type {
	AppliedChanges,
	BaseInputs,
	Built,
	Discovery,
	HostPackages,
	PluginScript,
	PluginSource,
	Plugins,
	PluginsState,
	RolloutResult,
	RolloutStep,
} from "@earendil-works/chord/plugins";
import type { WatchHandle } from "@earendil-works/chord/watch";
import {
	BACKGROUND_CONTEXT,
	type FailedPlugin,
	type FollowAttach,
	type Host,
	type LoadReport,
	type PluginFacet,
	type PluginMarks,
	type PluginPath,
	type PluginRow,
	type Principal,
	type ProblemRow,
	type ReloadReport,
	type Watchable,
} from "@earendil-works/p4/v1";
import type { DiscoveryRows } from "@earendil-works/p4/v1/server";
import { BaseCodeChanges } from "./base-code-changes.ts";
import { FollowedValue } from "./followed-value.ts";
import type { PluginFailures } from "./plugin-failures.ts";

/** Chord's plugins component, seen after each call: its discovery as rows, and the page's first web scripts. */
export class ObservedPlugins implements Plugins {
	readonly #inner: Plugins;
	readonly #failures: PluginFailures;
	/** The discovery the rows were last made from. */
	#seen: Discovery;
	/** What `ControlPlugins` follows of the last discovery. */
	readonly discoveryRows: FollowedValue<DiscoveryRows>;
	/** Which of the base files Chord names changed their code. */
	readonly #code: BaseCodeChanges;
	/** The marks, once the first follower started their watch. */
	#marks:
		| Promise<{ readonly value: FollowedValue<PluginMarks>; readonly watch: WatchHandle<PluginMarks> }>
		| undefined;
	/** The last base list compared for the marks: Chord's array, the records it was compared with, the files kept. */
	#marksBase: { readonly named: readonly string[]; readonly records: number; readonly changed: string[] } = {
		named: [],
		records: 0,
		changed: [],
	};
	/** The marks' last comparison started: only its outcome is set. */
	#marksSeq = 0;
	/** The base files' last comparison started: only its outcome is kept as the marks'. */
	#compareSeq = 0;

	/** Over `inner`; `code` compares the base files' code (a test's own while it holds a record open). */
	constructor(inner: Plugins, failures: PluginFailures, code = new BaseCodeChanges()) {
		this.#inner = inner;
		this.#failures = failures;
		this.#code = code;
		this.#seen = inner.discovery;
		this.discoveryRows = new FollowedValue(rowsOf(inner.discovery));
	}

	get state(): Watchable<PluginsState> {
		return this.#inner.state;
	}

	get discovery(): Discovery {
		return this.#inner.discovery;
	}

	/** The marks as `ControlPlugins` follows them: Chord's, their `base` the files whose code changed. */
	readonly marks: FollowAttach<PluginMarks> = async (observer, context) => {
		this.#marks ??= this.#followMarks();
		return (await this.#marks).value.attach(observer, context);
	};

	/** Starts the one watch of Chord's marks, each value given on with its base files compared. */
	async #followMarks() {
		// Chord's marks are `PluginMarks`' JSON (its plugin names the discovery's, entering p4 here): its readonly arrays
		// are values never changed once given. Stopped at the close.
		const watch = await (this.#inner.state as Watchable<PluginMarks>).watch(BACKGROUND_CONTEXT);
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
	async #setMarks(value: FollowedValue<PluginMarks>, marks: PluginMarks): Promise<void> {
		const seq = ++this.#marksSeq;
		const shown = await this.#withCodeChanges(marks);
		if (seq === this.#marksSeq && !sameMarks(value.value, shown)) value.set(shown);
	}

	/** `marks` with their base files those whose code changed, compared again when the list or the records changed. */
	async #withCodeChanges(marks: PluginMarks): Promise<PluginMarks> {
		const last = this.#marksBase;
		const changed =
			marks.base !== last.named || this.#code.records !== last.records
				? await this.#compare(marks.base)
				: last.changed;
		return { ...marks, base: changed };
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

	async scripts(kind: string, context: Context): Promise<readonly PluginScript[]> {
		const scripts = await this.#seenAfter(this.#inner.scripts(kind, context));
		// The page's first set: later web sets are a rollout's web step, whose report the apply's record has.
		if (kind === WEB_KIND) this.#failures.webStarted(servedPlugins(scripts), failedBuilds(scripts));
		return scripts;
	}

	current(kind: string): readonly PluginScript[] | undefined {
		return this.#inner.current(kind);
	}

	load<P extends Principal>(
		host: Host<P>,
		options: { readonly kind: string; readonly core: readonly PluginFacet<P>[]; readonly modules: HostPackages },
		context: Context,
	): Promise<LoadReport> {
		return this.#seenAfter(this.#inner.load(host, options, context));
	}

	reload<P extends Principal>(host: Host<P>, built: Built, context: Context): Promise<ReloadReport> {
		return this.#seenAfter(this.#inner.reload(host, built, context));
	}

	step<P extends Principal>(name: string, host: Host<P>): RolloutStep {
		return this.#inner.step(name, host);
	}

	rollout(steps: readonly RolloutStep[], built: Built, context: Context): Promise<RolloutResult> {
		return this.#seenAfter(this.#inner.rollout(steps, built, context));
	}

	/**
	 * Chord's apply: its `restartNeeded` is Chord's list, files whose code is the same included; the apply path compares
	 * their code once per apply (`changedBaseNow`).
	 */
	apply(steps: readonly RolloutStep[], context: Context): Promise<AppliedChanges> {
		return this.#seenAfter(this.#inner.apply(steps, context));
	}

	installDependencies(name: string, context: Context): Promise<void> {
		return this.#seenAfter(this.#inner.installDependencies(name, context));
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
		void this.#marks?.then(({ watch }) => watch.stop());
		this.#inner.close();
	}

	/** `call`'s outcome, once the discovery it may have made is seen (also when it rejected: a discovery may stand). */
	async #seenAfter<T>(call: Promise<T>): Promise<T> {
		try {
			return await call;
		} finally {
			this.#see();
		}
	}

	/** Publishes the last discovery's rows when Chord made a new discovery whose rows differ from the last ones. */
	#see(): void {
		const discovery = this.#inner.discovery;
		if (discovery === this.#seen) return;
		this.#seen = discovery;
		const rows = rowsOf(discovery);
		const last = this.discoveryRows.value;
		if (sameRows(rows.plugins, last.plugins, samePlugin) && sameRows(rows.problems, last.problems, sameProblem))
			return;
		this.discoveryRows.set(rows);
	}
}

/** The facet kind the page's scripts are. */
const WEB_KIND = "web";

/** `discovery` as rows: each plugin (its root and facet kinds, sorted) and each problem. */
function rowsOf(discovery: Discovery): DiscoveryRows {
	return {
		plugins: discovery.plugins.map(({ name, root, facets }) => ({
			// The discovery names the plugins it found: a plugin's name enters p4 here.
			plugin: name as PluginPath,
			root,
			facets: Object.keys(facets).sort(),
		})),
		problems: discovery.problems.map(({ path, root, error }) => ({ path, root, error })),
	};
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
		a.facets.length === b.facets.length &&
		a.facets.every((facet, i) => facet === b.facets[i])
	);
}

/** Whether two marks are the same, field by field. */
function sameMarks(a: PluginMarks, b: PluginMarks): boolean {
	return (
		a.set === b.set && sameNames(a.dirty, b.dirty) && sameNames(a.install, b.install) && sameNames(a.base, b.base)
	);
}

/** Whether two lists of names are the same, in the same order. */
function sameNames(a: readonly string[], b: readonly string[]): boolean {
	return a.length === b.length && a.every((name, i) => name === b[i]);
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
		// A script names the plugin it was built of: a plugin's name enters p4 here.
		built.kind === "failed" ? [{ plugin: plugin.name as PluginPath, lines: [...built.errors] }] : [],
	);
}
