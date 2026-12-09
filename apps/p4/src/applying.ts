// The base's one apply path (target §2, §21): `p4 apply` (the control plugin's command), `ControlPlugins`' `apply()`
// and an agent's shell all call it. It compares the bases, has Chord build the changed plugins and roll them out (the
// server, the running workers, the page's publish; one apply at a time, Chord's queue), and records the outcome once
// the rollout settled: the record's number comes next in rollout order (Chord starts an apply only after the previous
// one settled, and no rollout ends without I/O, so an earlier apply's record is always taken first), `ControlPlugins`
// gets it at once and its file follows. The record outlives whoever asked: the requester's abort counts only until the
// rollout's first step starts (before it, the apply builds nothing, as Chord's rule for a wait or a sweep); from then
// on the rollout runs under the server's own context to its end and is recorded, and only the requester's wait ends. So
// a control object restarted by the apply it asked for, or a `p4 apply` that hung up, leaves a whole rollout and its
// record. The server's and the page's steps report their hosts' complete failure lists into the base's entries (the
// step says which, never a host's name, which a session may share); a worker's reports come from its runner. The apply
// path edits no other host's failures. While the page's base build runs past its deadline (`Bases.pageLate`), the
// page's step fails its host without waiting for that build, so no apply queues behind it. What an apply in flight
// waits on (`waiting`: the bases' comparison, or a rollout step) is kept for the server's status and told every minute
// it goes on (`onWaiting`), so a stuck apply says where it is.

import {
	awaitWithContext,
	type Context,
	withAbortSignal,
	withCancel,
	withoutAbortSignal,
} from "@earendil-works/chord/context";
import type { AppliedChanges, Built, Plugins, RolloutHost, RolloutStep } from "@earendil-works/chord/plugins";
import { type AppliedHost, type ApplyRecord, type BaseComparison, type EpochMs, epochNow } from "@earendil-works/p4/v1";
import type { ApplyResult } from "@earendil-works/p4/v1/server";
import type { ApplyRecords } from "./apply-records.ts";
import type { Bases } from "./base-code.ts";
import { failedPlugins, linesOf } from "./failure-lines.ts";
import type { BaseHost, PluginFailures } from "./plugin-failures.ts";

/** What the apply path works with. */
export type ApplyingOptions = {
	readonly plugins: Pick<Plugins, "apply">;
	readonly bases: Bases;
	/**
	 * The rollout's steps, in order: the server's, the runner's (the running workers), the page's publish; made for each
	 * apply (the server's step needs the host loaded).
	 */
	steps(): { readonly server: RolloutStep; readonly workers: RolloutStep; readonly web: RolloutStep };
	readonly records: ApplyRecords;
	readonly failures: PluginFailures;
	/** Told every minute an apply goes on, with what it waits on. */
	readonly onWaiting: (waiting: ApplyWaiting) => void;
};

/** What an apply in flight waits on, and since when: "comparing the bases", or a rollout step ("rollout: workers"). */
export type ApplyWaiting = { readonly on: string; readonly since: EpochMs };

/** How often an apply in flight tells what it waits on. */
const TELL_MS = 60_000;

/** The base's one apply path. */
export class Applying {
	readonly #options: ApplyingOptions;
	/** The server's own work: its close ends a rollout once the requester no longer can. */
	readonly #own: Context;
	/** What the apply in flight waits on now; `undefined` with none. */
	#waiting: ApplyWaiting | undefined;

	/** What the apply in flight waits on now (the server's status says it); `undefined` with none. */
	get waiting(): ApplyWaiting | undefined {
		return this.#waiting;
	}

	constructor(options: ApplyingOptions, own: Context) {
		this.#options = options;
		this.#own = own;
	}

	/**
	 * Applies the changed plugins for `requester` and answers the rollout with its record. `requester` bounds the bases'
	 * comparison and the wait for its turn; once the rollout's first step started, its abort ends only this call's wait.
	 */
	async apply(requester: Context): Promise<ApplyResult> {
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
		waits("comparing the bases");
		const comparison = await bases.compared(requester).catch((error: unknown) => {
			done();
			throw error;
		});
		const steps = this.#options.steps();
		const run = rolloutContext(requester, this.#own);
		const server: RolloutStep = {
			...steps.server,
			reload: (built, context) => {
				run.started();
				waits("rollout: server");
				return this.#baseStep(steps.server, "server", built, context);
			},
		};
		const workers: RolloutStep = {
			...steps.workers,
			reload: (built, context) => {
				waits("rollout: workers");
				return steps.workers.reload(built, context);
			},
		};
		const web: RolloutStep = {
			...steps.web,
			reload: async (built, context) => {
				waits("rollout: web");
				// The surface's step waits for its build: one past its deadline would hold this apply and every one queued
				// behind it. Its host failed instead: Chord keeps the page's plugins dirty, and a later apply publishes them.
				const late = bases.pageLate();
				if (late !== undefined)
					return { hosts: [{ kind: "failed", host: steps.web.name, error: new Error(late) }] };
				return this.#baseStep(steps.web, "web", built, context);
			},
		};
		const recorded = (async () => {
			try {
				waits("building");
				const applied = await plugins.apply([server, workers, web], run.context);
				return { ...applied, comparison, record: this.#record(applied, comparison) };
			} finally {
				run.release();
				done();
			}
		})();
		// A requester that stopped waiting leaves the apply's own outcome to nobody: it is recorded or built nothing.
		recorded.catch(() => {});
		return awaitWithContext(recorded, requester);
	}

	/**
	 * Runs base step `step` (the server's or the page's: the step, not a host's name, says which base host it reloads)
	 * and takes each reload's report, the host's complete list of failing plugins, as that host's current failures.
	 */
	async #baseStep(step: RolloutStep, host: BaseHost, built: Built, context: Context) {
		const reloaded = await step.reload(built, context);
		for (const each of reloaded.hosts) {
			if (each.kind === "reloaded") this.#options.failures.baseReported(host, failedPlugins(each.report.failed));
		}
		return reloaded;
	}

	/** Records `applied` with `comparison` as the next apply: its number, then the record and its file. */
	#record(applied: AppliedChanges, comparison: BaseComparison): ApplyRecord {
		const { records } = this.#options;
		const record: ApplyRecord = {
			seq: records.next(),
			appliedAt: epochNow(),
			steps: applied.steps.map(({ name, hosts }) => ({ name, hosts: hosts.map(appliedHost) })),
			stopped:
				applied.stopped === undefined
					? null
					: { step: applied.stopped.step, lines: linesOf(applied.stopped.error) },
			restartNeeded: [...applied.restartNeeded],
			comparison,
		};
		records.record(record);
		return record;
	}
}

/** One host's outcome as the record keeps it: plain data, errors as their lines. */
function appliedHost(host: RolloutHost): AppliedHost {
	switch (host.kind) {
		case "reloaded":
			return { kind: "reloaded", host: host.host, failed: failedPlugins(host.report.failed) };
		case "stopped":
			return { kind: "stopped", host: host.host };
		case "failed":
			return { kind: "failed", host: host.host, lines: linesOf(host.error) };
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
