// The base's one apply path (target §2, §21): `p4 apply` (the control plugin's command), `control.plugins`' `apply()`
// and an agent's shell all call it. It compares the bases, has Chord build the changed plugins and roll them out (the
// server, the running workers, the page's publish; one apply at a time, Chord's queue), and records the outcome once
// the rollout settled: the record's number comes next in rollout order (Chord starts an apply only after the previous
// one settled, and no rollout ends without I/O, so an earlier apply's record is always taken first), `control.plugins`
// gets it at once and its file follows. The record outlives whoever asked: the requester's abort counts only until the
// rollout's first step starts (before it, the apply builds nothing, as Chord's rule for a wait or a sweep); from then on
// the rollout runs under the server's own context to its end and is recorded, and only the requester's wait ends. So a
// control object restarted by the apply it asked for, or a `p4 apply` that hung up, leaves a whole rollout and its
// record. The hosts' current failures follow the rollout: the server's and the page's steps report into the base's
// entries (the step says which, never a host's name, which a session may share), a worker's reports come from its
// runner; and a shipped plugin Chord marks clean leaves the entries of the hosts that ran when the rollout began.

import {
	awaitWithContext,
	type Context,
	withAbortSignal,
	withCancel,
	withoutAbortSignal,
} from "@earendil-works/chord/context";
import type { AppliedChanges, Built, Plugins, RolloutHost, RolloutStep } from "@earendil-works/chord/plugins";
import type { AppliedHost, ApplyRecord, BaseComparison } from "@earendil-works/p4/v1";
import type { ApplyResult } from "@earendil-works/p4/v1/server";
import type { ApplyRecords } from "./apply-records.ts";
import type { Bases } from "./base-code.ts";
import { failedPlugins, linesOf } from "./failure-lines.ts";
import type { BaseHost, PluginFailures } from "./plugin-failures.ts";

/** What an apply's rollout began with: the plugins it ships, and the newest incarnation of a running host then. */
type Begun = { readonly shipped: ReadonlySet<string>; readonly upTo: number };

/** What the apply path works with. */
export type ApplyingOptions = {
	readonly plugins: Pick<Plugins, "apply" | "state">;
	readonly bases: Bases;
	/**
	 * The rollout's steps, in order: the server's, the runner's (the running workers), the page's publish; made for each
	 * apply (the server's step needs the host loaded).
	 */
	steps(): { readonly server: RolloutStep; readonly workers: RolloutStep; readonly web: RolloutStep };
	readonly records: ApplyRecords;
	readonly failures: PluginFailures;
};

/** The base's one apply path. */
export class Applying {
	readonly #options: ApplyingOptions;
	/** The server's own work: its close ends a rollout once the requester no longer can. */
	readonly #own: Context;

	constructor(options: ApplyingOptions, own: Context) {
		this.#options = options;
		this.#own = own;
	}

	/**
	 * Applies the changed plugins for `requester` and answers the rollout with its record. `requester` bounds the bases' comparison and
	 * the wait for its turn; once the rollout's first step started, its abort ends only this call's wait.
	 */
	async apply(requester: Context): Promise<ApplyResult> {
		const { plugins, bases } = this.#options;
		const comparison = await bases.compared(requester);
		const steps = this.#options.steps();
		const run = rolloutContext(requester, this.#own);
		// What the rollout's first step sees as it begins: the plugins it ships (every step gets the same build) and the
		// newest incarnation of a running host then (the hosts its steps account for).
		let begun: Begun = { shipped: new Set(), upTo: 0 };
		const server: RolloutStep = {
			...steps.server,
			reload: (built, context) => {
				run.started();
				begun = {
					shipped: new Set([...built.facets.map(({ plugin }) => plugin), ...built.removed]),
					upTo: this.#options.failures.incarnation(),
				};
				return this.#baseStep(steps.server, "server", built, context);
			},
		};
		const web: RolloutStep = {
			...steps.web,
			reload: (built, context) => this.#baseStep(steps.web, "web", built, context),
		};
		const recorded = (async () => {
			try {
				const applied = await plugins.apply([server, steps.workers, web], run.context);
				return { ...applied, comparison, record: this.#record(applied, comparison, begun) };
			} finally {
				run.release();
			}
		})();
		// A requester that stopped waiting leaves the apply's own outcome to nobody: it is recorded or built nothing.
		recorded.catch(() => {});
		return awaitWithContext(recorded, requester);
	}

	/**
	 * Runs base step `step` (the server's or the page's: the step, not a host's name, says which base host it reloads)
	 * and takes each reload's report into that host's current failures.
	 */
	async #baseStep(step: RolloutStep, host: BaseHost, built: Built, context: Context) {
		const reloaded = await step.reload(built, context);
		for (const each of reloaded.hosts) {
			if (each.kind === "reloaded") this.#options.failures.baseReloaded(host, each.report);
		}
		return reloaded;
	}

	/**
	 * Records `applied` (whose rollout `begun`) with `comparison` as the next apply: its number, the hosts' current
	 * failures, and the file.
	 */
	#record(applied: AppliedChanges, comparison: BaseComparison, begun: Begun): ApplyRecord {
		const { plugins, records, failures } = this.#options;
		const record: ApplyRecord = {
			seq: records.next(),
			at: Date.now(),
			steps: applied.steps.map(({ name, hosts }) => ({ name, hosts: hosts.map(appliedHost) })),
			stopped:
				applied.stopped === undefined
					? null
					: { step: applied.stopped.step, lines: linesOf(applied.stopped.error) },
			restartNeeded: [...applied.restartNeeded],
			comparison,
		};
		// A shipped plugin Chord no longer marks dirty set up on every host of every step: no host its steps accounted for
		// fails it now, also one whose step had nothing to reload (code back to the bytes it runs: the page's publish, a
		// worker's skip). A host started since the rollout began reported its own start and keeps it.
		const dirty = new Set(plugins.state.value.dirty);
		failures.cleared(
			[...begun.shipped].filter((plugin) => !dirty.has(plugin)),
			begun.upTo,
		);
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
