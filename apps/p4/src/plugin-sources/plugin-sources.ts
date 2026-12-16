// The base's plugin-source operations (target §21, "Plugin sources"; base.md "Plugin sources"), for the control plugin
// through `ServerRuntime.plugins.sources`: the effective list followed, a request read from text, the inert preview,
// and every change of a record after the start through `submit`: dependencies installed, then at its turn in the
// plugins' one change queue (`ServerRuntime.plugins.change`) its `publish` revalidates, commits both tables in one
// transaction and flips the links. The start's part: the links converged before discovery, the startup commit as the
// queue's first turn, then the sweep; the list is `starting` until both are done.

import { lstat, readFile, realpath } from "node:fs/promises";
import { dirname, join } from "node:path";
import { type Context, withAbortSignal } from "@earendil-works/chord/context";
import { installDependencies } from "@earendil-works/chord/plugins";
import type { ChangeAnswer } from "@earendil-works/p4/v1";
import {
	type Artifact,
	BACKGROUND_CONTEXT,
	type EpochMs,
	epochNow,
	type FollowAttach,
	type FollowObserver,
	type PluginMarks,
	type PluginName,
	type PluginSourceKey,
	type Rollout,
	type SourceLayer,
	type SourceOutcome,
	shownVersion,
	type UpdateCheck,
} from "@earendil-works/p4/v1";
import type { PluginChange, SourcePublished } from "@earendil-works/p4/v1/server";
import type { ConfigEntryReport, ConfigState, ServerConfig, SourceRead } from "../config/config-file.ts";
import { type PiConfig, PiConfigFile, SOURCES_REPORTER } from "../config/pi-config.ts";
import { privateDirectory } from "../files.ts";
import { FollowedValue, type ReadonlyJson } from "../followed-value.ts";
import type { PluginRows } from "../plugin-rows.ts";
import type { CandidateRead } from "../plugin-selection.ts";
import { discoverOneRepository } from "../repository-discovery.ts";
import {
	type AppSource,
	type AppSourceBootstrap,
	PiConfigMoved,
	type SelectionStoreRead,
	type SourceRecord,
	type SourceRecordBootstrap,
} from "../selection-store.ts";
import { judgeCandidates } from "./candidates.ts";
import { CommandFailed, shown } from "./commands.ts";
import {
	convergeLinks,
	copyHolds,
	copyPackage,
	copyState,
	linkTarget,
	publishLink,
	removeLink,
	sweepCopies,
	writeCopyRecord,
} from "./disk.ts";
import {
	type EffectiveSources,
	effectiveSources,
	type FileSources,
	type SourceCase,
	type SourcesStartInput,
	type SourceView,
} from "./effective.ts";
import { artifactColumns, runningColumns, runningOf, sameArtifact, targetColumns, targetOf } from "./records.ts";
import { lsRemote, npmView } from "./registry.ts";
import { parseSource, placeSource, requestOf, sourceKey, sourceLabel, symlinkName } from "./source.ts";
import {
	discardStaged,
	type Staged,
	type StagedPlugin,
	type StageResult,
	type StagingContext,
	stage,
} from "./staging.ts";
import { completeRecords, planStart, type StartPlan, type StartupChange } from "./start.ts";
import { npmUpdate, p4PeerRange, peerRangeFits } from "./versions.ts";

/**
 * How a listed source stands now: ready, its folder gone (`missing`), its last staging or submission for these inputs
 * failed (`failed`, in memory: a later attempt for the same inputs waits for Retry, changed inputs or the next start),
 * its copy's p4 peer range not met by this p4 (`needs_p4`), or a folder source whose dependencies changed
 * (`deps_changed`: the author installs them, then restarts).
 */
export type ListedState =
	| { readonly kind: "ready" }
	| { readonly kind: "missing" }
	| {
			readonly kind: "failed";
			readonly why: string;
			readonly at: EpochMs;
			readonly inputs: {
				readonly request: string;
				readonly layer: SourceLayer;
				readonly generation: number | null;
				readonly revision: number;
			};
	  }
	| { readonly kind: "needs_p4"; readonly range: string }
	| { readonly kind: "deps_changed" };

/** What a failed attempt was tried with: a later one with other inputs tries again. */
type FailedInputs = Extract<ListedState, { kind: "failed" }>["inputs"];

/** One source as the base lists it (one per key), with what the live path needs; no secret in it. */
export type ListedSource = {
	readonly source: PluginSourceKey;
	readonly label: string;
	/** The effective request: lossless, secret-free. */
	readonly request: string;
	readonly layer: SourceLayer;
	/** The file listing it (the admin's or the Pi's), and a file entry's `pi.json` generation. */
	readonly listedIn: string | null;
	readonly generation: number | null;
	readonly shadows: readonly SourceLayer[];
	readonly pinned: boolean;
	readonly admitted: boolean;
	readonly case: SourceCase;
	readonly running: Artifact | null;
	/** The artifact to fetch exactly when the case names one, else null (resolved at the fetch). */
	readonly wanted: Artifact | null;
	readonly pending: { readonly kind: "install" | "remove"; readonly why: string } | null;
	/** The record's revision (0: no record yet). */
	readonly revision: number;
	readonly boundary: readonly { readonly plugin: PluginName; readonly version: string }[];
	/** The source link's name. */
	readonly repository: string;
	readonly state: ListedState;
};

/**
 * The effective list, and the Pi file's `updateChecks` (with the file setting it). `starting` until the startup commit
 * and the sweep are done, then `ready`, a new one at every change.
 */
export type SourcesListing =
	| { readonly kind: "starting" }
	| {
			readonly kind: "ready";
			readonly sources: readonly ListedSource[];
			readonly updateChecks: { readonly value: boolean; readonly setIn: string } | null;
	  };

/** A request read from text: its key, label and lossless text, or why not. */
export type RequestRead =
	| { readonly kind: "request"; readonly source: PluginSourceKey; readonly label: string; readonly request: string }
	| { readonly kind: "refused"; readonly why: string };

/**
 * A change of a source: an app source added, a source updated to a staged artifact, an app source removed, or the
 * source made to match the list and its record (`follow`: the live path's and Retry's; with no staged copy: a drop, a
 * pending flip again, or a missing folder back).
 */
export type SourceChange =
	| { readonly kind: "add"; readonly staged: Staged; readonly turnOn: readonly PluginName[] }
	| { readonly kind: "update"; readonly staged: Staged }
	| { readonly kind: "remove"; readonly source: PluginSourceKey; readonly revision: number }
	| {
			readonly kind: "follow";
			readonly source: PluginSourceKey;
			readonly staged: Staged | undefined;
			readonly revision: number;
	  };

/** What a submission answers: each source's outcome, the batch's rollout, and whether a restart is needed. */
export type Submitted = {
	readonly changes: readonly {
		readonly source: PluginSourceKey;
		readonly label: string;
		readonly outcome: SourceOutcome;
	}[];
	readonly rollout: Rollout;
	readonly restartNeeded: boolean;
};

/** The base's plugin-source operations: one followed list and five operations; every change of a record is `submit`. */
export type PluginSources = {
	/** The effective list: `starting` at once, `ready` after the startup commit and the sweep, a new one at every change. */
	readonly listed: FollowAttach<SourcesListing>;
	/** A request from text (a trust boundary): its key, label and lossless request text, or why not. */
	request(text: string, base: string | undefined): RequestRead;
	/** Inert: resolves and fetches the request (or exactly `target`), walks, reads and checks it. No dependency install. */
	stage(request: string, target: Artifact | undefined, context: Context): Promise<StageResult>;
	/**
	 * Installs staged dependencies, then asks the change queue for its turn, whose `publish` revalidates, commits and
	 * flips; answers each source's outcome and the batch's rollout.
	 */
	submit(changes: readonly SourceChange[], context: Context): Promise<Submitted>;
	/** Deletes a staged copy nobody submitted. */
	discard(staged: Staged, context: Context): Promise<void>;
	/** What the source's registry or remote offers beyond its running artifact, judged against this p4. Reads only. */
	check(source: PluginSourceKey, context: Context): Promise<UpdateCheck>;
};

/** What the base's sources take from the server: places, this p4, the device policy, the config, the queue. */
export type SourcesOptions = {
	/** The sources root (`<data>/plugin-sources`) and the copies folder (`<data>/plugin-copies`). */
	readonly root: string;
	readonly copies: string;
	readonly home: string;
	readonly version: string;
	readonly kinds: readonly string[];
	readonly hostPackages: ReadonlySet<string>;
	readonly npm: readonly string[] | undefined;
	/** The device policy's sources and its admission of an owner's source by key. */
	readonly policy: SourcesStartInput;
	readonly config: ServerConfig;
	/** The real paths of every plugin root but the sources root (a folder source may lie in or around none). */
	readonly roots: readonly string[];
	/** The Pi's own `pi.json` (where no source names the file that set a value). */
	readonly piFile: string;
	/** The server's log. */
	log(line: string): void;
};

/** What the sources take once the plugins loaded: the store, the change queue, the plugins found now. */
export type SourcesBinding = {
	readonly store: SourcesStore;
	change(change: PluginChange, context: Context): Promise<ChangeAnswer>;
	/** Every plugin discovered now: its Chord name and real folder. */
	plugins(): readonly { readonly name: string; readonly dir: string }[];
	/** Chord's marks, followed: the Chord names whose dependencies are marked for install among them. */
	readonly marks: FollowAttach<PluginMarks>;
	/** The last judged discovery's candidates: what a publication's candidate check starts from. */
	candidates(): readonly CandidateRead[];
	/** The last judged discovery's rows: what a staged plugin's `requires` finds on, a replaced copy's versions. */
	rows(): PluginRows;
};

/** The sources' part of the base's store (`PluginStateStore`). */
export type SourcesStore = {
	publishSources(
		publication: {
			readonly app: readonly AppSource[];
			readonly appRemoved: readonly PluginSourceKey[];
			readonly records: readonly Omit<SourceRecord, "revision">[];
			readonly recordsRemoved: readonly PluginSourceKey[];
			readonly generation?: number;
		},
		context: Context,
	): Promise<{ readonly records: readonly SourceRecord[] }>;
	readSources(
		args: Record<string, never>,
		context: Context,
	): Promise<{ readonly app: readonly AppSource[]; readonly records: readonly SourceRecord[] }>;
};

/** The base's plugin sources, one per server. */
export class SourcesBase implements PluginSources {
	readonly #options: SourcesOptions;
	#binding: SourcesBinding | undefined;
	/** The app's rows and the records as committed (bootstrap rows until the startup commit read them whole). */
	#app: readonly (AppSource | AppSourceBootstrap)[] = [];
	#records: readonly (SourceRecord | SourceRecordBootstrap)[] = [];
	/** `pi.json` as the list reads it now. */
	#file: FileSources = { kind: "absent", generation: 0 };
	#updateChecks: { readonly value: boolean; readonly setIn: string } | null = null;
	/** The list now. */
	#list: EffectiveSources;
	/** Whether each record's running copy (a folder) is whole: read at the start, kept by every flip. */
	#complete = new Set<PluginSourceKey>();
	/** The start's plan, until the startup commit took it. */
	#plan: StartupPlan | undefined;
	/** The failed state of a listed source, by key, with the inputs it was tried with: in memory, empty at a start. */
	readonly #failed = new Map<PluginSourceKey, Extract<ListedState, { kind: "failed" }>>();
	/** Sources whose running copy's p4 peer range this p4 doesn't meet, with the range: read when a copy is linked. */
	readonly #needsP4 = new Map<PluginSourceKey, string>();
	/** Copies staged and not yet submitted or discarded: the start's sweep keeps them. */
	readonly #staging = new Set<string>();
	/** Whether each tool a staging runs is installed: told once per server. */
	readonly #tools = new Map<string, boolean>();
	/** Writes `line` to the server's log, terminal controls stripped (it may hold a command's or Chord's text). */
	readonly #log = (line: string): void => this.#options.log(shown(line));
	/** The Chord names marked for install now (a folder source among them: its dependencies changed). */
	#installMarks: readonly string[] = [];
	readonly #listing = new FollowedValue<SourcesListing & ReadonlyJson>({ kind: "starting" });
	readonly listed: FollowAttach<SourcesListing> = this.#listing.attach;

	constructor(options: SourcesOptions) {
		this.#options = options;
		this.#list = this.#effective();
	}

	/** The sources root: a plugin root of its own, one link per source. */
	get root(): string {
		return this.#options.root;
	}

	/** The effective list now: right after the start's steps, every publication's flip and every `pi.json` generation. */
	get list(): EffectiveSources {
		return this.#list;
	}

	/**
	 * The start's steps before discovery, on the closed store's `read` and `pi.json`'s boot state: each record's pending
	 * intent judged, the sources root made to match what may run. Nothing reaches the network.
	 */
	async prepare(read: SelectionStoreRead, boot: ConfigState<PiConfig, unknown>, context: Context): Promise<void> {
		const { root, copies } = this.#options;
		await privateDirectory(root);
		await privateDirectory(copies);
		this.#app = read.sources;
		this.#records = read.records;
		this.#readConfig(boot);
		this.#complete = new Set(await completeRecords(read.records, copies, folderExists));
		this.#plan = (await this.#startPlan(context)).plan;
	}

	/**
	 * The start's plan for the list now (judged on the `pi.json` generation it read), the sources root made to match it:
	 * answers the plan and the links it changed.
	 */
	async #startPlan(context: Context): Promise<{ readonly plan: StartupPlan; readonly changed: readonly string[] }> {
		const { root, copies } = this.#options;
		this.#list = this.#effective();
		const generation = this.#file.generation;
		const planned = await planStart(this.#list, copies);
		const converged = await convergeLinks(root, planned.links, context);
		// A link something else occupies wasn't made: nothing of its source runs, and no pending target is promoted.
		const blocked = new Set<PluginSourceKey>();
		for (const name of converged.occupied) {
			this.#log(`plugin sources: ${join(root, name)} is no link of p4's: its source isn't linked`);
			const view = this.#list.byLink(name);
			if (view !== undefined) blocked.add(view.source);
		}
		for (const source of blocked) this.#complete.delete(source);
		if (blocked.size > 0) this.#list = this.#effective();
		const links = new Map([...planned.links].filter(([link]) => !converged.occupied.includes(link)));
		const changes = planned.changes.filter((change) => change.kind !== "promote" || !blocked.has(change.source));
		for (const [link, target] of links) {
			const view = this.#list.byLink(link);
			if (view !== undefined) await this.#readPeer(view.source, target);
		}
		return { plan: { ...planned, links, changes, generation }, changed: converged.changed };
	}

	/** Reads the p4 peer range of the package linked for `source` at `target`: `needs_p4` when this p4 isn't in it. */
	async #readPeer(source: PluginSourceKey, target: string): Promise<void> {
		this.#needsP4.delete(source);
		let pkg: unknown;
		try {
			pkg = JSON.parse(await readFile(join(target, "package.json"), "utf8"));
		} catch {
			// No package.json (a folder of facet files), or one npm would refuse too: nothing to say of a p4 range.
			return;
		}
		const range = p4PeerRange(pkg);
		if (typeof range === "string" && !peerRangeFits(range, this.#options.version)) this.#needsP4.set(source, range);
	}

	/**
	 * The startup commit as the change queue's first turn (queued before the plugins load), declaring every record's
	 * link (dropped ones too): a plan made again at the turn may change any of them, owed under its source.
	 */
	startupChange(): PluginChange {
		const sources = this.#records.map(({ source }) => ({ source, repository: symlinkName(source) }));
		return { kind: "source", sources, publish: (own) => this.#startupCommit(own) };
	}

	/** The plugins loaded: changes go through `binding`; `pi.json` is followed from now on. */
	async bind(binding: SourcesBinding, context: Context): Promise<void> {
		this.#binding = binding;
		const observer: FollowObserver<unknown> = {
			advance: (call) => {
				// `pi.json`'s state: the schema the reader checked.
				if (call.kind === "value") this.#configChanged(call.value as ConfigState<PiConfig, unknown>);
			},
			end: () => {},
		};
		const attached = await this.#options.config.attach(PiConfigFile)(observer, context);
		// `pi.json`'s state now: a generation may have come since the boot state the start read.
		if (attached !== undefined) this.#configChanged(attached.value);
		const marks = await binding.marks(
			{
				advance: (call) => {
					// Chord's marks, as `marks` follows them.
					if (call.kind === "value") this.#marksChanged(call.value as PluginMarks);
				},
				end: () => {},
			},
			context,
		);
		if (marks !== undefined) this.#marksChanged(marks.value);
	}

	/** Chord's marks now: the list republished when what is marked for install changed (a folder's dependencies). */
	#marksChanged(marks: PluginMarks): void {
		const { install } = marks;
		const same =
			install.length === this.#installMarks.length && install.every((name, at) => name === this.#installMarks[at]);
		if (same) return;
		this.#installMarks = install;
		if (this.#listing.value.kind === "ready") this.#publishListing();
	}

	request(text: string, base: string | undefined): RequestRead {
		const parsed = parseSource(text, base);
		if (parsed.kind === "refused") return parsed;
		const spec = placeSource(parsed);
		return {
			kind: "request",
			source: sourceKey(spec),
			label: sourceLabel(spec, this.#options.home),
			request: requestOf(spec),
		};
	}

	async stage(request: string, target: Artifact | undefined, context: Context): Promise<StageResult> {
		const parsed = parseSource(request, undefined);
		if (parsed.kind === "refused") return parsed;
		// Keyed as it is placed: a folder by its real path.
		const spec = placeSource(parsed);
		const source = sourceKey(spec);
		// Judged against the list as the staging begins, never as its fetch ends: a change meanwhile makes it stale.
		const inputs = this.#inputsOf(source, requestOf(spec));
		const against = { generation: inputs.generation ?? undefined, revision: inputs.revision };
		const pi = this.#stagingContext(symlinkName(source), against);
		let result: StageResult;
		try {
			result = await stage(requestOf(spec), target, pi, context);
		} catch (error) {
			if (context.abortSignal?.aborted === true) throw error;
			// A failure no check names (the disk, a bug): told as failed, its text for the log only.
			const label = sourceLabel(spec, this.#options.home);
			this.#log(
				`plugin sources: staging ${label} failed: ${error instanceof Error ? error.message : String(error)}`,
			);
			result = { kind: "failed", why: `${label}: staging it failed` };
		}
		if (result.kind !== "staged") this.#fail(source, inputs, result.why);
		return result;
	}

	async discard(staged: Staged, _context: Context): Promise<void> {
		if (staged.copy !== undefined) this.#staging.delete(staged.copy);
		await discardStaged(staged, this.#options.copies);
	}

	async submit(changes: readonly SourceChange[], context: Context): Promise<Submitted> {
		const prepared: Prepared[] = [];
		const early: Submitted["changes"][number][] = [];
		const seen = new Set<PluginSourceKey>();
		const kept = new Set<string>();
		for (const change of changes) {
			const source = changeSource(change);
			if (seen.has(source)) {
				// One change per source: two would be judged against one list, and both could pass. Its copy goes unless a
				// change kept holds it (the same staging given twice).
				const staged = changeStaged(change);
				if (staged?.copy !== undefined && !kept.has(staged.copy)) await this.discard(staged, context);
				const why = `${this.#labelOf(source, staged)} is in this change twice`;
				early.push({ source, label: this.#labelOf(source, staged), outcome: { kind: "refused", why } });
				continue;
			}
			seen.add(source);
			const copy = changeStaged(change)?.copy;
			if (copy !== undefined) kept.add(copy);
			let installed: Installed;
			try {
				installed = await this.#installed(change, context);
			} catch (error) {
				// Stopped before the turn: the copies prepared so far go too.
				await this.#discardAll(prepared);
				throw error;
			}
			if (installed.kind === "failed") early.push(installed.entry);
			else prepared.push(installed.prepared);
		}
		if (prepared.length === 0) return { changes: early, rollout: { kind: "none" }, restartNeeded: false };
		// Once its turn began, the turn owns the staged copies (it discards those it doesn't commit): a caller that stops
		// waiting then undoes nothing.
		let taken = false;
		let restartNeeded = false;
		let answer: ChangeAnswer;
		try {
			answer = await this.#bound().change(
				{
					kind: "source",
					sources: prepared.map(({ source, link }) => ({ source, repository: link })),
					publish: async (own) => {
						taken = true;
						const published = await this.#publish(prepared, own);
						restartNeeded = published.restartNeeded;
						return published.publication;
					},
				},
				context,
			);
		} catch (error) {
			if (!taken) await this.#discardAll(prepared);
			if (error instanceof AllRefused) {
				return { changes: [...early, ...error.outcomes], rollout: { kind: "none" }, restartNeeded: false };
			}
			if (!(error instanceof PiConfigMoved)) throw error;
			// pi.json changed between the checks and the commit: nothing was written.
			const why = "pi.json changed meanwhile: look it up again";
			const moved = prepared.map(({ source, label }) => ({
				source,
				label,
				outcome: { kind: "refused", why } as const,
			}));
			return { changes: [...early, ...moved], rollout: { kind: "none" }, restartNeeded: false };
		}
		const labels = new Map(prepared.map(({ source, label }) => [source, label]));
		const outcomes = answer.sources.map(({ source, outcome }) => ({
			source,
			label: labels.get(source) ?? source,
			outcome,
		}));
		const rollout: Rollout =
			answer.kind === "delivered"
				? { kind: "applied", record: answer.record }
				: { kind: "owed", record: answer.record, why: answer.why };
		return { changes: [...early, ...outcomes], rollout, restartNeeded };
	}

	async check(source: PluginSourceKey, context: Context): Promise<UpdateCheck> {
		const view = this.#list.sources.find((each) => each.source === source);
		// Only a listed, admitted source that runs a copy is checked; a pinned one has nothing to follow.
		if (view === undefined) return { kind: "failed", why: `${source} is not listed` };
		if (!view.admitted) return { kind: "failed", why: `${view.label}: not allowed by device policy` };
		const running = view.mayRun;
		if (running === undefined) return { kind: "failed", why: `${view.label} runs nothing to update` };
		if (view.pinned) return { kind: "current" };
		try {
			if (view.spec.kind === "npm" && running.kind === "npm") {
				const npm = this.#options.npm;
				if (npm === undefined) return { kind: "failed", why: "npm isn't available in this p4" };
				const offers = await npmView(npm, view.spec.name, view.spec.want, this.#options.copies, context);
				if (offers.kind === "failed") return offers;
				return npmUpdate(offers.offers, running, view.spec.want, this.#options.version);
			}
			if (view.spec.kind === "git" && running.kind === "git")
				return await gitUpdate(running, context, this.#options.copies);
			return { kind: "current" };
		} catch (error) {
			if (!(error instanceof CommandFailed)) throw error;
			this.#log(`plugin sources: ${view.label}: ${error.message}\n${error.output}`);
			return { kind: "failed", why: error.message };
		}
	}

	/** The effective list from what is known now. */
	#effective(): EffectiveSources {
		const { policy, root, home } = this.#options;
		const complete = this.#complete;
		return effectiveSources(
			policy,
			this.#file,
			this.#app,
			this.#records,
			{ complete: (record) => complete.has(record.source) },
			root,
			home,
		);
	}

	/** Takes `pi.json`'s `state` as the file layer of the list, and its `updateChecks` with the file setting it. */
	#readConfig(state: ConfigState<PiConfig, unknown>): void {
		const layer = state.layers.pi;
		const pi = layer.kind === "read" ? layer : layer.kind === "unreadable" ? layer.held : undefined;
		const generation = state.generation;
		if (layer.kind === "absent") this.#file = { kind: "absent", generation };
		else if (pi === undefined) this.#file = { kind: "unreadable", generation, held: undefined };
		else {
			const file = fileSetting(pi.sources, (value) => value.plugins?.sources) ?? this.#options.piFile;
			const entries = pi.value.plugins?.sources ?? [];
			const read = { file, entries, places: places(entries, file) };
			this.#file =
				layer.kind === "read"
					? { kind: "read", generation, ...read }
					: { kind: "unreadable", generation, held: read };
		}
		const checks = pi?.value.plugins?.updateChecks;
		this.#updateChecks =
			pi === undefined || checks === undefined
				? null
				: {
						value: checks,
						setIn: fileSetting(pi.sources, (value) => value.plugins?.updateChecks) ?? this.#options.piFile,
					};
	}

	/** A new `pi.json` state: the list again, republished and reported. */
	#configChanged(state: ConfigState<PiConfig, unknown>): void {
		this.#readConfig(state);
		this.#refresh();
	}

	/**
	 * The list again from what is known now: published (once ready) and its `pi.json` entries reported. A failure of a
	 * source the list no longer knows is forgotten.
	 */
	#refresh(): void {
		this.#list = this.#effective();
		for (const source of this.#failed.keys()) if (!this.#known(source)) this.#failed.delete(source);
		if (this.#listing.value.kind === "ready") this.#publishListing();
		this.#report();
	}

	/** Reports `pi.json`'s `/plugins/sources/<i>` and `/plugins/updateChecks` for the generation the list read. */
	#report(): void {
		const entries: ConfigEntryReport[] = [];
		const file = this.#file;
		const read = file.kind === "read" ? file : file.kind === "unreadable" ? file.held : undefined;
		if (read !== undefined) {
			for (const problem of this.#list.fileProblems) {
				entries.push({
					at: `/plugins/sources/${problem.index}`,
					layer: "pi",
					status: "not-applied",
					text: `${problem.label}: ${problem.why}`,
				});
			}
			for (const { index, source } of this.#list.fileEntries) {
				const view = this.#list.sources.find((each) => each.source === source);
				if (view === undefined) continue;
				const failed = this.#failed.get(source);
				// Only a failure of what the entry asks now counts.
				const current = failed !== undefined && sameInputs(failed.inputs, viewInputs(view)) ? failed : undefined;
				entries.push(entryReport(index, view, current));
			}
		}
		if (this.#updateChecks !== null)
			entries.push({ at: "/plugins/updateChecks", layer: "pi", status: "applied", text: "" });
		this.#options.config.report(PiConfigFile.name, {
			generation: file.generation,
			reporter: SOURCES_REPORTER,
			entries,
		});
	}

	/** Publishes the list as listed sources. */
	#publishListing(): void {
		const installMarks = this.#installMarks;
		const sources = [
			...this.#list.sources.map((view) => this.#listed(view, installMarks)),
			...this.#list.dropped.map((record) => this.#droppedListed(record)),
		];
		this.#listing.set({ kind: "ready", sources, updateChecks: this.#updateChecks } as SourcesListing & ReadonlyJson);
	}

	/** One source as listed. */
	#listed(view: SourceView, installMarks: readonly string[]): ListedSource {
		const record = view.record;
		const full = record as Partial<SourceRecord> | undefined;
		const pending =
			record === undefined || record.pending === "none"
				? null
				: { kind: record.pending as "install" | "remove", why: record.pendingWhy ?? "" };
		return {
			source: view.source,
			label: view.label,
			request: view.request,
			layer: view.layer,
			listedIn: view.listedIn ?? null,
			generation: view.generation ?? null,
			shadows: view.shadows,
			pinned: view.pinned,
			admitted: view.admitted,
			case: view.case,
			// What may run now: a copy gone, promoted or stopped by an unshadowing runs nothing.
			running: view.mayRun ?? null,
			wanted: view.wanted ?? null,
			pending,
			revision: record?.revision ?? 0,
			boundary: full?.boundary ?? [],
			repository: view.link,
			state: this.#stateOf(view, installMarks),
		};
	}

	/** A record no layer lists any more, as listed (`dropped`) until a `follow` unlinks it and deletes the record. */
	#droppedListed(record: SourceRecord | SourceRecordBootstrap): ListedSource {
		const spec = parseSource(record.request, undefined);
		const full = record as Partial<SourceRecord>;
		const failed = this.#failed.get(record.source);
		return {
			source: record.source,
			label: spec.kind === "refused" ? record.source : sourceLabel(spec, this.#options.home),
			request: record.request,
			layer: record.layer as SourceLayer,
			listedIn: null,
			generation: null,
			shadows: [],
			pinned: false,
			admitted: true,
			case: "dropped",
			running: runningOf(record) ?? null,
			wanted: null,
			pending:
				record.pending === "none"
					? null
					: { kind: record.pending as "install" | "remove", why: record.pendingWhy ?? "" },
			revision: record.revision,
			boundary: full.boundary ?? [],
			repository: symlinkName(record.source),
			state: failed !== undefined && sameInputs(failed.inputs, droppedInputs(record)) ? failed : { kind: "ready" },
		};
	}

	/** How `view` stands now (see `ListedState`). */
	#stateOf(view: SourceView, installMarks: readonly string[]): ListedState {
		const failed = this.#failed.get(view.source);
		if (failed !== undefined && sameInputs(failed.inputs, viewInputs(view))) return failed;
		const range = this.#needsP4.get(view.source);
		if (range !== undefined && view.mayRun !== undefined) return { kind: "needs_p4", range };
		if (view.kind === "dir" && view.case === "exact_recovery") return { kind: "missing" };
		if (view.kind === "dir" && installMarks.some((name) => name === view.link || name.startsWith(`${view.link}/`))) {
			return { kind: "deps_changed" };
		}
		return { kind: "ready" };
	}

	/** Whether the list knows `source`: listed, or a record no layer lists any more. */
	#known(source: PluginSourceKey): boolean {
		return (
			this.#list.sources.some((each) => each.source === source) ||
			this.#list.dropped.some((record) => record.source === source)
		);
	}

	/**
	 * The inputs `source` is tried with now for `request` (its listed request when not given): its layer, `pi.json`
	 * generation and record's revision.
	 */
	#inputsOf(source: PluginSourceKey, request: string | undefined): FailedInputs {
		const view = this.#list.sources.find((each) => each.source === source);
		if (view !== undefined) return { ...viewInputs(view), request: request ?? view.request };
		const dropped = this.#list.dropped.find((record) => record.source === source);
		if (dropped !== undefined) return { ...droppedInputs(dropped), request: request ?? dropped.request };
		return { request: request ?? "", layer: "app", generation: null, revision: 0 };
	}

	/**
	 * Remembers that trying `source` with `inputs` failed: its state until it is tried with other inputs, Retry, or the
	 * next start (a stale failure counts for nothing: `sameInputs`).
	 */
	#fail(source: PluginSourceKey, inputs: FailedInputs, why: string): void {
		// A source the list doesn't know (an add's lookup) has no state to remember it in; a failure of inputs the list
		// no longer has would be ignored, and must not replace one of the inputs now.
		if (!this.#known(source) || !sameInputs(inputs, this.#inputsOf(source, inputs.request))) return;
		this.#failed.set(source, { kind: "failed", why, at: epochNow(), inputs });
		if (this.#listing.value.kind === "ready") this.#publishListing();
		// A file entry's outcome changed: reported again under the generation now.
		this.#report();
	}

	/**
	 * The startup commit: the plan's record changes in one transaction, fenced by the `pi.json` generation the plan was
	 * judged on (a plan `pi.json` overtook is made again, its changed links owed), then the sweep; the list ready after.
	 * Cancelled by the server's close, it ends quietly with the list `starting`; failed, it is logged, nothing is swept
	 * and the list stays `starting` until the next start (the records may not say what the links are).
	 */
	async #startupCommit(own: Context): Promise<SourcePublished> {
		let plan = this.#plan;
		this.#plan = undefined;
		const published = new Set<string>();
		try {
			const store = this.#bound().store;
			for (;;) {
				const stored = await store.readSources({}, own);
				this.#app = stored.app;
				this.#records = stored.records;
				if (plan === undefined) break;
				try {
					this.#records = await this.#commitPlan(plan, stored.records, own);
					break;
				} catch (error) {
					if (!(error instanceof PiConfigMoved)) throw error;
					const again = await this.#startPlan(own);
					plan = again.plan;
					for (const link of again.changed) published.add(link);
				}
			}
			// Kept: the copies being staged, and every copy a record names (a running copy or a target whose link is
			// blocked is retried, never fetched again).
			const kept = new Set(this.#staging);
			for (const { copy, targetCopy } of this.#records) {
				if (copy !== undefined) kept.add(copy);
				if (targetCopy !== undefined) kept.add(targetCopy);
			}
			const swept = await sweepCopies(this.#options.root, this.#options.copies, kept, own);
			for (const { copy, why } of swept.deferred)
				this.#log(`plugin sources: copy ${copy} left for the next start: ${why}`);
		} catch (error) {
			// The server's close cancelled it: no failure, and nothing to list on a server that is going.
			if (own.abortSignal?.aborted === true) return { published: [], outcomes: [] };
			this.#log(
				`plugin sources: the startup commit failed: ${error instanceof Error ? error.message : String(error)}`,
			);
			return { published: [...published], outcomes: [] };
		}
		this.#list = this.#effective();
		this.#publishListing();
		this.#report();
		return { published: [...published], outcomes: [] };
	}

	/** Commits `plan`'s record changes over `records` (none: nothing written); answers the records after. */
	async #commitPlan(
		plan: StartupPlan,
		records: readonly SourceRecord[],
		own: Context,
	): Promise<readonly SourceRecord[]> {
		const byKey = new Map(records.map((record) => [record.source, record]));
		const written: Omit<SourceRecord, "revision">[] = [];
		const removed: PluginSourceKey[] = [];
		for (const change of plan.changes) {
			const record = byKey.get(change.source);
			if (record === undefined) continue;
			if (change.kind === "delete") removed.push(change.source);
			else written.push(startupRecord(record, change));
		}
		if (written.length + removed.length > 0) {
			const publication = { app: [], appRemoved: [], records: written, recordsRemoved: removed };
			const committed = await this.#bound().store.publishSources(
				{ ...publication, generation: plan.generation },
				own,
			);
			records = mergeRecords(records, committed.records, removed);
		}
		for (const change of plan.changes) if (change.kind === "promote") this.#complete.add(change.source);
		return records;
	}

	/**
	 * Remembers a refused `follow` (the live path's, Retry's) as its source's failed state for the inputs it was made
	 * with: the live path doesn't try the same again.
	 */
	#followRefused(each: Prepared, why: string): void {
		const { change } = each;
		if (change.kind !== "follow") return;
		const now = this.#inputsOf(each.source, change.staged?.request);
		// What it was made against: a stale follow's failure is stale too, so the live path tries the list now.
		const against =
			change.staged === undefined
				? { revision: change.revision }
				: { generation: change.staged.against.generation ?? null, revision: change.staged.against.revision };
		this.#fail(each.source, { ...now, ...against }, why);
	}

	/** The binding; every caller runs after the plugins loaded. */
	#bound(): SourcesBinding {
		const binding = this.#binding;
		if (binding === undefined) throw new Error("p4: plugin sources are used before the plugins loaded");
		return binding;
	}

	/**
	 * The staging context of the running Pi now, for the source linked as `link` (its own plugins are no other plugin's
	 * folder: a folder source is read again in place).
	 */
	#stagingContext(link: string, against: StagingContext["against"]): StagingContext {
		const { version, kinds, hostPackages, copies, npm, roots, home, policy } = this.#options;
		const rows = this.#binding?.rows();
		return {
			version,
			kinds,
			hostPackages,
			copies,
			npm,
			roots,
			pluginDirs: (this.#binding?.plugins() ?? [])
				.filter(({ name }) => name !== link && !name.startsWith(`${link}/`))
				.map(({ dir }) => dir),
			home,
			admits: (source) => policy.admits(source),
			against,
			// Every plugin found runs until the selection turns plugins off (target §21, "On and off", planned).
			stateOf: (name) => (rows?.byName(name) === undefined ? "missing" : "on"),
			log: this.#log,
			tools: this.#tools,
			// The sweep keeps a copy from the moment its folder is made until it is submitted or discarded.
			copyMade: (id) => this.#staging.add(id),
			copyGone: (id) => this.#staging.delete(id),
		};
	}

	/**
	 * A change prepared before its turn: its staged copy's dependencies installed (never a folder source's: the author
	 * installs those). A failed install discards the copy and answers `failed`.
	 */
	async #installed(change: SourceChange, context: Context): Promise<Installed> {
		const staged = changeStaged(change);
		const source = changeSource(change);
		const label = this.#labelOf(source, staged);
		const prepared: Prepared = { change, source, label, link: symlinkName(source) };
		if (staged?.copy === undefined) return { kind: "prepared", prepared };
		try {
			await this.#installDependencies(staged, staged.copy, context);
			return { kind: "prepared", prepared };
		} catch (error) {
			// Stopped by its caller: no failed attempt, nothing to remember; the copy goes all the same.
			if (context.abortSignal?.aborted === true) {
				await this.discard(staged, context);
				throw error;
			}
			const why = `${label}: installing its dependencies failed`;
			this.#log(`plugin sources: ${why}: ${error instanceof Error ? error.message : String(error)}`);
			await this.discard(staged, context);
			// What it was staged against, not the list after the install: a failure of a stale staging counts for nothing.
			const { generation, revision } = staged.against;
			this.#fail(
				source,
				{ ...this.#inputsOf(source, staged.request), generation: generation ?? null, revision },
				why,
			);
			return { kind: "failed", entry: { source, label, outcome: { kind: "failed", why } } };
		}
	}

	/** How `source` is shown: its staged label, its listed one, its record's, or its key. */
	#labelOf(source: PluginSourceKey, staged: Staged | undefined): string {
		if (staged !== undefined) return staged.label;
		const view = this.#list.sources.find((each) => each.source === source);
		if (view !== undefined) return view.label;
		const record = this.#list.dropped.find((each) => each.source === source);
		const spec = record === undefined ? undefined : parseSource(record.request, undefined);
		return spec === undefined || spec.kind === "refused" ? source : sourceLabel(spec, this.#options.home);
	}

	/** Installs the dependencies of `staged`'s copy `copy`, once per install top, and marks its record so. */
	async #installDependencies(staged: Staged, copy: string, context: Context): Promise<void> {
		const { plugins } = await discoverOneRepository(
			copyPackage(this.#options.copies, copy),
			this.#options.kinds,
			context,
			staged.link,
		);
		const tops = new Map(
			plugins.flatMap((plugin) => (plugin.package === undefined ? [] : [[plugin.package.top, plugin] as const])),
		);
		const npmCommand = this.#options.npm;
		for (const plugin of tops.values()) {
			await installDependencies(
				plugin,
				withAbortSignal(AbortSignal.timeout(INSTALL_MS), context),
				npmCommand === undefined ? {} : { npmCommand },
			);
		}
		const state = await copyState(this.#options.copies, copy);
		if (state.kind === "complete")
			await writeCopyRecord(this.#options.copies, copy, { ...state.record, deps: "installed" });
	}

	/** Discards every prepared change's staged copy (nothing was committed). */
	async #discardAll(prepared: readonly Prepared[]): Promise<void> {
		for (const { change } of prepared) {
			if (change.kind !== "remove" && change.staged !== undefined)
				await this.discard(change.staged, BACKGROUND_CONTEXT);
		}
	}

	/**
	 * A submission at its turn, in the server's context: revalidated against one snapshot of the list, the survivors
	 * committed in one transaction fenced by that snapshot's `pi.json` generation, then their links flipped. Until the
	 * commit it owns every staged copy and discards each it doesn't commit; nothing undoes a commit.
	 */
	async #publish(prepared: readonly Prepared[], own: Context): Promise<Published> {
		let judged: Judged;
		let committed: readonly SourceRecord[];
		try {
			judged = await this.#revalidated(prepared, own);
			const { passing, generation } = judged;
			if (passing.length === 0) throw new AllRefused(judged.outcomes);
			const written = await this.#bound().store.publishSources(
				{
					app: passing.flatMap(({ app }) => (app.kind === "put" ? [app.row] : [])),
					appRemoved: passing.flatMap(({ app, source }) => (app.kind === "delete" ? [source] : [])),
					records: passing.flatMap(({ record }) => (record.kind === "put" ? [record.row] : [])),
					recordsRemoved: passing.flatMap(({ record, source }) => (record.kind === "delete" ? [source] : [])),
					generation,
				},
				own,
			);
			committed = written.records;
		} catch (error) {
			await this.#discardAll(prepared);
			throw error;
		}
		// Committed: the copies are the records' now, no longer staging ones.
		for (const { staged } of judged.passing) if (staged?.copy !== undefined) this.#staging.delete(staged.copy);
		return this.#flipped(judged, committed, own);
	}

	/**
	 * Each change checked against the list as read now, its snapshot kept whole with the `pi.json` generation it was made
	 * from: refused ones dropped (their copies discarded), then the rest judged with the plugins found now until nothing
	 * more drops.
	 */
	async #revalidated(prepared: readonly Prepared[], own: Context): Promise<Judged> {
		const stored = await this.#bound().store.readSources({}, own);
		this.#app = stored.app;
		this.#records = stored.records;
		this.#list = this.#effective();
		// Read together, before any wait: what follows is judged on this list and fenced by this generation.
		const list = this.#list;
		const generation = this.#file.generation;
		const outcomes: Judged["outcomes"][number][] = [];
		const passing: Planned[] = [];
		const boundaries = this.#boundaries(prepared, stored.records);
		// Windows replaces or removes a junction only at a start (nothing runs from it then): an existing link waits.
		const deferring = new Set<string>();
		if (process.platform === "win32") {
			for (const { link } of prepared) if (await linkExists(this.#options.root, link)) deferring.add(link);
		}
		for (const each of prepared) {
			const boundary = boundaries.get(each.source);
			const result = await this.#planned(each, list, stored, boundary, deferring.has(each.link), own);
			const staged = changeStaged(each.change);
			if (result.kind === "planned") {
				passing.push(result);
				continue;
			}
			outcomes.push({ source: each.source, label: each.label, outcome: { kind: "refused", why: result.why } });
			if (staged !== undefined) await this.discard(staged, own);
			this.#followRefused(each, result.why);
		}
		const judged = judgeCandidates(
			passing.map(({ link, staged }) => ({ link, origin: "installed", plugins: staged?.plugins ?? [] })),
			this.#bound().candidates(),
			await realpath(this.#options.root),
		);
		for (const each of prepared) {
			const why = judged.get(each.link);
			const planned = passing.find(({ link }) => link === each.link);
			if (why === undefined || planned === undefined) continue;
			outcomes.push({
				source: each.source,
				label: each.label,
				outcome: { kind: "refused", why: `${each.label}: ${why}` },
			});
			if (planned.staged !== undefined) await this.discard(planned.staged, own);
			this.#followRefused(each, `${each.label}: ${why}`);
		}
		return { stored, generation, outcomes, passing: passing.filter(({ link }) => !judged.has(link)) };
	}

	/**
	 * The committed changes' links flipped. A failed flip keeps the commit and marks its record pending; a failure to
	 * write that mark is logged, never undoing what was published (the next start converges the link).
	 */
	async #flipped(judged: Judged, committed: readonly SourceRecord[], own: Context): Promise<Published> {
		const { stored, passing } = judged;
		const outcomes = [...judged.outcomes];
		let restartNeeded = false;
		const published: string[] = [];
		const flipFailed: Omit<SourceRecord, "revision">[] = [];
		for (const planned of passing) {
			const flipped = await this.#flip(planned);
			if (flipped.kind === "flipped") {
				if (flipped.changed) published.push(planned.link);
				outcomes.push({ source: planned.source, label: planned.label, outcome: planned.outcome });
				this.#failed.delete(planned.source);
				if (planned.restartNeeded) restartNeeded = true;
				continue;
			}
			outcomes.push({
				source: planned.source,
				label: planned.label,
				outcome: { kind: "pending", why: flipped.why },
			});
			if (planned.action.kind === "defer") {
				restartNeeded = true;
				continue;
			}
			// A failed flip keeps the commit and marks the record pending, what ran before still the one that may run.
			const failed = flipFailedRecord(
				planned,
				committed.find((each) => each.source === planned.source),
				flipped.why,
			);
			if (failed !== undefined) flipFailed.push(failed);
		}
		let rewritten: readonly SourceRecord[] = [];
		if (flipFailed.length > 0) {
			try {
				const store = this.#bound().store;
				rewritten = (
					await store.publishSources({ app: [], appRemoved: [], records: flipFailed, recordsRemoved: [] }, own)
				).records;
			} catch (error) {
				this.#log(
					`plugin sources: a failed link change could not be recorded: ${error instanceof Error ? error.message : String(error)}`,
				);
			}
		}
		const removed = passing.flatMap(({ record, source }) => (record.kind === "delete" ? [source] : []));
		this.#records = mergeRecords(mergeRecords(stored.records, committed, removed), rewritten, []);
		this.#app = mergeApp(stored.app, passing);
		this.#refresh();
		const publication = { published, outcomes: outcomes.map(({ source, outcome }) => ({ source, outcome })) };
		return { publication, restartNeeded };
	}

	/** What committing `each` writes, checked against `list`; or why it is refused. */
	async #planned(
		each: Prepared,
		list: EffectiveSources,
		stored: { readonly app: readonly AppSource[]; readonly records: readonly SourceRecord[] },
		boundary: SourceRecord["boundary"],
		deferring: boolean,
		own: Context,
	): Promise<Planned | Refused> {
		const { change, source, label } = each;
		// What is published is what was previewed: a folder source read again in place, a copy still whole.
		const staged = changeStaged(change);
		if (staged !== undefined && staged.copy === undefined && !(await this.#asPreviewed(staged, own)))
			return refused(`${label}: the source changed since you looked: look it up again`);
		if (staged?.copy !== undefined && !(await copyHolds(this.#options.copies, staged.copy, source, staged.artifact)))
			return refused(`${label}: its copy is gone: look it up again`);
		const view = list.sources.find((entry) => entry.source === source);
		const before = stored.records.find((entry) => entry.source === source);
		const now = epochNow();
		switch (change.kind) {
			case "add": {
				const { staged } = change;
				if (view !== undefined) return refused(`${label} is listed already`);
				if (!this.#options.policy.admits(source)) return refused(`${label}: not allowed by device policy`);
				// Windows: a junction still there (a removal waiting for the start) changes only at the next start.
				if (deferring) return refused(`${label}: its earlier link goes at the next start: restart, then add it`);
				return planned(each, before, {
					app: {
						kind: "put",
						row: { source, request: staged.request, addedAt: now, ...appColumns(staged.artifact) },
					},
					record: { kind: "put", row: installedRecord(source, "app", staged, undefined, now) },
					outcome: { kind: "installed", artifact: staged.artifact },
					staged,
					action: { kind: "set", target: stagedTarget(this.#options.copies, staged) },
					restartNeeded: false,
				});
			}
			case "update":
			case "follow": {
				if (view === undefined) {
					// Staged for an entry no layer lists any more: stale (its copy goes with the refusal).
					if (staged !== undefined || change.kind === "update" || before === undefined)
						return refused(`${label} is no longer listed: look it up again`);
					// Only a drop made against this very record unlinks it and deletes it.
					if (change.revision !== before.revision)
						return refused(`${label} changed since it was looked at: look it up again`);
					return dropped(each, before, deferring);
				}
				// The record as the change was made against: the staged copy's, and a follow's own revision.
				const revision = before?.revision ?? 0;
				const stale =
					(change.kind === "follow" && change.revision !== revision) ||
					(staged !== undefined && staged.against.revision !== revision);
				if (stale) return refused(`${label} changed since it was looked at: look it up again`);
				if (view.layer !== "admin" && !view.admitted) return refused(`${label}: not allowed by device policy`);
				if (staged === undefined) return await this.#followWithout(each, view, before, deferring);
				if (staged.request !== view.request)
					return refused(`${label}'s request changed since it was looked at: look it up again`);
				// The entry it was staged for, in both directions: a file's entry gone (the app's row back) or come.
				if (staged.against.generation !== view.generation)
					return refused(`${label}: pi.json changed since it was looked at`);
				// A follow makes a source match the list: one that does already takes nothing staged meanwhile.
				if (change.kind === "follow" && view.case === "current")
					return refused(`${label} is current already: nothing to follow`);
				// A case that names its artifact (exact recovery, an unshadowing) takes that one exactly, never a newer.
				if (change.kind === "follow" && view.wanted !== undefined && !sameArtifact(staged.artifact, view.wanted))
					return refused(`${label}: ${shownVersion(view.wanted)} is wanted, not ${shownVersion(staged.artifact)}`);
				const running = before === undefined ? undefined : runningOf(before);
				const app: Planned["app"] =
					view.layer === "app" && view.case !== "unshadowed"
						? {
								kind: "put",
								row: {
									source,
									request: staged.request,
									addedAt: appAddedAt(stored.app, source, now),
									...appColumns(staged.artifact),
								},
							}
						: { kind: "keep" };
				if (deferring && before !== undefined && running !== undefined) {
					// The running junction keeps serving: the new copy is the committed target, in the layer it is for,
					// linked at the next start.
					const row = {
						...withoutRevision(before),
						layer: view.layer,
						request: staged.request,
						...targetColumns(staged.artifact),
						targetCopy: staged.copy,
						pending: "install",
						pendingWhy: RESTART,
					};
					return planned(each, before, {
						app,
						record: { kind: "put", row },
						outcome: { kind: "pending", why: RESTART },
						staged,
						action: { kind: "defer", pending: "install" },
						restartNeeded: true,
					});
				}
				const outcome: SourceOutcome =
					running === undefined
						? { kind: "installed", artifact: staged.artifact }
						: change.kind === "update"
							? { kind: "updated", from: running, to: staged.artifact }
							: { kind: "retried", artifact: staged.artifact };
				const row = {
					...installedRecord(source, view.layer, staged, before, now),
					boundary: boundary ?? before?.boundary ?? [],
				};
				const replacing = running !== undefined && !sameArtifact(running, staged.artifact);
				return planned(each, before, {
					app,
					record: { kind: "put", row },
					outcome,
					staged,
					action: { kind: "set", target: stagedTarget(this.#options.copies, staged) },
					restartNeeded: replacing && staged.external,
				});
			}
			case "remove": {
				if (view === undefined) return refused(`${label} is no app source`);
				if (view.layer !== "app")
					return refused(
						view.layer === "file"
							? `${label} is listed in pi.json: edit the file`
							: `${label} is required by device policy`,
					);
				if ((before?.revision ?? 0) !== change.revision)
					return refused(`${label} changed since it was looked at: look it up again`);
				const removal = dropped(each, before, deferring);
				return { ...removal, app: { kind: "delete" } };
			}
		}
	}

	/**
	 * What's new's boundary of each update or follow replacing a running copy: each of its plugins' manifest version as
	 * the last judged discovery read it from the copy that runs until now.
	 */
	#boundaries(
		prepared: readonly Prepared[],
		records: readonly SourceRecord[],
	): ReadonlyMap<PluginSourceKey, SourceRecord["boundary"]> {
		const boundaries = new Map<PluginSourceKey, SourceRecord["boundary"]>();
		const rows = this.#bound().rows();
		for (const { change, source, link } of prepared) {
			if (change.kind === "remove" || change.kind === "add" || change.staged === undefined) continue;
			if (records.find((each) => each.source === source)?.copy === undefined) continue;
			const versions: { plugin: PluginName; version: string }[] = [];
			for (const { plugin, manifest } of rows.all) {
				if (manifest === null || (plugin !== link && !plugin.startsWith(`${link}/`))) continue;
				versions.push({ plugin: manifest.name, version: manifest.version });
			}
			boundaries.set(source, versions);
		}
		return boundaries;
	}

	/** Whether folder source `staged` reads now as its preview showed it: its plugins, their manifests, its peers. */
	async #asPreviewed(staged: Staged, own: Context): Promise<boolean> {
		const pi = this.#stagingContext(staged.link, staged.against);
		const again = await stage(staged.request, undefined, pi, own);
		return again.kind === "staged" && samePreview(staged, again);
	}

	/**
	 * A follow with no staged copy: a pending install flipped again (only while it still stands: the record's layer and
	 * request the effective ones), or what may run linked again, only as its case names it and only whole (never a copy
	 * or folder that is gone). An unshadowed source whose approved artifact isn't fetched stops the file's copy: its
	 * record keeps the approved artifact as the exact target. On Windows a link that would change waits for the start.
	 */
	async #followWithout(
		each: Prepared,
		view: SourceView,
		before: SourceRecord | undefined,
		deferring: boolean,
	): Promise<Planned | Refused> {
		const nothing = refused(`${each.label} has nothing fetched to link: retry fetches it`);
		if (before === undefined) return nothing;
		const target = targetOf(before);
		const pending = before.pending === "install" && target !== undefined;
		if (pending && (before.layer !== view.layer || before.request !== view.request))
			return refused(`${each.label}'s pending change no longer stands: look it up again`);
		const artifact = pending ? target : view.mayRun;
		const named = artifact !== undefined && (view.wanted === undefined || sameArtifact(artifact, view.wanted));
		if (artifact === undefined || !named) {
			return view.case === "unshadowed" && view.wanted !== undefined
				? this.#unshadowedStopped(each, view, view.wanted, before, deferring)
				: nothing;
		}
		const copy = pending ? before.targetCopy : before.copy;
		const linked = await this.#whole(artifact, copy, each.source);
		if (linked === undefined) return refused(`${each.label}: ${shownVersion(artifact)} is gone: retry fetches it`);
		if (deferring && (await linkTarget(this.#options.root, each.link)) !== linked) {
			// The next start links it: a pending install keeps its intent; a plain relink needs no record change.
			const row = pending ? { ...withoutRevision(before), pendingWhy: RESTART } : withoutRevision(before);
			return planned(each, before, {
				app: { kind: "keep" },
				record: { kind: "put", row },
				outcome: { kind: "pending", why: RESTART },
				staged: undefined,
				action: { kind: "defer", pending: "install" },
				restartNeeded: true,
			});
		}
		const row = pending
			? {
					...withoutRevision(before),
					...runningColumns(artifact),
					runningRequest: before.request,
					copy,
					...targetColumns(undefined),
					targetCopy: undefined,
					pending: "none",
					pendingWhy: undefined,
				}
			: { ...withoutRevision(before), pending: "none", pendingWhy: undefined };
		return planned(each, before, {
			app: { kind: "keep" },
			record: { kind: "put", row },
			outcome: { kind: "retried", artifact: pending ? artifact : null },
			staged: undefined,
			action: { kind: "set", target: linked },
			restartNeeded: false,
		});
	}

	/** Where `artifact` of `source` is whole now: its folder, or `copy`'s repository holding it; undefined when gone. */
	async #whole(artifact: Artifact, copy: string | undefined, source: PluginSourceKey): Promise<string | undefined> {
		if (artifact.kind === "dir") return (await folderExists(artifact.path)) ? artifact.path : undefined;
		if (copy === undefined || !(await copyHolds(this.#options.copies, copy, source, artifact))) return undefined;
		return copyPackage(this.#options.copies, copy);
	}

	/**
	 * The file's copy of an unshadowed source stopped while the app's approved artifact (`approved`) isn't fetched: the
	 * link removed, the record the app's with nothing running and `approved` as its exact target.
	 */
	#unshadowedStopped(
		each: Prepared,
		view: SourceView,
		approved: Artifact,
		before: SourceRecord,
		deferring: boolean,
	): Planned {
		const row = {
			...withoutRevision(before),
			layer: view.layer,
			request: view.request,
			...runningColumns(undefined),
			runningRequest: undefined,
			copy: undefined,
			...targetColumns(approved),
			targetCopy: undefined,
			pending: deferring ? "remove" : "none",
			pendingWhy: deferring ? RESTART : undefined,
		};
		const why = `the file's copy stopped; ${shownVersion(approved)} is fetched by a retry`;
		return planned(each, before, {
			app: { kind: "keep" },
			record: { kind: "put", row },
			outcome: { kind: "pending", why: deferring ? RESTART : why },
			staged: undefined,
			action: deferring ? { kind: "defer", pending: "remove" } : { kind: "remove" },
			restartNeeded: deferring,
		});
	}

	/**
	 * Flips `planned`'s link: made or pointed elsewhere (nothing changed when it points there already) or removed; a
	 * deferred change waits for the next start.
	 */
	async #flip(
		planned: Planned,
	): Promise<
		| { readonly kind: "flipped"; readonly changed: boolean }
		| { readonly kind: "pending"; readonly pending: "install" | "remove"; readonly why: string }
	> {
		const { root } = this.#options;
		const { action, link, source } = planned;
		const failed = (pending: "install" | "remove", error: unknown) => ({
			kind: "pending" as const,
			pending,
			why: `its link could not change: ${error instanceof Error ? error.message : String(error)}`,
		});
		switch (action.kind) {
			case "defer":
				return { kind: "pending", pending: action.pending, why: RESTART };
			case "remove":
				try {
					const there = (await linkTarget(root, link)) !== undefined;
					await removeLink(root, link);
					this.#complete.delete(source);
					this.#needsP4.delete(source);
					return { kind: "flipped", changed: there };
				} catch (error) {
					return failed("remove", error);
				}
			case "set":
				try {
					const there = (await linkTarget(root, link)) === action.target;
					if (!there) await publishLink(root, link, action.target);
					this.#complete.add(source);
					await this.#readPeer(source, action.target);
					return { kind: "flipped", changed: !there };
				} catch (error) {
					return failed("install", error);
				}
		}
	}
}

/** How long installing a copy's dependencies may take (`npm install` per install top): a large tree on a slow link. */
const INSTALL_MS = 10 * 60_000;

/** Why a change waits for a restart (Windows replaces a link only at a start). */
const RESTART = "restart";

/** A submission whose every change was refused: nothing written, nothing owed. */
class AllRefused extends Error {
	readonly outcomes: readonly {
		readonly source: PluginSourceKey;
		readonly label: string;
		readonly outcome: SourceOutcome;
	}[];

	constructor(outcomes: AllRefused["outcomes"]) {
		super("p4: every plugin source change was refused");
		this.outcomes = outcomes;
	}
}

/** The start's plan with the `pi.json` generation it was judged on (the startup commit is fenced by it). */
type StartupPlan = StartPlan & { readonly generation: number };

/** A publication's revalidation: the records it read, the generation it is fenced by, the refusals and the rest. */
type Judged = {
	readonly stored: { readonly app: readonly AppSource[]; readonly records: readonly SourceRecord[] };
	readonly generation: number;
	readonly outcomes: readonly {
		readonly source: PluginSourceKey;
		readonly label: string;
		readonly outcome: SourceOutcome;
	}[];
	readonly passing: readonly Planned[];
};

/** What a publication answers the queue, and whether a restart is needed. */
type Published = { readonly publication: SourcePublished; readonly restartNeeded: boolean };

/** The source a change is of. */
function changeSource(change: SourceChange): PluginSourceKey {
	switch (change.kind) {
		case "add":
		case "update":
			return change.staged.source;
		case "remove":
		case "follow":
			return change.source;
	}
}

/** The staged copy or folder a change publishes, if any. */
function changeStaged(change: SourceChange): Staged | undefined {
	return change.kind === "remove" ? undefined : change.staged;
}

/** A change prepared for its turn, or its failure (its copy discarded). */
type Installed =
	| { readonly kind: "prepared"; readonly prepared: Prepared }
	| { readonly kind: "failed"; readonly entry: Submitted["changes"][number] };

/** A change ready for its turn: its source, label and link. */
type Prepared = {
	readonly change: SourceChange;
	readonly source: PluginSourceKey;
	readonly label: string;
	readonly link: string;
};

/** Whether two stagings of one folder show the same: its plugins (path, final name, facets, manifest), peers, offers. */
function samePreview(a: Staged, b: Staged): boolean {
	return (
		sameList(a.plugins, b.plugins, samePlugin) &&
		sameList(a.peers, b.peers, (x, y) => x.package === y.package && x.range === y.range) &&
		sameList(a.offered, b.offered, (x, y) => x === y)
	);
}

/** Whether two staged plugins show the same. */
function samePlugin(a: StagedPlugin, b: StagedPlugin): boolean {
	const [x, y] = [a.manifest, b.manifest];
	return (
		a.path === b.path &&
		a.chordName === b.chordName &&
		sameList(a.facets, b.facets, (f, g) => f === g) &&
		x.name === y.name &&
		x.version === y.version &&
		x.title === y.title &&
		x.description === y.description &&
		x.icon === y.icon &&
		x.default === y.default &&
		sameList(x.requires, y.requires, (f, g) => f === g)
	);
}

/** Whether `a` and `b` hold the same items in the same order, by `same`. */
function sameList<T>(a: readonly T[], b: readonly T[], same: (x: T, y: T) => boolean): boolean {
	return a.length === b.length && a.every((item, index) => same(item, b[index] as T));
}

/** What a publication does to a source's link. */
type LinkAction =
	| { readonly kind: "set"; readonly target: string }
	| { readonly kind: "remove" }
	/** Committed as a pending intent the next start makes (Windows: an existing junction changes only then). */
	| { readonly kind: "defer"; readonly pending: "install" | "remove" };

/** What committing a change writes and does. */
type Planned = {
	readonly kind: "planned";
	readonly source: PluginSourceKey;
	readonly label: string;
	readonly link: string;
	/** The app's row: written, deleted, or left as it is. */
	readonly app:
		| { readonly kind: "put"; readonly row: AppSource }
		| { readonly kind: "delete" }
		| { readonly kind: "keep" };
	readonly record:
		| { readonly kind: "put"; readonly row: Omit<SourceRecord, "revision"> }
		| { readonly kind: "delete" };
	/** The record before the commit: what a failed flip falls back to. */
	readonly before: SourceRecord | undefined;
	readonly outcome: SourceOutcome;
	/** The staged copy or folder it publishes, if any (the candidate check judges its plugins). */
	readonly staged: Staged | undefined;
	readonly action: LinkAction;
	readonly restartNeeded: boolean;
};

/** A change refused at its turn, and why. */
type Refused = { readonly kind: "refused"; readonly why: string };

/** A planned change of `each` over its record `before`. */
function planned(
	each: Prepared,
	before: SourceRecord | undefined,
	parts: Omit<Planned, "kind" | "source" | "label" | "link" | "before">,
): Planned {
	return { kind: "planned", source: each.source, label: each.label, link: each.link, before, ...parts };
}

/** A refusal saying `why`. */
function refused(why: string): Refused {
	return { kind: "refused", why };
}

/**
 * The drop of `each`'s record `before`: unlinked and deleted; on Windows (`deferring`) kept as a pending removal the
 * next start makes, its junction serving until then.
 */
function dropped(each: Prepared, before: SourceRecord | undefined, deferring: boolean): Planned {
	if (deferring && before !== undefined) {
		return planned(each, before, {
			app: { kind: "keep" },
			record: { kind: "put", row: { ...withoutRevision(before), pending: "remove", pendingWhy: RESTART } },
			outcome: { kind: "pending", why: RESTART },
			staged: undefined,
			action: { kind: "defer", pending: "remove" },
			restartNeeded: true,
		});
	}
	return planned(each, before, {
		app: { kind: "keep" },
		record: { kind: "delete" },
		outcome: { kind: "removed" },
		staged: undefined,
		action: { kind: "remove" },
		restartNeeded: false,
	});
}

/**
 * The record a failed flip of `planned` leaves: a removal's record back, marked pending removal; a link that didn't
 * change keeps what ran before as the running artifact (it still serves), the committed one its target, pending.
 */
function flipFailedRecord(
	planned: Planned,
	committed: SourceRecord | undefined,
	why: string,
): Omit<SourceRecord, "revision"> | undefined {
	const { action, before } = planned;
	if (action.kind === "remove") {
		const record = committed ?? before;
		return record === undefined ? undefined : { ...withoutRevision(record), pending: "remove", pendingWhy: why };
	}
	if (committed === undefined) return undefined;
	return {
		...withoutRevision(committed),
		...runningColumns(before === undefined ? undefined : runningOf(before)),
		runningRequest: before?.runningRequest,
		copy: before?.copy,
		...targetColumns(runningOf(committed)),
		targetCopy: committed.copy,
		pending: "install",
		pendingWhy: why,
	};
}

/** A record of `source` in `layer` running `staged` (its copy, or its folder), its What's new boundary kept. */
function installedRecord(
	source: PluginSourceKey,
	layer: SourceLayer,
	staged: Staged,
	record: SourceRecord | undefined,
	now: EpochMs,
): Omit<SourceRecord, "revision"> {
	return {
		source,
		layer,
		request: staged.request,
		...runningColumns(staged.artifact),
		runningRequest: staged.request,
		copy: staged.copy,
		...targetColumns(undefined),
		targetCopy: undefined,
		pending: "none",
		pendingWhy: undefined,
		failedRequest: record?.failedRequest,
		failedWhy: record?.failedWhy,
		publishedAt: now,
		boundary: record?.boundary ?? [],
	};
}

/** The app row's artifact columns for `artifact`. */
function appColumns(artifact: Artifact) {
	const { kind, ...rest } = artifactColumns(artifact);
	return { artifactKind: kind, ...rest };
}

/** When the app first added `source` (now for a new one). */
function appAddedAt(app: readonly AppSource[], source: PluginSourceKey, now: EpochMs): EpochMs {
	return app.find((row) => row.source === source)?.addedAt ?? now;
}

/** Where a staged source's link points: its copy's repository, or its folder. */
function stagedTarget(copies: string, staged: Staged): string {
	switch (staged.artifact.kind) {
		case "dir":
			return staged.artifact.path;
		case "npm":
		case "git":
			// A fetched artifact is always staged into a copy (`staging.ts` `newCopy`).
			return copyPackage(copies, staged.copy as string);
	}
}

/** `record` without its revision (a publication raises it). */
function withoutRevision(record: SourceRecord): Omit<SourceRecord, "revision"> {
	const { revision: _revision, ...rest } = record;
	return rest;
}

/** A record as the startup commit leaves it for `change`. */
function startupRecord(
	record: SourceRecord,
	change: Exclude<StartupChange, { kind: "delete" }>,
): Omit<SourceRecord, "revision"> {
	const base = withoutRevision(record);
	switch (change.kind) {
		case "promote":
			return {
				...base,
				...runningColumns(change.running),
				runningRequest: record.request,
				copy: change.copy,
				...targetColumns(undefined),
				targetCopy: undefined,
				pending: "none",
				pendingWhy: undefined,
				publishedAt: epochNow(),
			};
		case "recover":
			return { ...base, targetCopy: undefined, pending: "none", pendingWhy: undefined };
		case "supersede":
			return { ...base, ...targetColumns(undefined), targetCopy: undefined, pending: "none", pendingWhy: undefined };
	}
}

/** `before` with `written` replacing its rows by key, `removed` dropped. */
function mergeRecords(
	before: readonly SourceRecord[],
	written: readonly SourceRecord[],
	removed: readonly PluginSourceKey[],
): SourceRecord[] {
	const byKey = new Map(before.map((record) => [record.source, record]));
	for (const source of removed) byKey.delete(source);
	for (const record of written) byKey.set(record.source, record);
	return [...byKey.values()];
}

/** The app's rows after `passing` committed. */
function mergeApp(before: readonly AppSource[], passing: readonly Planned[]): AppSource[] {
	const byKey = new Map(before.map((row) => [row.source, row]));
	for (const { app, source } of passing) {
		if (app.kind === "delete") byKey.delete(source);
		if (app.kind === "put") byKey.set(source, app.row);
	}
	return [...byKey.values()];
}

/** Whether two attempts were tried with the same inputs. */
function sameInputs(a: FailedInputs, b: FailedInputs): boolean {
	return a.request === b.request && a.layer === b.layer && a.generation === b.generation && a.revision === b.revision;
}

/** The inputs a listed source is tried with now. */
function viewInputs(view: SourceView): FailedInputs {
	return {
		request: view.request,
		layer: view.layer,
		generation: view.generation ?? null,
		revision: view.record?.revision ?? 0,
	};
}

/** The inputs a dropped record is tried with now (unlinked by a follow). */
function droppedInputs(record: SourceRecordBootstrap): FailedInputs {
	return { request: record.request, layer: record.layer as SourceLayer, generation: null, revision: record.revision };
}

/** The report of `pi.json` entry `index`, listed as `view`. */
function entryReport(
	index: number,
	view: SourceView,
	failed: Extract<ListedState, { kind: "failed" }> | undefined,
): ConfigEntryReport {
	const at = `/plugins/sources/${index}`;
	if (view.layer === "admin")
		return {
			at,
			layer: "pi",
			status: "not-applied",
			text: `${view.label}: listed by device policy: its entry applies, not this one`,
		};
	if (!view.admitted)
		return { at, layer: "pi", status: "not-applied", text: `${view.label}: not allowed by device policy` };
	if (view.case === "current") return { at, layer: "pi", status: "applied", text: view.label };
	if (view.mayRun !== undefined)
		return { at, layer: "pi", status: "held", text: `${view.label}: the previous copy runs` };
	return {
		at,
		layer: "pi",
		status: failed === undefined ? "waiting" : "not-applied",
		text: failed === undefined ? `${view.label}: installing` : failed.why,
	};
}

/** The real path of each folder entry of `entries` (a trust boundary: `pi.json`'s), by its written path from `file`. */
function places(entries: readonly unknown[], file: string): ReadonlyMap<string, string> {
	const real = new Map<string, string>();
	for (const entry of entries) {
		const spec = typeof entry === "string" ? parseSource(entry, dirname(file)) : undefined;
		if (spec?.kind !== "dir") continue;
		const placed = placeSource(spec);
		if (placed.kind === "dir" && placed.path !== spec.path) real.set(spec.path, placed.path);
	}
	return real;
}

/** The file of the last of `sources` setting what `field` reads (a later source wins), if a file set it. */
function fileSetting(
	sources: readonly SourceRead<PiConfig>[],
	field: (value: PiConfig) => unknown,
): string | undefined {
	const source = sources.findLast((each) => field(each.value) !== undefined)?.source;
	return source?.kind === "file" ? source.path : undefined;
}

/** Whether the source link `name` is in `root` now. */
async function linkExists(root: string, name: string): Promise<boolean> {
	return (await lstat(join(root, name)).catch(() => undefined)) !== undefined;
}

/** Whether `path` is a folder there now. */
async function folderExists(path: string): Promise<boolean> {
	return (await lstat(path).catch(() => undefined))?.isDirectory() === true;
}

/**
 * A git source's update: the remote's commit at the recorded ref (exact line), other than the running one; its peer is
 * known only once fetched, at Update. A commit pins.
 */
async function gitUpdate(
	running: Extract<Artifact, { kind: "git" }>,
	context: Context,
	cwd: string,
): Promise<UpdateCheck> {
	const ref =
		running.ref.kind === "branch"
			? `refs/heads/${running.ref.name}`
			: running.ref.kind === "head"
				? "HEAD"
				: undefined;
	if (ref === undefined) return { kind: "current" };
	const commit = (await lsRemote(running.url, [ref], cwd, context)).get(ref);
	if (commit === undefined) return { kind: "failed", why: `${running.url} has no ${ref}` };
	if (commit === running.commit) return { kind: "current" };
	return { kind: "available", to: { ...running, commit }, blocked: null };
}
