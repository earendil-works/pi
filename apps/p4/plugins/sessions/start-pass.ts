// The start pass (target §9, "Keeping a session's work going"): a session's worker keeps itself up while it has work (a
// run under way, a Durable sleep armed), so the server starts a worker only when it could have lost it: whenever the
// runner the route uses changes (a runner appears: the server's start, a reload of the runner plugin, whose old runner
// stopped every worker; or a wrap over it changes), it sweeps what the workers of sessions gone kept (`sweep.ts`),
// then starts every session whose agent thing's row says it had work in the foreground or a sleep pending, each once,
// archived ones skipped (`Things.archivedOf`); each worker arms its own sleeps again. Its source is A's own rows, what
// the worker reported in the commit that reported it, never the World's `attention` (a projection published after
// that commit, without the wake). Starting is holding the worker's `SessionStart` until it answers, at most four at
// once: a Pi with many sessions to start does not fork them all in one moment.
//
// One pass at a time, for the runner the route uses now: a change of the runner or of the wraps cancels the pass under
// way (its starts included: one its old runner refuses is not retried on the new runner before that runner's sweep)
// and runs the next. A pass that fails is run again after a backoff (its routine's), or at once when the runner
// changes.

import {
	type Context,
	contribute,
	type FacetHost,
	type P4Principal,
	reportError,
	withCancel,
} from "@earendil-works/p4/v1";
import { ServerRuntime, Things, WorkerRunners, WorkerRunnerWraps } from "@earendil-works/p4/v1/server";
import { SessionStart } from "./contract.ts";
import { pages } from "./pages.ts";
import { AgentStore } from "./store.ts";
import { sweepGone } from "./sweep.ts";

/** How many workers the start pass starts at once. */
const AT_ONCE = 4;

/** Serves the start pass on `host`: an object of the host's life, its pass a routine over the runner the route uses. */
export function serveStartPass(host: FacetHost<P4Principal>): void {
	contribute(host, "sessions.start-pass", (self) => {
		const store = self.get(AgentStore, {});
		const things = self.get(Things, {});
		const runtime = self.registry(ServerRuntime);
		const runners = self.registry(WorkerRunners);
		const wraps = self.registry(WorkerRunnerWraps);
		/** Counts the changes of the runner or the wraps the route composes them with: each one a pass. */
		const changes = self.writable(0);
		/** The runner and the wraps of the last change counted. */
		let seen: { readonly runner: unknown; readonly wraps: unknown } | undefined;
		/** Cancels the pass under way. */
		let cancelPass: ((reason: Error) => void) | undefined;
		const changed = (): void => {
			if (seen !== undefined && seen.runner === runners.value && seen.wraps === wraps.value) return;
			seen = { runner: runners.value, wraps: wraps.value };
			cancelPass?.(new Error("sessions: the runner changed"));
			changes.set(changes.value + 1);
		};
		/** Starts session `session`'s worker: held until it serves `SessionStart` (it is up then), then released. */
		const start = (session: string, context: Context) =>
			runtime.value.host
				.root(async (root) => void (await root.get(SessionStart, { session })), context)
				.catch((error: unknown) => {
					// A pass cancelled (the runner changed, the server's close) is no failure.
					if (context.abortSignal?.aborted !== true) {
						reportError(`sessions: ${session}: could not start its worker`, error, context);
					}
				});
		/** Starts those of `sessions` not archived (nor gone), at most `AT_ONCE` at a time, until the pass is cancelled. */
		const wake = async (sessions: readonly string[], context: Context) => {
			if (sessions.length === 0) return;
			const live = (await things.archivedOf({ workspaces: [...sessions] }, context))
				.filter(({ archived }) => !archived)
				.map(({ workspace }) => workspace);
			let at = 0;
			const one = async (): Promise<void> => {
				while (at < live.length && context.abortSignal?.aborted !== true) await start(live[at++]!, context);
			};
			await Promise.all(Array.from({ length: Math.min(AT_ONCE, live.length) }, one));
		};
		self.on(runners, changed);
		self.on(wraps, changed);
		self.on(changes, async ({ value }, ctx) => {
			// Nothing counted yet: the registries' first values come.
			if (value === 0) return;
			const { context, cancel } = withCancel(ctx);
			cancelPass = cancel;
			try {
				const runner = await runtime.value.runner(context);
				if (runner === undefined) return;
				await sweepGone(runner, store, context);
				for await (const rows of pages(store.agents.pending, {}, context)) {
					await wake(
						rows.map(({ session }) => session),
						context,
					);
				}
			} catch (error) {
				// Cancelled by a change of the runner: the next pass runs for the new one.
				if (context.abortSignal?.aborted === true && ctx.abortSignal?.aborted !== true) return;
				throw error;
			} finally {
				if (cancelPass === cancel) cancelPass = undefined;
				cancel(new Error("sessions: the start pass ended"));
			}
		});
	});
}
