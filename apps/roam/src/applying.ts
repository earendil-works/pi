// The base's one apply path (target §2, §21): `pi-roam apply`, `ControlPlugins`' `apply()` and an agent's shell call
// it. The records follow rollout order: Chord rolls applies out in the order they are called, but an apply's answer may
// still wait for its base files' comparison when the next one's rollout ends; an apply records once every apply called
// before it recorded or ended without a record (one cancelled before its rollout passes on the wait it had), so a
// record's number comes next in rollout order. In the server every apply takes its turn in `PluginChanges` and runs to
// its end, so none overlap there; the rule keeps the records in order for any caller.
//
// Each apply compares the base files' code once (`ObservedPlugins.changedBaseNow`, which the restart marks show): in
// its page step, whose guard reads it, else once its rollout ended (a rollout stopped or failed before that step); the
// record's `restartNeeded` is that comparison, so the guard and the answer never disagree.
//
// The record outlives whoever asked: the requester's abort counts only until the rollout's first step starts (before
// it, the apply builds nothing); from then on the rollout runs under the server's own context to its end and is
// recorded, and `apply` answers once it settled (`PluginChanges` ends only a requester's wait). So a control object
// restarted by the apply it asked for, or a `pi-roam apply` that hung up, leaves a whole rollout and its record.
//
// The server's and the page's steps report their hosts' complete failure lists by step, never by a host's name, which a
// session may share; the apply path edits no other host's failures. The page's step publishes scripts and runs none:
// what failed to load in the owner's pages (reported since, and not cleared by this step), taken when the step ends, is
// added to its host's failures in the record, so `pi-roam apply` and the agents' tool say it. While the page's base
// build runs past its deadline (`Bases.pageLate`), the page's step fails its host without waiting, so no apply queues
// behind it. While a file the page's base read has code a restart would load (`ObservedPlugins.changedBaseNow`, of the
// files `Bases.pageRead` names), the page's step fails its host too, publishing nothing, its lines `PAGE_BASE_CHANGED`
// and those files: plugin scripts built against the newer `/v1` would fail in pages running the base the server built
// (a page loaded fresh too), so they wait for the restart. What an apply in flight waits on is told every minute
// (`onWaiting`), so a stuck apply says where it is.

import {
	type Context,
	withAbortSignal,
	withCancel,
	withContextValue,
	withoutAbortSignal,
} from "@earendil-works/chord/context";
import {
	type AppliedChanges,
	type Built,
	buildFailure,
	type PluginScript,
	type RolloutHost,
	type RolloutStep,
} from "@earendil-works/chord/plugins";
import {
	type AppliedHost,
	type ApplyRecord,
	type ApplyScope,
	type BaseComparison,
	type EpochMs,
	epochNow,
	type FailedPlugin,
	type PluginPath,
} from "@earendil-works/pi-roam/v1";
import type { ApplyResult } from "@earendil-works/pi-roam/v1/server";
import type { InstallsLeft } from "./accepted-installs.ts";
import type { ApplyRecords } from "./apply-records.ts";
import type { Bases } from "./base-code.ts";
import { type Delivery, deliveryOf } from "./delivery.ts";
import { failedPlugins, failureLines } from "./failure-lines.ts";
import type { ObservedPlugins } from "./observed-plugins.ts";
import type { PageErrorsStore } from "./page-errors-store.ts";
import type { PluginFailures } from "./plugin-failures.ts";
import { TARGETED_APPLY } from "./selection-hook.ts";

/** What the apply path works with. */
export type ApplyingOptions = {
	readonly plugins: Pick<ObservedPlugins, "apply" | "applyOnly" | "changedBaseNow" | "current">;
	readonly bases: Bases;
	/**
	 * The rollout's steps, in order: the server's, the runner's (the running workers), the page's publish; made for each
	 * apply (the server's step needs the host loaded).
	 */
	steps(): { readonly server: RolloutStep; readonly workers: RolloutStep; readonly web: RolloutStep };
	readonly records: ApplyRecords;
	readonly failures: PluginFailures;
	/** The errors pages hit: a plugin the page's step publishes anew loses its own (`PageErrorsStore.published`). */
	readonly pageErrors: Pick<PageErrorsStore, "published">;
	/**
	 * What runs before each apply builds: the config files read again (`ConfigReader.reconcile`: what watching can't
	 * see, a `chmod`, shows here) and the owner's plugin roots judged again; a rejection stops the apply with its reason.
	 */
	prepare(context: Context): Promise<void>;
	/**
	 * What runs before Apply builds, after `prepare`, never before a targeted apply (it would publish what is outside its
	 * scope): the installs the folder plugins' authors ran accepted (`acceptInstalls`), answering those it left, which
	 * the record keeps; a rejection stops the apply with its reason.
	 */
	acceptInstalls(context: Context): Promise<InstallsLeft>;
	/**
	 * Told once per rollout what it delivered, each step read from what it shipped, the one reading of its outcome: the
	 * applied record takes it.
	 */
	readonly delivered: (delivery: Delivery) => void;
	/** Told every minute an apply goes on, with what it waits on. */
	readonly onWaiting: (waiting: ApplyWaiting) => void;
};

/**
 * What a rollout delivered of what it shipped: the one reading of its outcome (`deliveryOf`, each step read from what
 * it shipped), the build its server step received (every facet the rollout ships; a later step leaves out one a newer
 * build superseded, and the delivery says it didn't reach that step's kinds), and each step's facet kinds by step name.
 */
export type RolloutEvidence = {
	readonly delivery: Delivery;
	readonly built: Built;
	readonly kinds: ReadonlyMap<string, readonly string[]>;
};

/**
 * An apply's result with its evidence: `undefined` when no step received a build (nothing changed, or the rollout
 * stopped before its first step).
 */
export type AppliedRollout = Omit<ApplyResult, "manifests"> & { readonly evidence: RolloutEvidence | undefined };

/** What an apply in flight waits on, and since when: "comparing the bases", or a rollout step ("rollout: workers"). */
export type ApplyWaiting = { readonly on: string; readonly since: EpochMs };

/**
 * Why an apply's page step published nothing: its error's first line, the page base's changed files after it. Plugin
 * scripts built against the changed base code would fail in pages running the old base.
 */
export const PAGE_BASE_CHANGED = "base code changed: restart first";

/** How often an apply in flight tells what it waits on. */
const TELL_MS = 60_000;

/** The base's one apply path. */
export class Applying {
	readonly #options: ApplyingOptions;
	/** The server's own work: its close ends a rollout once the requester no longer can. */
	readonly #own: Context;
	/** What the apply in flight waits on now; `undefined` with none. */
	#waiting: ApplyWaiting | undefined;
	/** Settles once the last apply called recorded (or ended without a record): the next records after it. */
	#recordTurn: Promise<void> = Promise.resolve();

	/** What the apply in flight waits on now (the server's status says it); `undefined` with none. */
	get waiting(): ApplyWaiting | undefined {
		return this.#waiting;
	}

	constructor(options: ApplyingOptions, own: Context) {
		this.#options = options;
		this.#own = own;
	}

	/**
	 * Applies the changed plugins for `requester`: the rollout with its record, and what it delivered of what it shipped
	 * (`evidence`), once the rollout settled. `requester` bounds the config's prepare step, the bases' comparison and the
	 * wait for the rollout's first step; from then on the rollout runs to its end, whatever `requester` does. Who waits
	 * for it with a context of its own waits through `PluginChanges`, the one caller.
	 */
	apply(requester: Context): Promise<AppliedRollout> {
		return this.#run(undefined, (steps, context) => this.#options.plugins.apply(steps, context), requester);
	}

	/**
	 * Applies only the plugins whose Chord names `taken` takes (Chord's `applyOnly`: each one built or removed as it
	 * stands now, no other plugin's edit), recorded with `scope`, as `apply` does otherwise. Its discovery runs with
	 * `taken` in its context (`TARGETED_APPLY`): the required set refuses it when requiredness changes outside it.
	 */
	applyOnly(scope: ApplyScope, taken: (name: string) => boolean, requester: Context): Promise<AppliedRollout> {
		return this.#run(
			scope,
			(steps, context) =>
				this.#options.plugins.applyOnly(taken, steps, withContextValue(TARGETED_APPLY, taken, context)),
			requester,
		);
	}

	/**
	 * One apply (`apply`'s doc), its rollout through `roll`, recorded with `scope` when it is targeted; Apply (no `scope`)
	 * accepts installs first.
	 */
	async #run(
		scope: ApplyScope | undefined,
		roll: (steps: readonly RolloutStep[], context: Context) => Promise<AppliedChanges>,
		requester: Context,
	): Promise<AppliedRollout> {
		const { plugins, bases, onWaiting } = this.#options;
		const waits = (on: string) => {
			this.#waiting = { on, since: epochNow() };
		};
		// Told every minute while this apply runs; the process may end meanwhile: the timer keeps nothing alive.
		const telling = setInterval(() => this.#waiting !== undefined && onWaiting(this.#waiting), TELL_MS);
		telling.unref();
		const done = () => {
			clearInterval(telling);
			this.#waiting = undefined;
		};
		waits("reading the config files");
		let installs: InstallsLeft | undefined;
		try {
			await this.#options.prepare(requester);
			if (scope === undefined) {
				waits("accepting installs");
				installs = await this.#options.acceptInstalls(requester);
			}
		} catch (error) {
			done();
			throw error;
		}
		waits("comparing the bases");
		const comparison = await bases.compared(requester).catch((error: unknown) => {
			done();
			throw error;
		});
		const steps = this.#options.steps();
		const run = rolloutContext(requester, this.#own);
		// What each step shipped, by step name, as it received it (Chord's answer leaves it out; it filters each step's).
		const shipped = new Map<string, Built>();
		const server: RolloutStep = {
			...steps.server,
			reload: (built, context) => {
				shipped.set(steps.server.name, built);
				run.started();
				waits("rollout: server");
				return this.#serverStep(steps.server, built, context);
			},
		};
		const workers: RolloutStep = {
			...steps.workers,
			reload: (built, context) => {
				shipped.set(steps.workers.name, built);
				waits("rollout: workers");
				return steps.workers.reload(built, context);
			},
		};
		/** This apply's one comparison of the base files' code, once its page step made it. */
		let compared: readonly string[] | undefined;
		/**
		 * The load failures the owner's pages reported, as this apply's publication left them: its record lists them,
		 * taken when the step ends (a later rollout may publish again before this apply's turn to record).
		 */
		let loads: readonly FailedPlugin[] = [];
		const web: RolloutStep = {
			...steps.web,
			reload: async (built, context) => {
				shipped.set(steps.web.name, built);
				waits("rollout: web");
				// The surface's step waits for its build: one past its deadline would hold this apply and every one
				// queued behind it. Its host failed instead: Chord keeps the page's plugins dirty, and a later apply
				// publishes them.
				const late = bases.pageLate();
				if (late !== undefined)
					return { hosts: [{ kind: "failed", host: steps.web.name, error: new Error(late) }] };
				// Scripts built against base code the pages don't run yet would fail there (a name their `/v1` lacks):
				// the pages keep their set, Chord keeps its plugins dirty, the first apply after the restart publishes it.
				compared = await plugins.changedBaseNow();
				const held = bases.pageRead(compared);
				if (held.length > 0) {
					const error = new Error([PAGE_BASE_CHANGED, ...held].join("\n"));
					return { hosts: [{ kind: "failed", host: steps.web.name, error }] };
				}
				const reloaded = await this.#webStep(steps.web, built, context);
				loads = this.#options.failures.webLoads();
				return reloaded;
			},
		};
		const before = this.#recordTurn;
		const turn = Promise.withResolvers<void>();
		this.#recordTurn = turn.promise;
		const recorded = (async () => {
			try {
				waits("building");
				// A kind without a set yet gets its first one in its step (Chord makes it from the discovery): its failed
				// builds were never in the build shipped.
				const unset = [server, workers, web].flatMap(({ kinds }) =>
					kinds.filter((kind) => plugins.current(kind) === undefined),
				);
				const rolled = await roll([server, workers, web], run.context);
				const kinds = new Map([server, workers, web].map(({ name, kinds }) => [name, kinds] as const));
				const made = new Map(
					unset.flatMap((kind) => {
						const set = plugins.current(kind);
						return set === undefined ? [] : [[kind, set] as const];
					}),
				);
				const delivery = deliveryOf(rolled, shipped, kinds);
				this.#options.delivered(delivery);
				const first = shipped.get(steps.server.name);
				const evidence: RolloutEvidence | undefined =
					first === undefined ? undefined : { delivery, built: first, kinds };
				const restartNeeded = compared ?? (await plugins.changedBaseNow());
				const applied = { ...rolled, restartNeeded };
				await before;
				const record = this.#record(
					applied,
					recordedSteps(rolled, { shipped, made, kinds, web: web.name, loads }),
					comparison,
					scope,
					installs,
				);
				return { ...applied, comparison, record, evidence };
			} finally {
				// Settled with the one before it: an apply ending without a record (cancelled before its rollout) still
				// keeps the next one waiting for the earlier ones' records.
				turn.resolve(before);
				run.release();
				done();
			}
		})();
		return recorded;
	}

	/** Runs the server's step and takes each reload's report, its complete list of failing plugins, as its failures. */
	async #serverStep(step: RolloutStep, built: Built, context: Context) {
		const reloaded = await step.reload(built, context);
		for (const each of reloaded.hosts) {
			if (each.kind === "reloaded") this.#options.failures.serverReported(failedPlugins(each.report.failed));
		}
		return reloaded;
	}

	/**
	 * Runs the page's step and takes each publication's report as the page's build failures, the plugins it published
	 * anew dropping their load failures (`PluginFailures.webReported`) and the errors pages hit in them
	 * (`PageErrorsStore.published`).
	 */
	async #webStep(step: RolloutStep, built: Built, context: Context) {
		const reloaded = await step.reload(built, context);
		for (const each of reloaded.hosts) {
			if (each.kind !== "reloaded") continue;
			this.#options.failures.webReported(failedPlugins(each.report.failed), each.report.plugins);
			this.#options.pageErrors.published(each.report.plugins);
		}
		return reloaded;
	}

	/**
	 * Records `applied` with its `steps` as the record keeps them, `comparison` (and `scope`, a targeted apply's, or the
	 * `installs` Apply left) as the next apply: its number, then the record and its file.
	 */
	#record(
		applied: AppliedChanges,
		steps: ApplyRecord["steps"],
		comparison: BaseComparison,
		scope: ApplyScope | undefined,
		installs: InstallsLeft | undefined,
	): ApplyRecord {
		const { records } = this.#options;
		const record: ApplyRecord = {
			seq: records.next(),
			appliedAt: epochNow(),
			steps,
			stopped:
				applied.stopped === undefined
					? null
					: { step: applied.stopped.step, lines: failureLines(applied.stopped.error) },
			restartNeeded: [...applied.restartNeeded],
			comparison,
			...(scope === undefined ? {} : { scope }),
			...(installs === undefined ? {} : { installs }),
		};
		records.record(record);
		return record;
	}
}

/**
 * What a rollout's steps shipped (`shipped`, by step name), the first sets of kinds its steps made (`made`, by kind),
 * their facet kinds (`kinds`), the page's step's name (`web`) and the load failures the owner's pages reported
 * (`loads`, which that step lists beside its build failures).
 */
type StepsShipped = {
	readonly shipped: ReadonlyMap<string, Built>;
	readonly made: ReadonlyMap<string, readonly PluginScript[]>;
	readonly kinds: ReadonlyMap<string, readonly string[]>;
	readonly web: string;
	readonly loads: readonly FailedPlugin[];
};

/**
 * `rolled`'s steps as the record keeps them: each host's outcome, and the builds of the step's kinds that failed but no
 * host of it reported (no host ran: a failed worker build while no session's worker runs; those shipped, and those of
 * a kind's first set the step made), so each failure shows once. A failed host stands for every plugin of its step's
 * kinds: its step lists none beside it.
 */
function recordedSteps(rolled: AppliedChanges, steps: StepsShipped): ApplyRecord["steps"] {
	const { shipped, made, kinds, web, loads } = steps;
	return rolled.steps.map(({ name, hosts }) => {
		const recorded = hosts.map((host) => appliedHost(host, name === web ? loads : []));
		if (recorded.some((host) => host.kind === "failed")) return { name, hosts: recorded };
		const listed = new Set<string>();
		for (const host of recorded)
			if (host.kind === "reloaded") for (const { plugin } of host.failed) listed.add(plugin);
		const stepKinds = kinds.get(name) ?? [];
		const facets = [
			...(shipped.get(name)?.facets ?? []),
			...stepKinds.flatMap((kind) => (made.get(kind) ?? []).map(({ built }) => built)),
		];
		const unreported: FailedPlugin[] = [];
		for (const facet of facets) {
			if (facet.kind !== "failed" || !stepKinds.includes(facet.facet) || listed.has(facet.plugin)) continue;
			listed.add(facet.plugin);
			// A build names the plugin it was built of: a plugin's name enters Pi Roam here.
			unreported.push({ plugin: facet.plugin as PluginPath, lines: failureLines(buildFailure(facet)) });
		}
		return unreported.length === 0 ? { name, hosts: recorded } : { name, hosts: recorded, unreported };
	});
}

/** One host's outcome as the record keeps it: plain data, errors as their lines, `more` failures after its report's. */
function appliedHost(host: RolloutHost, more: readonly FailedPlugin[]): AppliedHost {
	switch (host.kind) {
		case "reloaded":
			return { kind: "reloaded", host: host.host, failed: [...failedPlugins(host.report.failed), ...more] };
		case "stopped":
			return { kind: "stopped", host: host.host };
		case "failed":
			return { kind: "failed", host: host.host, lines: failureLines(host.error) };
	}
}

/**
 * The context an apply runs in: `requester`'s values, ended by the server's close (`own`), and by `requester`'s abort
 * until `started()` (the rollout's first step); `release` lets go of `requester`'s signal.
 */
function rolloutContext(requester: Context, own: Context) {
	// The server's own context has a signal (`withCancel`).
	const run = withCancel(withAbortSignal(own.abortSignal!, withoutAbortSignal(requester)));
	let rolling = false;
	const signal = requester.abortSignal;
	const abort = () => {
		if (!rolling) run.cancel(signal?.reason);
	};
	if (signal?.aborted === true) abort();
	else signal?.addEventListener("abort", abort, { once: true });
	return {
		context: run.context,
		started: () => {
			rolling = true;
		},
		release: () => signal?.removeEventListener("abort", abort),
	};
}
