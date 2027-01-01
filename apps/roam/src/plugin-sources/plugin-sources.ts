// The base's plugin-source operations (target §21, "Plugin sources"; base.md "Plugin sources"), for the control plugin
// through `ServerRuntime.plugins.sources`: the effective list followed, a request read from text, the inert preview,
// and every change of a record after the start through `submit`: dependencies installed, then at its turn in the
// plugins' one change queue (`ServerRuntime.plugins.change`) its `publish` revalidates, commits both tables in one
// transaction and flips the links (each change planned by `publication.ts`); an install goes the same way with all it
// brings along (`install.ts`), all of it or nothing. The start's part: the links converged before discovery, the
// startup commit as the queue's first turn, then the sweep; the list is `starting` until both are done. The rows and
// reports are `listing.ts`'s, the update checks `update-check.ts`'s; this object keeps the state.

import { lstat, readFile, realpath } from "node:fs/promises";
import { dirname, join, sep } from "node:path";
import { type Context, withAbortSignal } from "@earendil-works/chord/context";
import { installDependencies } from "@earendil-works/chord/plugins";
import {
	type Artifact,
	BACKGROUND_CONTEXT,
	epochNow,
	type FollowAttach,
	type FollowObserver,
	type PluginMarks,
	type PluginName,
	type PluginOnOff,
	type PluginOrigin,
	type PluginRowV2,
	type PluginSourceKey,
	type PluginSwitch,
	type Rollout,
	type SourceOutcome,
	shownVersion,
	sleep,
	type UpdateCheck,
} from "@earendil-works/pi-roam/v1";
import type { PublishChange, SettledAnswer, SourcePublished } from "@earendil-works/pi-roam/v1/server";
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
import { type CandidateChange, judgeCandidates, type RequiredCheck } from "./candidates.ts";
import { CommandFailed, npmReason, shown } from "./commands.ts";
import { type ContractPackages, ContractsMissing } from "./contract-package.ts";
import {
	completeCopies,
	convergeLinks,
	copyPackage,
	copyState,
	linkTarget,
	publishLink,
	removeLink,
	sweepCopies,
	wholeAt,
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
import {
	changedSince,
	type InstalledNow,
	type StagedInstall,
	type StagedInstallResult,
	stageInstall,
} from "./install.ts";
import {
	droppedInputs,
	entryReport,
	type FailedInputs,
	type ListedState,
	listedSources,
	type SourcesListing,
	sameInputs,
	viewInputs,
} from "./listing.ts";
import {
	AllRefused,
	type Batch,
	changeSource,
	changeStaged,
	flipFailedRecord,
	installChanges,
	installedRecord,
	type Judged,
	mergeApp,
	type Planned,
	type Planning,
	type Prepared,
	type Published,
	plannedChange,
	RESTART,
	type SourceChange,
	samePlugins,
	samePreview,
	wholeOutcomes,
} from "./publication.ts";
import { mergeRecords, sameArtifact, withoutRevision } from "./records.ts";
import { parseSource, placeSource, requestOf, sourceKey, sourceLabel, symlinkName } from "./source.ts";
import {
	discardCopy,
	linkedPlugins,
	offeredOf,
	type Staged,
	type StageResult,
	type StagingContext,
	stage,
} from "./staging.ts";
import { completeRecords, planStart, type StartPlan, startupRecord } from "./start.ts";
import { sourceUpdate } from "./update-check.ts";
import { peerRangeFits, piRoamPeerRange } from "./versions.ts";

/** A request read from text: its key, label and lossless text, or why not. */
export type RequestRead =
	| { readonly kind: "request"; readonly source: PluginSourceKey; readonly label: string; readonly request: string }
	| { readonly kind: "refused"; readonly why: string };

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

/**
 * The base's plugin-source operations: one followed list and its operations; every change of a record is `submit`'s or
 * `install`'s.
 */
export type PluginSources = {
	/** The effective list: `starting` at once, `ready` after the startup commit and the sweep, a new one at every change. */
	readonly listed: FollowAttach<SourcesListing>;
	/** A request from text (a trust boundary): its key, label and lossless request text, or why not. */
	request(text: string, base: string | undefined): RequestRead;
	/** Inert: resolves and fetches the request (or exactly `target`), walks, reads and checks it. No dependency install. */
	stage(request: string, target: Artifact | undefined, context: Context): Promise<StageResult>;
	/**
	 * Inert, as `stage`: `request` with every source its plugins say a required plugin comes from that isn't here, and
	 * the update of each that is here and too old; what `install` takes. Refused or failed as a whole: nothing kept.
	 */
	stageInstall(request: string, context: Context): Promise<StagedInstallResult>;
	/**
	 * Inert, as `stageInstall`: the update of the listed `source` (to exactly `target`, else its newest now) with what its
	 * new version requires; `current` when that runs already.
	 */
	stageUpdate(
		source: PluginSourceKey,
		target: Artifact | undefined,
		context: Context,
	): Promise<StagedInstallResult | { readonly kind: "current" }>;
	/**
	 * Submits a staged install, all of it or nothing: one source that is refused, or whose dependencies or link fail,
	 * leaves none installed or updated, each source's outcome saying why. The one exception: a link that failed when the
	 * way back failed too, where the rest stands and that source is `pending`. `turnOn`: of its `offered`.
	 */
	install(install: StagedInstall, turnOn: readonly PluginName[], context: Context): Promise<Submitted>;
	/**
	 * Installs staged dependencies, then asks the change queue for its turn, whose `publish` revalidates, commits and
	 * flips; answers each source's outcome and the batch's rollout.
	 */
	submit(changes: readonly SourceChange[], context: Context): Promise<Submitted>;
	/** Deletes a staged copy nobody submitted; never rejects (one that can't be deleted waits for the next start). */
	discard(staged: Staged, context: Context): Promise<void>;
	/**
	 * What the source's registry or remote offers beyond its running artifact, judged against this Pi Roam. Reads only.
	 */
	check(source: PluginSourceKey, context: Context): Promise<UpdateCheck>;
};

/** What the base's sources take from the server: places, this Pi Roam, the device policy, the config, the queue. */
export type SourcesOptions = {
	/** The sources root (`<data>/plugin-sources`) and the copies folder (`<data>/plugin-copies`). */
	readonly root: string;
	readonly copies: string;
	readonly home: string;
	readonly version: string;
	readonly kinds: readonly string[];
	readonly hostPackages: ReadonlySet<string>;
	readonly npm: readonly string[] | undefined;
	/** The Pi Roam packages installed plugins were written for, and how long after a start one it lacks is asked for again. */
	readonly contracts: ContractPackages;
	readonly contractsAgainMs?: number;
	/** The device policy's sources and its admission of an owner's source by key. */
	readonly policy: SourcesStartInput;
	readonly config: ServerConfig;
	/** The real paths of every plugin root but the sources root (a folder source may lie in or around none). */
	readonly roots: readonly string[];
	/** The Pi's own `pi.json` (where no source names the file that set a value). */
	readonly piFile: string;
	/** The server's log. */
	log(line: string): void;
	/** Says what the start does now (`pi-roam start` waits while a step is said): a device policy source's install. */
	step(step: string): void;
};

/**
 * Why the start refuses the device policy's plugin sources: each source the start had to install, couldn't, and has no
 * earlier copy of the device policy's to serve, by its label with why.
 */
export class SourcesRefused extends Error {
	readonly problems: readonly string[];

	constructor(problems: readonly string[]) {
		super(`pi-roam: device policy's plugin sources can't be installed: ${problems.join("; ")}`);
		this.name = "SourcesRefused";
		this.problems = problems;
	}
}

/**
 * The start's candidate check (design step 5): the plugins found with the provisional links as they stand, judged by
 * the selection's rules and the required set: why a link's plugin would be refused, by link, and the required set's
 * problems (none: it holds).
 */
export type CandidateCheck = (context: Context) => Promise<{
	readonly refused: ReadonlyMap<string, string>;
	readonly required: readonly string[];
}>;

/** What the sources take once the plugins loaded: the store, the change queue, the plugins found now. */
export type SourcesBinding = {
	readonly store: SourcesStore;
	change(change: PublishChange, context: Context): Promise<SettledAnswer>;
	/** Every plugin discovered now: its Chord name and real folder. */
	plugins(): readonly { readonly name: string; readonly dir: string }[];
	/** Chord's marks, followed: the Chord names whose dependencies are marked for install among them. */
	readonly marks: FollowAttach<PluginMarks>;
	/** The last judged discovery's candidates: what a publication's candidate check starts from. */
	candidates(): readonly CandidateRead[];
	/** The required set over a projected discovery: the candidate check's other half. */
	readonly required: RequiredCheck;
	/** The last judged discovery's rows: what a staged plugin's `requires` finds on, a replaced copy's versions. */
	rows(): PluginRows;
	/** What a discovery made now would give, judged as the next Apply's: nothing is installed or taken by it. */
	discovered(context: Context): Promise<Discovered>;
	/** The switch each plugin has now, or would have once it is here, by its name and its manifest's default. */
	switches(): (name: PluginName, byDefault: "on" | "off") => PluginSwitch;
};

/** A judged discovery nobody installed: its rows, and its candidates as a candidate check starts from them. */
export type Discovered = { readonly rows: readonly PluginRowV2[]; readonly candidates: readonly CandidateRead[] };

/** The sources' part of the base's store (`PluginStateStore`). */
export type SourcesStore = {
	publishSources(
		publication: {
			readonly app: readonly AppSource[];
			readonly appRemoved: readonly PluginSourceKey[];
			readonly records: readonly Omit<SourceRecord, "revision">[];
			readonly recordsRemoved: readonly PluginSourceKey[];
			readonly switched?: readonly PluginOnOff[];
			readonly unswitched?: readonly PluginName[];
			readonly generation?: number;
		},
		context: Context,
	): Promise<{ readonly records: readonly SourceRecord[] }>;
	readSources(
		args: Record<string, never>,
		context: Context,
	): Promise<{ readonly app: readonly AppSource[]; readonly records: readonly SourceRecord[] }>;
};

/** How long a lookup may take to fetch all its plugins require, beside the source asked for (each fetch 10 minutes). */
const BRING_MS = 20 * 60_000;

/** Why a device policy request is not tried again at a start: its copy failed to load at an earlier one. */
const FAILED_LOAD = "it failed to load at the last start";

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
	/** The device policy's sources the start installed and linked provisionally: the startup commit records them. */
	readonly #provisional = new Map<PluginSourceKey, Staged>();
	/** The device policy's requests whose provisional copy failed to load at the last start, with why: recorded failed. */
	readonly #failedLoads = new Map<PluginSourceKey, { readonly request: string; readonly why: string }>();
	/** The failed state of a listed source, by key, with the inputs it was tried with: in memory, empty at a start. */
	readonly #failed = new Map<PluginSourceKey, Extract<ListedState, { kind: "failed" }>>();
	/**
	 * Sources whose running copy's Pi Roam peer range this Pi Roam doesn't meet, with the range: read when a copy is
	 * linked.
	 */
	readonly #needsPiRoam = new Map<PluginSourceKey, string>();
	/** The sources that lack a Pi Roam package they were written for, with its version: none of them runs. */
	readonly #lacking = new Map<PluginSourceKey, readonly string[]>();
	/** Copies staged and not yet submitted or discarded: the start's sweep keeps them. */
	readonly #staging = new Set<string>();
	/** What planning a change at its turn takes of this object. */
	readonly #planning: Planning;
	/** The tools a staging runs that were found installed. */
	readonly #tools = new Set<string>();
	/** Writes `line` to the server's log, terminal controls stripped (it may hold a command's or Chord's text). */
	readonly #log = (line: string): void => this.#options.log(shown(line));
	/** The Chord names marked for install now (a folder source among them: its dependencies changed). */
	#installMarks: Pick<PluginMarks, "install" | "restart"> = { install: [], restart: [] };
	readonly #listing = new FollowedValue<SourcesListing & ReadonlyJson>({ kind: "starting" });
	readonly listed: FollowAttach<SourcesListing> = this.#listing.attach;

	constructor(options: SourcesOptions) {
		this.#options = options;
		this.#planning = {
			copies: options.copies,
			root: options.root,
			admits: (source) => options.policy.admits(source),
			asPreviewed: (staged, context) => this.#asPreviewed(staged, context),
			offeredNow: (staged) => offeredOf(staged.plugins, this.#stateOf),
			lacksContracts: (source) => this.#lacking.has(source),
		};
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
	async prepare(
		read: SelectionStoreRead,
		boot: ConfigState<PiConfig, unknown>,
		check: CandidateCheck,
		context: Context,
	): Promise<void> {
		const { root, copies } = this.#options;
		await privateDirectory(root);
		await privateDirectory(copies);
		this.#app = read.sources;
		this.#records = read.records;
		this.#readConfig(boot);
		this.#complete = new Set(await completeRecords(read.records, copies));
		this.#list = this.#effective();
		await this.#readFailedLoads();
		this.#plan = (await this.#startPlan(context)).plan;
		await this.#installAdmin(context);
		await this.#checkProvisional(check, context);
		await this.#linkContracts(context);
	}

	/**
	 * Every fetched plugin linked to the contracts it was written for, those not here yet fetched: after an update of Pi
	 * Roam from one that linked none, or of a store restored without them. One attempt, `CONTRACTS_START_MS` at most: a
	 * start never waits for a network that isn't there. What it couldn't fetch is said on each source's row, which has
	 * nothing running then, and fetched once it can be (`#fetchContracts`).
	 */
	async #linkContracts(context: Context): Promise<void> {
		const { root, copies, contracts } = this.#options;
		for (const view of this.#list.sources) {
			const target = await linkTarget(root, view.link);
			// Never in a folder source: its author's `npm install` has the package.
			if (target === undefined || !target.startsWith(`${copies}${sep}`)) continue;
			const missing = [...(await contracts.link(target))].filter((version) => !contracts.has(version));
			if (missing.length > 0) this.#lacking.set(view.source, missing);
		}
		if (this.#lacking.size === 0) return;
		this.#options.step("fetching the Pi Roam packages plugins were written for");
		const deadline = withAbortSignal(AbortSignal.timeout(CONTRACTS_START_MS), context);
		await this.#fetchLacking(deadline, 0);
		context.abortSignal?.throwIfAborted();
	}

	/** Fetches what `#lacking` names, each version once; each source that still lacks one failed, with why. */
	async #fetchLacking(context: Context, retries?: number): Promise<void> {
		const { contracts } = this.#options;
		const why = new Map<string, string>();
		await Promise.all(
			[...new Set([...this.#lacking.values()].flat())].map((version) =>
				contracts.fetch(version, context, retries).catch((error: unknown) => {
					const late = context.abortSignal?.aborted === true;
					const said = error instanceof Error ? error.message : String(error);
					why.set(version, late ? `Pi Roam ${version}, which it was written for, took too long to fetch` : said);
				}),
			),
		);
		for (const [source, versions] of this.#lacking) {
			const view = this.#viewOf(source);
			const lacks = versions.find((version) => !contracts.has(version));
			if (view === undefined) this.#lacking.delete(source);
			if (view === undefined || lacks === undefined) continue;
			const said = `${view.label} doesn't run: ${why.get(lacks)}. Pi tries again by itself`;
			this.#log(`plugin sources: ${said}`);
			this.#failed.set(source, { kind: "failed", why: said, at: epochNow(), inputs: viewInputs(view) });
		}
	}

	/**
	 * Has the sources whose packages are here now (`#lacking`) built and running: their failures forgotten, a rollout of
	 * them queued.
	 */
	#contractsHere(own: Context): void {
		const { contracts } = this.#options;
		const ready = [...this.#lacking].filter(([, versions]) => versions.every((version) => contracts.has(version)));
		if (ready.length === 0) return;
		for (const [source] of ready) {
			this.#lacking.delete(source);
			this.#failed.delete(source);
		}
		if (this.#listing.value.kind === "ready") this.#publishListing();
		const sources = ready.map(([source]) => ({ source, repository: symlinkName(source) }));
		const published = sources.map(({ repository }) => repository);
		this.#bound()
			.change({ kind: "source", sources, publish: async () => ({ published, outcomes: [] }) }, own)
			.catch((error: unknown) => {
				if (own.abortSignal?.aborted === true) return;
				this.#log(`plugin sources: ${error instanceof Error ? error.message : String(error)}`);
			});
	}

	/** Fetches what the start couldn't (`#lacking`), again and again, later each time, until nothing is lacking. */
	async #fetchContracts(own: Context): Promise<void> {
		const first = this.#options.contractsAgainMs ?? CONTRACTS_AGAIN_MS;
		for (let wait = first; this.#lacking.size > 0; wait = Math.min(wait * 2, CONTRACTS_AGAIN_MAX_MS)) {
			await sleep(wait, own);
			await this.#fetchLacking(own);
			if (this.#listing.value.kind === "ready") this.#publishListing();
			this.#contractsHere(own);
		}
	}

	/**
	 * The device policy's requests whose provisional copy an earlier start linked and failed to load (`loadFailed` in its
	 * `copy.json`), not tried again at this start. Read from every copy, not only the one linked now: a start that
	 * stopped before its commit (another source refused) relinked the earlier copy, and the failed one stays on disk
	 * until a startup commit records its request failed and sweeps it.
	 */
	async #readFailedLoads(): Promise<void> {
		const waiting = this.#list.sources.filter(({ layer, case: kind }) => layer === "admin" && kind !== "current");
		if (waiting.length === 0) return;
		const copies = await completeCopies(this.#options.copies);
		for (const view of waiting) {
			// The copy the record runs is no failed one, whatever its mark says (a Retry that couldn't clear it).
			const failed = copies.some(
				({ id, record }) =>
					id !== view.record?.copy &&
					record.source === view.source &&
					record.loadFailed &&
					record.request === view.request,
			);
			if (failed) this.#failedLoads.set(view.source, { request: view.request, why: FAILED_LOAD });
		}
	}

	/**
	 * The start's candidate check over the provisional links (design step 5): the device policy's sources installed now
	 * and the standing pending updates the plan linked (step 3). One whose plugin the selection would refuse, or every one
	 * when the required set doesn't hold, goes back to its earlier copy, its row failed; with none, a device policy
	 * source refuses the start, an owner's links nothing (the owner's sources never stop a start). Then judged again,
	 * until it holds or none is left.
	 */
	async #checkProvisional(check: CandidateCheck, context: Context): Promise<void> {
		for (;;) {
			const promoted = (this.#plan?.changes ?? []).flatMap((change) => {
				const view = change.kind === "promote" ? this.#viewOf(change.source) : undefined;
				return view === undefined ? [] : [view];
			});
			if (this.#provisional.size === 0 && promoted.length === 0) return;
			const judged = await check(context);
			const whyOf = (link: string) =>
				judged.refused.get(link) ?? (judged.required.length > 0 ? judged.required.join("; ") : undefined);
			const staged = [...this.#provisional.values()].flatMap((each) => {
				const why = whyOf(each.link);
				return why === undefined ? [] : [{ staged: each, why: `${each.label}: ${why}` }];
			});
			const pending = promoted.flatMap((view) => {
				const why = whyOf(view.link);
				return why === undefined ? [] : [{ view, why: `${view.label}: ${why}` }];
			});
			if (staged.length + pending.length === 0) return;
			const problems: string[] = [];
			for (const { staged: each, why } of staged) {
				this.#provisional.delete(each.source);
				const view = this.#viewOf(each.source);
				const back = view !== undefined && (await this.#putBack(view));
				await this.discard(each, context);
				if (view === undefined || !back) problems.push(why);
				else this.#earlierServes(view, why);
			}
			for (const { view, why } of pending) {
				const plan = this.#plan;
				// The pending update stays the record's intent, tried again at the next start or by Retry.
				if (plan !== undefined)
					this.#plan = { ...plan, changes: plan.changes.filter((change) => change.source !== view.source) };
				const back = await this.#putBack(view);
				if (view.layer === "admin" && !back) problems.push(why);
				else if (view.layer === "admin") this.#earlierServes(view, why);
				else {
					this.#log(`plugin sources: ${why}; ${back ? "its earlier copy serves" : "nothing of it runs"}`);
					this.#failed.set(view.source, { kind: "failed", why, at: epochNow(), inputs: viewInputs(view) });
				}
			}
			if (problems.length > 0) throw new SourcesRefused(problems);
		}
	}

	/** `source`'s entry in the list now. */
	#viewOf(source: PluginSourceKey): SourceView | undefined {
		return this.#list.sources.find((each) => each.source === source);
	}

	/** Points `view`'s link back at its earlier copy (the one its record runs), or removes it with none: whether it had one. */
	async #putBack(view: SourceView): Promise<boolean> {
		const earlier = await this.#earlierTarget(view);
		if (earlier !== undefined) await publishLink(this.#options.root, view.link, earlier);
		else await removeLink(this.#options.root, view.link);
		return earlier !== undefined;
	}

	/** Where `view`'s earlier copy is (the one its record runs), when it may run. */
	async #earlierTarget(view: SourceView): Promise<string | undefined> {
		if (view.mayRun === undefined || view.record === undefined) return undefined;
		return wholeAt(view.mayRun, view.record.copy, view.source, this.#options.copies);
	}

	/**
	 * Marks every copy linked provisionally at this start (the device policy's installs, the pending updates the plan
	 * linked) as failed to load (`loadFailed`): its plugins refused the load, so the next start serves the earlier copy
	 * instead of trying it again. A folder source has no copy to mark.
	 */
	async markLoadFailed(): Promise<void> {
		// The pending updates the plan linked are provisional too: their target copies.
		const promoted = (this.#plan?.changes ?? []).flatMap((change) =>
			change.kind === "promote" ? [change.copy] : [],
		);
		const copies = [...[...this.#provisional.values()].map(({ copy }) => copy), ...promoted];
		for (const copy of copies) {
			if (copy === undefined) continue;
			const state = await copyState(this.#options.copies, copy);
			if (state.kind === "complete")
				await writeCopyRecord(this.#options.copies, copy, { ...state.record, loadFailed: true });
		}
	}

	/**
	 * The device policy's sources whose case needs a fetch (not installed yet, a changed request, a lost copy), each
	 * staged now, before discovery: fetched (or its folder read), its dependencies installed, linked provisionally (the
	 * startup commit records it). One that fails keeps the device policy's earlier copy serving, its row failed with why;
	 * with none the start is refused (`SourcesRefused`). A request whose copy failed to load at an earlier start is not
	 * tried again (only Retry or another request do).
	 */
	async #installAdmin(context: Context): Promise<void> {
		const problems: string[] = [];
		// A standing pending target the plan linked already (its copy whole) is what the startup commit records.
		const linked = new Set(
			this.#plan?.changes.flatMap((change) => (change.kind === "promote" ? [change.source] : [])),
		);
		for (const view of this.#list.sources) {
			if (view.layer !== "admin" || view.case === "current" || linked.has(view.source)) continue;
			const record = view.record;
			const failed =
				record?.failedRequest === view.request
					? `${view.label}: ${record.failedWhy ?? FAILED_LOAD}`
					: this.#failedLoads.has(view.source)
						? `${view.label}: ${FAILED_LOAD}`
						: undefined;
			if (failed !== undefined) {
				if (view.mayRun === undefined) problems.push(failed);
				else this.#earlierServes(view, failed);
				continue;
			}
			this.#options.step(`installing ${view.label} (device policy)`);
			const result = await this.#stageAdmin(view, context);
			if (result.kind === "staged") continue;
			if (view.mayRun !== undefined) this.#earlierServes(view, result.why);
			else problems.push(result.why);
		}
		if (problems.length > 0) throw new SourcesRefused(problems);
	}

	/**
	 * Device policy source `view`'s request couldn't be installed or loaded (`why`, its label first) and its earlier copy
	 * serves: said in the log, and its row failed until a Retry or another request (the record's revision the startup
	 * commit writes carried over: `#commitPlan`).
	 */
	#earlierServes(view: SourceView, why: string): void {
		this.#log(`plugin sources: ${why}; the device policy's earlier copy serves`);
		const running = view.mayRun === undefined ? "" : ` ${shownVersion(view.mayRun)}`;
		this.#failed.set(view.source, {
			kind: "failed",
			why: `${why}; the device policy's earlier copy${running} runs`,
			at: epochNow(),
			inputs: viewInputs(view),
		});
	}

	/** `view` (a device policy source) staged, its dependencies installed and its link pointed at it provisionally. */
	async #stageAdmin(view: SourceView, context: Context): Promise<StageResult> {
		const against = { generation: undefined, revision: view.record?.revision ?? 0 };
		const pi = this.#stagingContext(view.link, against);
		let result: StageResult;
		try {
			result = await stage(view.request, view.wanted, pi, context);
		} catch (error) {
			if (context.abortSignal?.aborted === true) throw error;
			this.#log(
				`plugin sources: staging ${view.label} failed: ${error instanceof Error ? error.message : String(error)}`,
			);
			return { kind: "failed", why: `${view.label}: staging it failed` };
		}
		if (result.kind !== "staged") return result;
		const { copies, root } = this.#options;
		try {
			if (result.copy !== undefined) {
				await this.#installDependencies(result, result.copy, context);
				const state = await copyState(copies, result.copy);
				if (state.kind === "complete")
					await writeCopyRecord(copies, result.copy, { ...state.record, provisional: true });
			}
			await publishLink(root, view.link, linkedAt(result, copies));
		} catch (error) {
			if (context.abortSignal?.aborted === true) throw error;
			await this.discard(result, context);
			this.#log(`plugin sources: ${view.label}: ${error instanceof Error ? error.message : String(error)}`);
			return { kind: "failed", why: `${view.label}: installing it failed` };
		}
		this.#provisional.set(view.source, result);
		return result;
	}

	/**
	 * The start's plan for the list now (judged on the `pi.json` generation it read), the sources root made to match it:
	 * answers the plan and the links it changed.
	 */
	async #startPlan(context: Context): Promise<{ readonly plan: StartupPlan; readonly changed: readonly string[] }> {
		const { root, copies } = this.#options;
		this.#list = this.#effective();
		const generation = this.#file.generation;
		const started = await planStart(this.#list, copies);
		// The device policy's sources installed at this start keep their provisional links until the commit records them.
		const provisional = [...this.#provisional.values()].map(
			(staged) => [staged.link, linkedAt(staged, copies)] as const,
		);
		const planned = { ...started, links: new Map([...started.links, ...provisional]) };
		const converged = await convergeLinks(root, planned.links, context);
		// A link something else occupies wasn't made: nothing of its source runs, and no pending target is promoted.
		const blocked = new Set<PluginSourceKey>();
		for (const name of converged.occupied) {
			this.#log(`plugin sources: ${join(root, name)} is no link of Pi Roam's: its source isn't linked`);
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

	/**
	 * Reads the Pi Roam peer range of the package linked for `source` at `target`: `needs_pi_roam` when this Pi Roam
	 * isn't in it.
	 */
	async #readPeer(source: PluginSourceKey, target: string): Promise<void> {
		this.#needsPiRoam.delete(source);
		let pkg: unknown;
		try {
			pkg = JSON.parse(await readFile(join(target, "package.json"), "utf8"));
		} catch {
			// No package.json (a folder of facet files), or one npm would refuse too: nothing to say of a Pi Roam range.
			return;
		}
		const range = piRoamPeerRange(pkg);
		if (typeof range === "string" && !peerRangeFits(range, this.#options.version))
			this.#needsPiRoam.set(source, range);
	}

	/**
	 * The startup commit as the change queue's first turn (queued before the plugins load), declaring every record's
	 * link (dropped ones too): a plan made again at the turn may change any of them, owed under its source.
	 */
	startupChange(): PublishChange {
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

	/**
	 * The marks now: the list republished when what is marked for install changed (a folder's dependencies), or which of
	 * those installs only a restart loads (the last Apply's judgement).
	 */
	#marksChanged(marks: PluginMarks): void {
		const { install, restart } = marks;
		if (sameNames(install, this.#installMarks.install) && sameNames(restart, this.#installMarks.restart)) return;
		this.#installMarks = { install, restart };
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
		const result = await this.#staged(request, target, context);
		// A source not listed yet gets the candidate check its turn makes again: a plugin named as one installed, a broken
		// requirement, refused now. A listed source's staging (an update, a follow) is judged at its turn with the batch it
		// goes with, an install's with all it brings along (`stageInstall`): alone, against the names the others give up,
		// it could be refused for a batch that holds.
		if (result.kind !== "staged" || this.#viewOf(result.source) !== undefined || this.#binding === undefined)
			return result;
		const why = await this.#stagedRefusal([result], this.#binding.candidates());
		if (why === undefined) return result;
		await this.discard(result, context);
		return { kind: "refused", why };
	}

	/** Resolves, fetches and checks the request by itself: not against the plugins found now. */
	async #staged(request: string, target: Artifact | undefined, context: Context): Promise<StageResult> {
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
		if (result.kind !== "staged" && this.#needsWork(source)) this.#fail(source, inputs, result.why);
		return result;
	}

	/** Why the candidate check refuses `staged` published together over `today`, if it refuses one. */
	async #stagedRefusal(staged: readonly Staged[], today: readonly CandidateRead[]): Promise<string | undefined> {
		const binding = this.#bound();
		const refused = judgeCandidates(
			staged.map((each) => ({
				link: each.link,
				origin: originOf(this.#viewOf(each.source), each),
				plugins: each.plugins,
			})),
			today,
			await realpath(this.#options.root),
			binding.required,
		);
		const first = staged.find(({ link }) => refused.has(link));
		return first === undefined ? undefined : `${first.label}: ${refused.get(first.link)}`;
	}

	async stageInstall(request: string, context: Context): Promise<StagedInstallResult> {
		const asked = await this.#staged(request, undefined, context);
		return asked.kind === "staged" ? this.#stagedWhole(asked, undefined, context) : asked;
	}

	async stageUpdate(
		source: PluginSourceKey,
		target: Artifact | undefined,
		context: Context,
	): Promise<StagedInstallResult | { readonly kind: "current" }> {
		const view = this.#viewOf(source);
		if (view === undefined) return { kind: "refused", why: `${source} is not listed` };
		const from = view.mayRun ?? null;
		const asked = await this.#staged(view.request, target, context);
		if (asked.kind !== "staged") return asked;
		if (from === null || !sameArtifact(asked.artifact, from)) return this.#stagedWhole(asked, from, context);
		await this.discard(asked, context);
		return { kind: "current" };
	}

	/** `asked` (an update's, of a source running `from`) with all it brings along. */
	#stagedWhole(asked: Staged, from: StagedInstall["from"], context: Context): Promise<StagedInstallResult> {
		return stageInstall(
			asked,
			from,
			{
				now: async (ctx) => this.#installedNow(await this.#bound().discovered(ctx)),
				stage: (each, ctx) => this.#staged(each, undefined, ctx),
				discard: (staged) => this.discard(staged, BACKGROUND_CONTEXT),
				within: BRING_MS,
			},
			context,
		);
	}

	/** The plugins and sources now, as an install is judged by them, `discovered` just now. */
	#installedNow(discovered: Discovered): InstalledNow {
		const { rows, switches } = this.#bound();
		return {
			plugin: (name) => rows().byName(name),
			found: ({ plugin, root, manifest }) =>
				discovered.rows.find(
					(row) =>
						row.verdict.kind === "chosen" &&
						row.plugin === plugin &&
						row.root === root &&
						row.manifest?.name === manifest?.name,
				)?.manifest ?? undefined,
			chosen: rows().all.filter(({ verdict }) => verdict.kind === "chosen"),
			switchOf: switches(),
			refusal: (staged) => this.#stagedRefusal(staged, discovered.candidates),
			list: this.#list,
			home: this.#options.home,
		};
	}

	async discard({ copy }: Staged, _context: Context): Promise<void> {
		// Once: a copy no longer among those staged was submitted, or discarded already.
		if (copy === undefined || !this.#staging.delete(copy)) return;
		await discardCopy(this.#options.copies, copy, this.#log);
	}

	submit(changes: readonly SourceChange[], context: Context): Promise<Submitted> {
		return this.#submit(changes, { kind: "each" }, context);
	}

	install(install: StagedInstall, turnOn: readonly PluginName[], context: Context): Promise<Submitted> {
		return this.#submit(installChanges(install, turnOn), { kind: "whole", install }, context);
	}

	/** `submit`'s and `install`'s one way: `batch` says whether the changes stand or fall together. */
	async #submit(changes: readonly SourceChange[], batch: Batch, context: Context): Promise<Submitted> {
		const prepared: Prepared[] = [];
		const early: Submitted["changes"][number][] = [];
		const seen = new Set<PluginSourceKey>();
		const kept = new Set<string>();
		const drop = async (staged: Staged | undefined) => {
			if (staged !== undefined) await this.discard(staged, BACKGROUND_CONTEXT);
		};
		const dropAll = async () => {
			for (const each of changes) await drop(changeStaged(each));
		};
		for (const change of changes) {
			const source = changeSource(change);
			if (seen.has(source)) {
				// One change per source: two would be judged against one list, and both could pass. Its copy goes unless a
				// change kept holds it (the same staging given twice).
				const staged = changeStaged(change);
				if (staged?.copy !== undefined && !kept.has(staged.copy)) await drop(staged);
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
				// Stopped before the turn: every copy of the batch goes, those not reached yet too.
				await dropAll();
				throw error;
			}
			if (installed.kind === "prepared") prepared.push(installed.prepared);
			else if (batch.kind === "whole") {
				await dropAll();
				const outcomes = wholeOutcomes(batch.install, "failed", installed.why);
				return { changes: outcomes, rollout: { kind: "none" }, restartNeeded: false };
			} else {
				await drop(changeStaged(change));
				// An unshadowed source whose approved copy couldn't be prepared still follows without it, as when its fetch
				// fails: the dropped file entry's copy stops, the approved artifact its target, the failure its state.
				const { label, why } = installed;
				if (change.kind === "follow" && this.#caseOf(source) === "unshadowed") {
					prepared.push({ change: { ...change, staged: undefined }, source, label, link: symlinkName(source) });
				} else early.push({ source, label, outcome: { kind: "failed", why } });
			}
		}
		if (prepared.length === 0) return { changes: early, rollout: { kind: "none" }, restartNeeded: false };
		// Once its turn began, the turn owns the staged copies (it discards those it doesn't commit): a caller that stops
		// waiting then undoes nothing.
		let taken = false;
		let restartNeeded = false;
		let answer: SettledAnswer;
		try {
			answer = await this.#bound().change(
				{
					kind: "source",
					sources: prepared.map(({ source, link }) => ({ source, repository: link })),
					publish: async (own) => {
						taken = true;
						const published = await this.#publish(prepared, batch, own);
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
			return await sourceUpdate(view.spec, running, this.#options, context);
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
		const facts = {
			version: this.#options.version,
			failed: this.#failed,
			needsPiRoam: this.#needsPiRoam,
			installMarks: this.#installMarks,
			home: this.#options.home,
		};
		const sources = listedSources(this.#list, facts);
		this.#listing.set({ kind: "ready", sources, updateChecks: this.#updateChecks } as SourcesListing & ReadonlyJson);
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

	/** `source`'s case in the list now (none: not listed). */
	#caseOf(source: PluginSourceKey): SourceCase | undefined {
		return this.#list.sources.find((each) => each.source === source)?.case;
	}

	/**
	 * Whether `source` needs work: not running what its list asks (current, nothing pending). A failed staging of one
	 * that doesn't (an update's fetch) is that call's answer, never its state, which would offer a Retry with nothing
	 * to do.
	 */
	#needsWork(source: PluginSourceKey): boolean {
		const view = this.#list.sources.find((each) => each.source === source);
		return view?.case !== "current" || (view.record?.pending ?? "none") !== "none";
	}

	/**
	 * Remembers that trying `source` with `inputs` failed: its state until it is tried with other inputs, Retry, or the
	 * next start (a stale failure counts for nothing: `sameInputs`).
	 */
	#fail(source: PluginSourceKey, inputs: FailedInputs, why: string): void {
		// A source the list doesn't know (an add's lookup) has no state to remember it in; a failure of inputs the list
		// no longer has would be ignored, and must not replace one of the inputs now.
		if (!this.#known(source) || !sameInputs(inputs, this.#inputsOf(source, undefined))) return;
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
			const named = new Set<string>();
			for (const { copy, targetCopy } of this.#records) {
				if (copy !== undefined) named.add(copy);
				if (targetCopy !== undefined) named.add(targetCopy);
			}
			// The staging set read live: a staging may begin during the sweep's inventory.
			const kept = (id: string) => named.has(id) || this.#staging.has(id);
			const swept = await sweepCopies(this.#options.root, this.#options.copies, kept, own);
			for (const { copy, why } of swept.deferred)
				this.#log(`plugin sources: copy ${copy} left for the next start: ${why}`);
			const copies = await completeCopies(this.#options.copies);
			await this.#options.contracts.sweep(copies.map(({ id }) => copyPackage(this.#options.copies, id)));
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
		this.#fetchContracts(own).catch((error: unknown) => {
			if (own.abortSignal?.aborted === true) return;
			this.#log(`plugin sources: ${error instanceof Error ? error.message : String(error)}`);
		});
		return { published: [...published], outcomes: [] };
	}

	/** Commits `plan`'s record changes over `records` (none: nothing written); answers the records after. */
	async #commitPlan(
		plan: StartupPlan,
		records: readonly SourceRecord[],
		own: Context,
	): Promise<readonly SourceRecord[]> {
		const byKey = new Map(records.map((record) => [record.source, record]));
		// One write per record, each step composed over the one before it.
		const rows = new Map<PluginSourceKey, Omit<SourceRecord, "revision">>();
		const removed: PluginSourceKey[] = [];
		for (const change of plan.changes) {
			const record = byKey.get(change.source);
			if (record === undefined) continue;
			if (change.kind === "delete") removed.push(change.source);
			else rows.set(change.source, startupRecord(record, change));
		}
		// A device policy request whose copy failed to load at the last start: recorded failed, never tried again at a start.
		for (const [source, failed] of this.#failedLoads) {
			const record = byKey.get(source);
			if (record === undefined) continue;
			const row = rows.get(source) ?? withoutRevision(record);
			rows.set(source, { ...row, failedRequest: failed.request, failedWhy: failed.why });
		}
		// The device policy's sources the start installed: what they run now, as the device policy's, whatever the plan
		// made of the pending intent it replaced (a superseded target, a target recovered by this very install).
		for (const [source, staged] of this.#provisional)
			rows.set(source, installedRecord(source, "admin", staged, byKey.get(source), epochNow()));
		const written = [...rows.values()];
		if (written.length + removed.length > 0) {
			const publication = { app: [], appRemoved: [], records: written, recordsRemoved: removed };
			const committed = await this.#bound().store.publishSources(
				{ ...publication, generation: plan.generation },
				own,
			);
			records = mergeRecords(records, committed.records, removed);
			// A device policy source's failure this start found (its earlier copy serving) holds for the record as written.
			for (const record of committed.records) {
				const failed = this.#failed.get(record.source);
				if (failed !== undefined)
					this.#failed.set(record.source, { ...failed, inputs: { ...failed.inputs, revision: record.revision } });
			}
		}
		for (const change of plan.changes) if (change.kind === "promote") this.#complete.add(change.source);
		for (const [source, staged] of this.#provisional) {
			this.#complete.add(source);
			if (staged.copy === undefined) continue;
			this.#staging.delete(staged.copy);
			const state = await copyState(this.#options.copies, staged.copy);
			if (state.kind === "complete")
				await writeCopyRecord(this.#options.copies, staged.copy, { ...state.record, provisional: false });
		}
		this.#provisional.clear();
		this.#failedLoads.clear();
		return records;
	}

	/**
	 * A flipped change's failure memory: an install or relink forgets the failure; a stop that leaves its source still
	 * waiting for its artifact (the file's copy stopped while the approved one isn't fetched: a pending outcome) keeps
	 * it, for the record's new revision, so the live path doesn't fetch again what just failed.
	 */
	#settled(planned: Planned, committed: readonly SourceRecord[]): void {
		if (planned.outcome.kind !== "pending") this.#lacking.delete(planned.source);
		const failed = this.#failed.get(planned.source);
		if (failed === undefined) return;
		const record = committed.find((each) => each.source === planned.source);
		if (planned.outcome.kind !== "pending" || record === undefined) {
			this.#failed.delete(planned.source);
			return;
		}
		this.#failed.set(planned.source, { ...failed, inputs: { ...failed.inputs, revision: record.revision } });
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
		if (binding === undefined) throw new Error("pi-roam: plugin sources are used before the plugins loaded");
		return binding;
	}

	/**
	 * The staging context of the running Pi now, for the source linked as `link` (its own plugins are no other plugin's
	 * folder: a folder source is read again in place).
	 */
	#stagingContext(link: string, against: StagingContext["against"]): StagingContext {
		const { version, kinds, hostPackages, copies, npm, roots, home, policy } = this.#options;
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
			// The device policy's gate binds the owner's sources only: one the device policy lists itself is admitted.
			admits: (source) =>
				this.#list.sources.some((each) => each.source === source && each.layer === "admin") ||
				policy.admits(source),
			against,
			stateOf: this.#stateOf,
			log: this.#log,
			tools: this.#tools,
			// The sweep keeps a copy from the moment its folder is made until it is submitted or discarded.
			copyMade: (id) => this.#staging.add(id),
			copyGone: (id) => this.#staging.delete(id),
		};
	}

	/**
	 * A change prepared before its turn: its staged copy's dependencies installed (never a folder source's: the author
	 * installs those). A failed install answers `failed` (its copy the caller's to discard).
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
			// Stopped by its caller: no failed attempt, nothing to remember (the caller discards the batch's copies).
			if (context.abortSignal?.aborted === true) throw error;
			const said = error instanceof Error ? error.message : String(error);
			const names = staged.plugins.map(({ manifest }) => manifest.name).join(", ");
			this.#log(`plugin sources: ${label}: installing its dependencies failed: ${said}`);
			const reason = installFailure(error, said);
			const why = `${label}: installing the dependencies of ${names} failed${reason === undefined ? "" : `: ${reason}`}`;
			// What it was staged against, not the list after the install: a failure of a stale staging counts for nothing.
			// A source that runs what its list asks (an update's install failed) keeps its state: the answer says it.
			const { generation, revision } = staged.against;
			if (this.#needsWork(source))
				this.#fail(
					source,
					{ ...this.#inputsOf(source, staged.request), generation: generation ?? null, revision },
					why,
				);
			return { kind: "failed", label, why };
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
		const { contracts } = this.#options;
		for (const version of await contracts.link(copyPackage(this.#options.copies, copy)))
			await contracts.fetch(version, context);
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
	 * commit it owns every staged copy and discards each it doesn't commit; nothing undoes a commit, but that of an
	 * install one of whose links can't be made (`#undone`).
	 */
	async #publish(prepared: readonly Prepared[], batch: Batch, own: Context): Promise<Published> {
		let judged: Judged;
		let committed: readonly SourceRecord[];
		try {
			// An install is judged with a discovery made now, as its rollout will be; another change with the last one.
			const discovered = batch.kind === "whole" ? await this.#bound().discovered(own) : undefined;
			judged = await this.#revalidated(prepared, discovered?.candidates ?? this.#bound().candidates(), own);
			const { passing, generation } = judged;
			if (batch.kind === "whole" && discovered !== undefined) {
				const why = refusedWhole(batch.install, judged, this.#installedNow(discovered));
				if (why !== undefined) throw new AllRefused(wholeOutcomes(batch.install, "refused", why));
			}
			if (passing.length === 0) throw new AllRefused(judged.outcomes);
			const written = await this.#bound().store.publishSources(
				{
					app: passing.flatMap(({ app }) => (app.kind === "put" ? [app.row] : [])),
					appRemoved: passing.flatMap(({ app, source }) => (app.kind === "delete" ? [source] : [])),
					records: passing.flatMap(({ record }) => (record.kind === "put" ? [record.row] : [])),
					switched: batch.kind === "whole" ? switchedBy(batch.install) : [],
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
		const published = await this.#flipped(judged, committed, batch, own);
		// The copies are the records' now, no longer staging ones (those of an install taken back are gone).
		for (const { staged } of judged.passing) if (staged?.copy !== undefined) this.#staging.delete(staged.copy);
		return published;
	}

	/**
	 * Each change checked against the list as read now, its snapshot kept whole with the `pi.json` generation it was made
	 * from: refused ones dropped (their copies discarded), then the rest judged with the plugins found now until nothing
	 * more drops.
	 */
	async #revalidated(prepared: readonly Prepared[], today: readonly CandidateRead[], own: Context): Promise<Judged> {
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
			const result = await plannedChange(
				each,
				list,
				stored,
				boundary,
				deferring.has(each.link),
				this.#planning,
				own,
			);
			const staged = changeStaged(each.change);
			if (result.kind === "planned") {
				passing.push(result);
				continue;
			}
			outcomes.push({ source: each.source, label: each.label, outcome: { kind: "refused", why: result.why } });
			if (staged !== undefined) await this.discard(staged, own);
			this.#followRefused(each, result.why);
		}
		const judge = (planned: readonly Planned[]) => this.#judged(planned, list, today, own);
		const refused = await judge(passing);
		const kept = passing.filter(({ link }) => !refused.has(link));
		const fallbacks: Planned[] = [];
		for (const each of prepared) {
			const why = refused.get(each.link);
			const planned = passing.find(({ link }) => link === each.link);
			if (why === undefined || planned === undefined) continue;
			if (planned.staged !== undefined) await this.discard(planned.staged, own);
			this.#followRefused(each, why);
			// An unshadowed source whose approved copy the check refuses still follows without it, as when it can't be
			// fetched or installed: the dropped file entry's copy stops, the approval its target, the refusal its state.
			const { change } = each;
			if (change.kind === "follow" && change.staged !== undefined && this.#caseOf(each.source) === "unshadowed") {
				const without = await plannedChange(
					{ ...each, change: { ...change, staged: undefined } },
					list,
					stored,
					boundaries.get(each.source),
					deferring.has(each.link),
					this.#planning,
					own,
				);
				if (without.kind === "planned") {
					fallbacks.push(without);
					continue;
				}
			}
			outcomes.push({ source: each.source, label: each.label, outcome: { kind: "refused", why } });
		}
		if (fallbacks.length === 0) return { stored, generation, outcomes, passing: kept };
		// What a fallback links (an approved copy on disk) is judged too, with the rest that passed.
		const again = await judge([...kept, ...fallbacks]);
		for (const fallback of fallbacks) {
			const why = again.get(fallback.link);
			if (why !== undefined)
				outcomes.push({ source: fallback.source, label: fallback.label, outcome: { kind: "refused", why } });
		}
		const settled = [...kept, ...fallbacks.filter(({ link }) => !again.has(link))];
		return { stored, generation, outcomes, passing: settled };
	}

	/**
	 * Why the candidate check refuses each of `planned` (by link, the reason with its label): each change's plugins as
	 * they will be published, judged with the plugins found now by the selection's rules and the required set. A change
	 * that links what is on disk without a staging (a pending update's copy, an approved copy back, a folder come back)
	 * is judged by the plugins there; one whose plugins can't be read so is refused.
	 */
	async #judged(
		planned: readonly Planned[],
		list: EffectiveSources,
		today: readonly CandidateRead[],
		own: Context,
	): Promise<ReadonlyMap<string, string>> {
		const refused = new Map<string, string>();
		const candidates: CandidateChange[] = [];
		for (const { link, label, staged, action } of planned) {
			const view = list.byLink(link);
			if (staged !== undefined) {
				candidates.push({ link, origin: originOf(view, staged), plugins: staged.plugins });
				continue;
			}
			if (action.kind === "remove") {
				candidates.push({ link, origin: "installed", plugins: [] });
				continue;
			}
			// A deferred change (Windows) links nothing now; a source the list no longer has links nothing either.
			if (action.kind !== "set" || view === undefined) continue;
			const pi = this.#stagingContext(link, { generation: undefined, revision: 0 });
			const found = await linkedPlugins(view.request, label, action.target, view.origin, pi, own);
			if (found.kind === "refused") refused.set(link, found.why);
			else candidates.push({ link, origin: view.origin, plugins: found.plugins });
		}
		const binding = this.#bound();
		const judged = judgeCandidates(candidates, today, await realpath(this.#options.root), binding.required);
		for (const { link, label } of planned) {
			const why = judged.get(link);
			if (why !== undefined) refused.set(link, `${label}: ${why}`);
		}
		return refused;
	}

	/**
	 * The committed changes' links flipped. A failed flip keeps the commit and marks its record pending; a failure to
	 * write that mark is logged, never undoing what was published (the next start converges the link). A failed flip of
	 * an install that brings others along takes all of it back instead.
	 */
	async #flipped(
		judged: Judged,
		committed: readonly SourceRecord[],
		batch: Batch | { readonly kind: "stands"; readonly install: StagedInstall },
		own: Context,
	): Promise<Published> {
		const { stored, passing } = judged;
		const outcomes = [...judged.outcomes];
		let restartNeeded = false;
		const published: string[] = [];
		const flipFailed: Omit<SourceRecord, "revision">[] = [];
		const done: Flipped[] = [];
		for (const planned of passing) {
			const flipped = await this.#flip(planned);
			// A deferred link (Windows) fails nothing: the next start makes it. A source installed alone has nothing to be
			// taken back with: its link is a pending change, tried again by Retry.
			const unmade = flipped.kind === "pending" && planned.action.kind !== "defer";
			if (unmade && batch.kind === "whole" && batch.install.required.length > 0)
				return this.#undone(judged, committed, batch.install, done, `${planned.label}: ${flipped.why}`, own);
			if (flipped.kind === "flipped") {
				done.push({ planned, earlier: flipped.earlier });
				// One that stayed as the install first made it counts as changed by it.
				if (flipped.changed || batch.kind === "stands") published.push(planned.link);
				outcomes.push({ source: planned.source, label: planned.label, outcome: planned.outcome });
				this.#settled(planned, committed);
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
		let unrecorded = false;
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
				// The records say it runs: the next start links it, a Retry finds nothing to do.
				unrecorded = true;
				restartNeeded = true;
			}
		}
		const removed = passing.flatMap(({ record, source }) => (record.kind === "delete" ? [source] : []));
		this.#records = mergeRecords(mergeRecords(stored.records, committed, removed), rewritten, []);
		this.#app = mergeApp(stored.app, passing);
		this.#refresh();
		const stands = batch.kind === "stands" ? "; the rest is installed, as it could not be taken back" : "";
		const remedy = unrecorded ? ": restart Pi, which makes this one" : stands && ": retry this one, or restart Pi";
		const publication = {
			published,
			outcomes: outcomes.map(({ source, outcome }) => ({
				source,
				outcome: outcome.kind === "pending" ? { ...outcome, why: `${outcome.why}${stands}${remedy}` } : outcome,
			})),
			...(batch.kind === "each" ? {} : { switched: switchedBy(batch.install) }),
		};
		return { publication, restartNeeded };
	}

	/**
	 * An install taken back after its commit, as one of its links can't be made (`why`): the links it made (`done`)
	 * first, then the list, the records and the switches as they were, then its copies. Where a link or the store
	 * refuses that, the whole commit stands instead, never a part of it: every link is made again, and those that can't
	 * be are pending changes as in any batch (Retry or the next start makes them). A crash in between leaves what was
	 * committed too.
	 */
	async #undone(
		judged: Judged,
		committed: readonly SourceRecord[],
		install: StagedInstall,
		done: readonly Flipped[],
		why: string,
		own: Context,
	): Promise<Published> {
		const restored = await this.#restored(judged, install, done, own).catch((error: unknown) => {
			this.#log(
				`plugin sources: an install could not be taken back: ${error instanceof Error ? error.message : String(error)}`,
			);
			return undefined;
		});
		if (restored === undefined) return this.#flipped(judged, committed, { kind: "stands", install }, own);
		for (const staged of install.sources) await this.discard(staged, own);
		this.#records = mergeRecords(judged.stored.records, restored, []);
		this.#app = judged.stored.app;
		this.#refresh();
		const outcomes = wholeOutcomes(install, "failed", why).map(({ source, outcome }) => ({ source, outcome }));
		return { publication: { published: [], outcomes }, restartNeeded: false };
	}

	/**
	 * Puts the links of `done` back where they pointed, then the app's rows, the records and the switches as `judged` read
	 * them, in one transaction; answers the records. Throws at the first that refuses.
	 */
	async #restored(
		{ stored, passing }: Judged,
		{ switches }: StagedInstall,
		done: readonly Flipped[],
		own: Context,
	): Promise<readonly SourceRecord[]> {
		const { root } = this.#options;
		for (const { planned, earlier } of done) {
			if (earlier === undefined) {
				await removeLink(root, planned.link);
				this.#complete.delete(planned.source);
				this.#needsPiRoam.delete(planned.source);
			} else {
				await publishLink(root, planned.link, earlier);
				await this.#readPeer(planned.source, earlier);
			}
		}
		const sources = new Set(passing.map(({ source }) => source));
		const app = stored.app.filter(({ source }) => sources.has(source));
		const records = stored.records.filter(({ source }) => sources.has(source));
		const added = (rows: readonly { readonly source: PluginSourceKey }[]) =>
			[...sources].filter((source) => !rows.some((row) => row.source === source));
		const written = await this.#bound().store.publishSources(
			{
				app,
				appRemoved: added(app),
				records: records.map(withoutRevision),
				recordsRemoved: added(records),
				switched: switches.flatMap(({ plugin, stored: on }) => (on === null ? [] : [{ plugin, on }])),
				unswitched: switches.flatMap(({ plugin, stored: on }) => (on === null ? [plugin] : [])),
			},
			own,
		);
		return written.records;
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

	/** How plugin `name` stands now: held by no chosen plugin, switched off, or on. */
	readonly #stateOf = (name: PluginName): "on" | "off" | "missing" => {
		const row = this.#binding?.rows().byName(name);
		if (row === undefined) return "missing";
		return row.switch !== null && row.switch.kind !== "required" && !row.switch.on ? "off" : "on";
	};

	/**
	 * The copy `planned` links now no longer counts as failed to load (a Retry of a pending update whose copy failed
	 * once), once its link changed. A mark that can't be cleared is logged, never undoing the link or its rollout: a start
	 * never counts the mark of the copy a record runs (`#readFailedLoads`).
	 */
	async #loadedAgain(planned: Planned): Promise<void> {
		const copy = planned.record.kind === "put" ? planned.record.row.copy : undefined;
		if (copy === undefined) return;
		try {
			const state = await copyState(this.#options.copies, copy);
			if (state.kind === "complete" && state.record.loadFailed)
				await writeCopyRecord(this.#options.copies, copy, { ...state.record, loadFailed: false });
		} catch (error) {
			this.#log(
				`plugin sources: ${planned.label}: copy ${copy} is still marked failed to load: ${error instanceof Error ? error.message : String(error)}`,
			);
		}
	}

	/**
	 * Whether `staged` reads now as its preview showed it: a folder source's plugins, their manifests, its peers; a
	 * copy's plugins and their manifests, its dependencies installed since.
	 */
	async #asPreviewed(staged: Staged, own: Context): Promise<boolean> {
		const pi = this.#stagingContext(staged.link, staged.against);
		if (staged.copy !== undefined) {
			const dir = copyPackage(this.#options.copies, staged.copy);
			const found = await linkedPlugins(staged.request, staged.label, dir, "installed", pi, own);
			return found.kind === "plugins" && samePlugins(staged.plugins, found.plugins);
		}
		const again = await stage(staged.request, undefined, pi, own);
		return again.kind === "staged" && samePreview(staged, again);
	}

	/**
	 * Flips `planned`'s link: made or pointed elsewhere (nothing changed when it points there already) or removed; a
	 * deferred change waits for the next start.
	 */
	async #flip(planned: Planned): Promise<
		/** `earlier`: where the link pointed before. */
		| { readonly kind: "flipped"; readonly changed: boolean; readonly earlier: string | undefined }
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
					const earlier = await linkTarget(root, link);
					await removeLink(root, link);
					this.#complete.delete(source);
					this.#needsPiRoam.delete(source);
					return { kind: "flipped", changed: earlier !== undefined, earlier };
				} catch (error) {
					return failed("remove", error);
				}
			case "set": {
				let earlier: string | undefined;
				try {
					earlier = await linkTarget(root, link);
					if (earlier !== action.target) await publishLink(root, link, action.target);
				} catch (error) {
					return failed("install", error);
				}
				this.#complete.add(source);
				await this.#readPeer(source, action.target);
				await this.#loadedAgain(planned);
				// A pending install whose link points there already (an earlier flip changed it, then failed after) may
				// never have been rolled out: what runs is judged by the rollout, not by the link.
				const changed = earlier !== action.target || planned.before?.pending === "install";
				return { kind: "flipped", changed, earlier };
			}
		}
	}
}

/** Why install `install` isn't published at its turn (`now`): a source of it refused, or no longer what was shown. */
function refusedWhole(install: StagedInstall, { outcomes }: Judged, now: InstalledNow): string | undefined {
	const refused = outcomes.flatMap(({ outcome }) => (outcome.kind === "refused" ? [outcome.why] : []));
	return refused.length > 0 ? refused.join("; ") : changedSince(install, now);
}

/** The switches install `install` commits, as the change queue takes them. */
function switchedBy({ switches }: StagedInstall): PluginOnOff[] {
	return switches.map(({ plugin, on }) => ({ plugin, on }));
}

/** A change whose link was made, and where the link pointed before. */
type Flipped = { readonly planned: Planned; readonly earlier: string | undefined };

/** How long a start waits at most for the Pi Roam packages its plugins were written for. */
const CONTRACTS_START_MS = 30_000;

/** How long after a start they are asked for again when they couldn't be had, twice as long each time, to the most. */
const CONTRACTS_AGAIN_MS = 60_000;
const CONTRACTS_AGAIN_MAX_MS = 10 * 60_000;

/** How long installing a copy's dependencies may take (`npm install` per install top): a large tree on a slow link. */
const INSTALL_MS = 10 * 60_000;

/** Why installing a copy's dependencies failed, for the person: npm's own reason, or why npm gave none. */
function installFailure(error: unknown, said: string): string | undefined {
	if (error instanceof ContractsMissing) return said;
	if (error instanceof Error && error.name === "TimeoutError")
		return `npm took longer than ${INSTALL_MS / 60_000} minutes`;
	if (error instanceof Error && "code" in error && error.code === "ENOENT")
		return "npm isn't installed on this computer";
	return npmReason(said);
}

/** A change prepared for its turn, or its failure (its copy the caller's to discard). */
type Installed =
	| { readonly kind: "prepared"; readonly prepared: Prepared }
	| { readonly kind: "failed"; readonly label: string; readonly why: string };

/** The start's plan with the `pi.json` generation it was judged on (the startup commit is fenced by it). */
type StartupPlan = StartPlan & { readonly generation: number };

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

/** Where the plugins of `staged` come from: as its source is listed, else (an add: the app's) by what it is. */
function originOf(view: SourceView | undefined, staged: Staged): PluginOrigin {
	if (view !== undefined) return view.origin;
	return staged.artifact.kind === "dir" ? "yours" : "installed";
}

/** Where a staged source's link points: its copy's repository, or a folder source's folder. */
function linkedAt(staged: Staged, copies: string): string {
	if (staged.copy !== undefined) return copyPackage(copies, staged.copy);
	// Staged without a copy: a folder source, its artifact its folder.
	return staged.artifact.kind === "dir" ? staged.artifact.path : "";
}

/** Whether two lists of names are the same, in the same order. */
function sameNames(a: readonly string[], b: readonly string[]): boolean {
	return a.length === b.length && a.every((name, at) => name === b[at]);
}
