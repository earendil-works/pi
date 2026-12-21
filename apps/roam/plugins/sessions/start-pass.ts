// The start pass (target §9, "Keeping a session's work going"): the server starts the workers of sessions with work.
// A worker keeps itself up while it has work, so the server starts one only when it could have lost it: whenever the
// runner the route uses changes (a reload of the runner plugin stops every worker). Its source is A's own rows, what
// the worker reported in the commit that reported it, never the World's `attention` (a projection published after that
// commit, without the wake). At most four starts at once: a Pi with many sessions to start does not fork them all in
// one moment.
//
// No order between starts and sweeps is needed: the sweep deletes only for a session with no agent thing's row, and
// every start is of a session with one, written before the commit that made the session. So a start the route retries
// on a new runner before that runner's sweep loses nothing; it costs at most one extra hold. A removal under way may
// meet a start of a page read before it: that start leaves data with no row, which the next sweep deletes.
//
// One pass at a time; a failed pass runs again after its backoff, or at once when the runner changes. A change of the
// runner or the wraps aborts the pass under way, so it waits on an old runner's call at most until a deletion that
// runner had begun finishes.

import {
	type Context,
	contribute,
	type FacetHost,
	type PiRoamPrincipal,
	reportError,
	type SessionId,
	sessionOf,
	withCancel,
} from "@earendil-works/pi-roam/v1";
import {
	ServerRuntime,
	Things,
	type WorkerRunner,
	WorkerRunners,
	type WorkerRunnerWrap,
	WorkerRunnerWraps,
} from "@earendil-works/pi-roam/v1/server";
import { SessionStart } from "./contract.ts";
import { pages } from "./pages.ts";
import { sessionsPlugin } from "./plugin.ts";
import { AgentStore } from "./store.ts";
import { sweepGone } from "./sweep.ts";

/** How many workers the start pass starts at once. */
const AT_ONCE = 4;

/** Serves the start pass on `host`: an object of the host's life, its pass a routine over the runner the route uses. */
export function serveStartPass(host: FacetHost<PiRoamPrincipal>): void {
	contribute(host, sessionsPlugin.id("start-pass"), (self) => {
		const store = self.get(AgentStore, {});
		const things = self.get(Things, {});
		const runtime = self.registry(ServerRuntime);
		const runners = self.registry(WorkerRunners);
		const wraps = self.registry(WorkerRunnerWraps);
		/** Counts the changes of the runner or the wraps the route composes them with: each one a pass. */
		const changes = self.writable(0);
		/** The runner and the wraps of the last change counted. */
		let seen: { readonly runner: WorkerRunner | undefined; readonly wraps: readonly WorkerRunnerWrap[] } | undefined;
		/** Abandons the pass under way. */
		let cancelPass: ((reason: Error) => void) | undefined;
		const changed = (): void => {
			if (seen !== undefined && seen.runner === runners.value && seen.wraps === wraps.value) return;
			seen = { runner: runners.value, wraps: wraps.value };
			cancelPass?.(new Error("sessions: the runner changed"));
			changes.set(changes.value + 1);
		};
		/** Starts session `session`'s worker: held until it serves `SessionStart` (it is up then), then released. */
		const start = (session: SessionId, context: Context) =>
			runtime.value.host
				.root(async (root) => void (await root.get(SessionStart, { session })), context)
				.catch((error: unknown) => {
					// A pass abandoned (the runner changed, the server's close) is no failure.
					if (context.abortSignal?.aborted !== true) {
						reportError(`sessions: ${session}: could not start its worker`, error, context);
					}
				});
		/** Starts those of `sessions` not archived (nor gone), `AT_ONCE` at a time at most, until the pass ends. */
		const startLive = async (sessions: SessionId[], context: Context) => {
			if (sessions.length === 0) return;
			const live = (await things.archivedOf({ workspaces: sessions }, context))
				.filter(({ archived }) => !archived)
				.map(({ workspace }) => sessionOf(workspace));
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
					await startLive(
						rows.map(({ session }) => session),
						context,
					);
				}
			} catch (error) {
				// Abandoned at a change of the runner: the next pass runs for the new one.
				if (context.abortSignal?.aborted === true && ctx.abortSignal?.aborted !== true) return;
				throw error;
			} finally {
				if (cancelPass === cancel) cancelPass = undefined;
				cancel(new Error("sessions: the start pass ended"));
			}
		});
	});
}
