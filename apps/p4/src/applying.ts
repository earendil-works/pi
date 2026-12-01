// The base's one apply path (target §2, §21): `p4 apply` (the control plugin's command), `control.plugins`' `apply()`
// and an agent's shell all call it. It compares the bases, has Chord build the changed plugins and roll them out (the
// server, the running workers, the page's publish; one apply at a time, Chord's queue), and records the outcome once
// the rollout settled: the record's number comes next in rollout order (Chord starts an apply only after the previous
// one settled, and no rollout ends without I/O, so an earlier apply's record is always taken first), `control.plugins`
// gets it at once and its file follows. The record outlives whoever asked: the requester's abort counts only until the
// rollout's first step starts (before it, the apply builds nothing, as Chord's rule for a wait or a sweep); from then on
// the rollout runs under the server's own context to its end and is recorded, and only the requester's wait ends. So a
// control object restarted by the apply it asked for, or a `p4 apply` that hung up, leaves a whole rollout and its
// record.

import {
	awaitWithContext,
	type Context,
	withAbortSignal,
	withCancel,
	withoutAbortSignal,
} from "@earendil-works/chord/context";
import type { AppliedChanges, Plugins, RolloutHost, RolloutStep } from "@earendil-works/chord/plugins";
import type { AppliedHost, ApplyRecord, BaseComparison } from "@earendil-works/p4/v1";
import type { ApplyResult } from "@earendil-works/p4/v1/server";
import type { ApplyRecords } from "./apply-records.ts";
import type { Bases } from "./base-code.ts";
import { failedPlugins, linesOf } from "./failure-lines.ts";
import { type PluginFailures, SERVER_HOST, WEB_HOST } from "./plugin-failures.ts";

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
		// The plugins the rollout ships, as its first step gets them (every step gets the same build).
		let shipped: ReadonlySet<string> = new Set();
		const server: RolloutStep = {
			...steps.server,
			reload: (built, context) => {
				run.started();
				shipped = new Set([...built.facets.map(({ plugin }) => plugin), ...built.removed]);
				return steps.server.reload(built, context);
			},
		};
		const recorded = (async () => {
			try {
				const applied = await plugins.apply([server, steps.workers, steps.web], run.context);
				return { ...applied, comparison, record: this.#record(applied, comparison, shipped) };
			} finally {
				run.release();
			}
		})();
		// A requester that stopped waiting leaves the apply's own outcome to nobody: it is recorded or built nothing.
		recorded.catch(() => {});
		return awaitWithContext(recorded, requester);
	}

	/**
	 * Records `applied` (which shipped `shipped`) with `comparison` as the next apply: its number, the hosts' current
	 * failures, and the file.
	 */
	#record(applied: AppliedChanges, comparison: BaseComparison, shipped: ReadonlySet<string>): ApplyRecord {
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
		// The server's and the page's reloads, which the base ran itself (a worker's come with its runner's reports).
		for (const { hosts } of applied.steps) {
			for (const host of hosts) {
				if (host.kind === "reloaded" && (host.host === SERVER_HOST || host.host === WEB_HOST)) {
					failures.reloaded(host.host, host.report);
				}
			}
		}
		// A shipped plugin Chord no longer marks dirty set up on every host of every step: no host fails it now, also
		// one whose step had nothing to reload (code back to the bytes it runs: the page's publish, a worker's skip).
		const dirty = new Set(plugins.state.value.dirty);
		failures.cleared([...shipped].filter((plugin) => !dirty.has(plugin)));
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
