// The waker (target §9, "The waker, the sweep, the folder"): it starts the workers of the sessions whose agent thing's
// row says they need a process. Its source is A's own rows, what the worker reported in the commit that reported it;
// never the World's `attention`, a projection published after that commit, without the wake. Archived sessions are
// skipped (`Things.archivedOf`); one restored resumes with its next send, when it is opened, or at the next runner.
// Starting is holding the worker's `SessionStart` until it answers, at most four at once: a Pi with many sessions to
// wake does not fork them all in one moment.
//
// The rules:
// - A runner's turn: whenever a runner appears in `WorkerRunners` (the server's start, a reload of the runner plugin:
//   the old runner stopped every worker before the new one is contributed), the waker sweeps what the workers of
//   sessions gone kept (`sweep.ts`, through the runner the route uses), then starts every session with work in the
//   foreground and every one whose wake is due; only then are deadlines followed. While no runner is contributed
//   nothing is started, and a pass begun for one runner starts nothing once another came or it went: every start
//   happens after the sweep of the runner that hosts it.
// - The cursor: each pass reads the wakes after the end of the last pass up to now (`agents.due`, bounded on both
//   sides), then the end moves to now; between passes the timer follows the earliest wake after it.
// - A wake behind the cursor is due at once: a report may commit a wake at or before the end of a pass already made
//   (its worker saw it while it was ahead, its report came late). The worker's object tells the waker of every wake it
//   committed (`reported`), and the waker, in its pass order, starts that session if the cursor already passed it; a
//   later wake the next pass reads by index. So no committed wake is left behind the cursor, and no old row is read
//   again.

import {
	type Context,
	contribute,
	type FacetHost,
	int,
	local,
	method,
	obj,
	type P4Principal,
	reportError,
	str,
	untilAborted,
} from "@earendil-works/p4/v1";
import { ServerRuntime, Things, WorkerRunners } from "@earendil-works/p4/v1/server";
import { SessionStart } from "./contract.ts";
import { pages } from "./pages.ts";
import { AgentStore } from "./store.ts";
import { sweepGone } from "./sweep.ts";

/** The waker, for the session's worker's object on the server: told of each wake a report committed. */
export const Waker = local("sessions.waker", {
	version: 1,
	params: {},
	members: {
		/** Session `session`'s report committed its next wake at `wakeAt` (behind the cursor: started now). */
		reported: method(obj({ session: str(), wakeAt: int({ min: 1 }) })),
	},
});

/** How many workers the waker starts at once. */
const AT_ONCE = 4;

/** setTimeout's longest delay; a later deadline is armed again when this one fires. */
const LONGEST_MS = 2 ** 31 - 1;

/** Serves the waker on `host`, and holds it for the host's life. */
export function serveWaker(host: FacetHost<P4Principal>): void {
	host.serve(Waker, (_params, self) => {
		const store = self.get(AgentStore, {});
		const things = self.get(Things, {});
		const runtime = self.registry(ServerRuntime);
		const runners = self.registry(WorkerRunners);
		/** The end of the last pass: the deadlines after it are followed. */
		const after = self.writable({ after: 0 });
		const next = self.liveQuery(
			store.agents.wakes,
			self.derive([after], ([args]) => args),
			{ first: 1 },
		);
		/** The runner's turn now: each appearance and withdrawal makes a new one; `live` once its first pass ran. */
		let turn = { number: 0, live: false };
		/** The passes, one at a time, in order. */
		let passes = Promise.resolve();
		let timer: ReturnType<typeof setTimeout> | undefined;
		/** The context of the waker's live routine (its passes and starts end with it). */
		let routine: Context | undefined;
		const queue = (pass: (context: Context) => Promise<void>) => {
			const context = routine;
			if (context === undefined) return;
			passes = passes
				.then(() => pass(context))
				.catch((error: unknown) => {
					if (context.abortSignal?.aborted !== true)
						reportError("sessions: the waker's pass failed", error, context);
				});
		};
		/** Starts session `session`'s worker: held until it serves `SessionStart` (it is up then), then released. */
		const start = (session: string, context: Context) =>
			runtime.value.host
				.root(async (root) => void (await root.get(SessionStart, { session })), context)
				.catch((error: unknown) => {
					// Ending with the waker (its reload, the server's close) is no failure.
					if (context.abortSignal?.aborted !== true) {
						reportError(`sessions: ${session}: could not start its worker`, error, context);
					}
				});
		/**
		 * Starts those of `sessions` not archived (nor gone), at most `AT_ONCE` at a time, while the runner's turn `of` is
		 * the current one.
		 */
		const wake = async (sessions: readonly string[], of: number, context: Context) => {
			if (sessions.length === 0 || of !== turn.number) return;
			const live = (await things.archivedOf({ workspaces: [...new Set(sessions)] }, context))
				.filter(({ archived }) => !archived)
				.map(({ workspace }) => workspace);
			let at = 0;
			const one = async (): Promise<void> => {
				while (at < live.length && of === turn.number && context.abortSignal?.aborted !== true) {
					await start(live[at++]!, context);
				}
			};
			await Promise.all(Array.from({ length: Math.min(AT_ONCE, live.length) }, one));
		};
		/** The runner of turn `of` appeared: its sweep, then every session working or due, then deadlines followed. */
		const appeared = async (of: number, context: Context) => {
			if (of !== turn.number) return;
			const runner = await runtime.value.runner(context);
			if (runner === undefined || of !== turn.number) return;
			await sweepGone(runner, store, context);
			const now = Date.now();
			for await (const rows of pages(store.agents.working, {}, context)) {
				await wake(
					rows.map(({ session }) => session),
					of,
					context,
				);
			}
			await due(0, now, of, context);
			if (of !== turn.number) return;
			turn.live = true;
			arm();
		};
		/** Starts the sessions whose wake is after `from` and at or before `to`; the cursor moves to `to`. */
		const due = async (from: number, to: number, of: number, context: Context) => {
			for await (const rows of pages(store.agents.due, { from, to }, context)) {
				await wake(
					rows.map(({ session }) => session),
					of,
					context,
				);
			}
			if (of === turn.number) after.set({ after: to });
		};
		/** Arms the timer for the earliest wake after the cursor, while the runner's turn is live (else disarmed). */
		const arm = () => {
			clearTimeout(timer);
			const at = next.value.rows[0]?.wakeAt;
			if (!turn.live || at === undefined) return;
			const of = turn.number;
			timer = setTimeout(
				() => {
					if (Date.now() < at) arm();
					else
						queue((context) =>
							of === turn.number ? due(after.value.after, Date.now(), of, context) : Promise.resolve(),
						);
				},
				Math.min(LONGEST_MS, Math.max(0, at - Date.now())),
			);
		};
		self.on(next, arm);
		self.onLive(async (ctx) => {
			routine = ctx;
			const watch = await runners.watch(ctx);
			/** A new runner's turn: deadlines stop until its pass ran; withdrawn, nothing starts until the next. */
			const changed = (runner: unknown) => {
				turn = { number: turn.number + 1, live: false };
				clearTimeout(timer);
				const of = turn.number;
				if (runner !== undefined) queue((context) => appeared(of, context));
			};
			try {
				changed(watch.value);
				watch.start(async (call) => {
					if (call.kind === "value") changed(call.value);
				});
				await untilAborted(ctx);
			} finally {
				clearTimeout(timer);
				routine = undefined;
				await watch.stop();
			}
		});
		return {
			reported: async ({ session, wakeAt }) => {
				// In pass order: behind the cursor now, it is started; ahead, a pass reads it. Before the runner's first pass
				// (or without one), that pass reads every due wake.
				queue(async (context) => {
					if (turn.live && wakeAt <= after.value.after) await wake([session], turn.number, context);
				});
				return null;
			},
		};
	});
	// The waker runs while held: from the start, for the host's life.
	contribute(host, "sessions.waker-holder", (self) => void self.get(Waker, {}));
}
