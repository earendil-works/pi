// The waker (target §9, "The waker, the sweep, the folder"): it starts the workers of the sessions whose agent thing's
// row says they need a process. Whenever a runner appears in `WorkerRunners` (the server's start, a reload of the runner
// plugin: the old runner stopped every worker before the new one is contributed), it first sweeps what the workers of
// sessions gone kept (`sweep.ts`), then starts every session with work in the foreground and every one whose wake is
// due. Between runners it follows the earliest wake after its last pass (a report setting an earlier one re-arms it)
// and, at that time, starts the sessions due since then. Archived sessions are skipped (`Things.archivedOf`); one
// restored resumes with its next send, when it is opened, or at the next runner. Starting is holding the worker's
// `SessionStart` until it answers, at most four at once: a Pi with many sessions to wake does not fork them all in one
// moment. Its source is the agent thing's own rows, what the worker reported in the commit that reported it; never the
// World's `attention`, a projection published after that commit, without the wake.

import {
	type Context,
	contribute,
	type FacetHost,
	type P4Principal,
	type Reference,
	reportError,
	untilAborted,
} from "@earendil-works/p4/v1";
import { ServerRuntime, Things, type WorkerRunner, WorkerRunners } from "@earendil-works/p4/v1/server";
import { SessionStart } from "./contract.ts";
import { type AgentRow, AgentStore } from "./store.ts";
import { sweepGone } from "./sweep.ts";

/** How many workers the waker starts at once. */
const AT_ONCE = 4;

/** setTimeout's longest delay; a later deadline is armed again when this one fires. */
const LONGEST_MS = 2 ** 31 - 1;

/** How many rows a pass reads at a time: a batch, every row visited. */
const PASS_PAGE = 500;

/** Serves the waker on `host`. */
export function serveWaker(host: FacetHost<P4Principal>): void {
	contribute(host, "sessions.waker", (self) => {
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
		self.onLive(async (ctx) => {
			/** Starts session `session`'s worker: held until it serves `SessionStart` (it is up then), then released. */
			const start = (session: string) =>
				runtime.value.host
					.root(async (root) => void (await root.get(SessionStart, { session })), ctx)
					.catch((error: unknown) => {
						// Ending with the waker (its reload, the server's close) is no failure.
						if (ctx.abortSignal?.aborted !== true) {
							reportError(`sessions: ${session}: could not start its worker`, error, ctx);
						}
					});
			/** Starts those of `sessions` that are not archived (nor gone), at most `AT_ONCE` at a time. */
			const wake = async (sessions: readonly string[]) => {
				if (sessions.length === 0) return;
				const live = (await things.archivedOf({ workspaces: [...new Set(sessions)] }, ctx))
					.filter(({ archived }) => !archived)
					.map(({ workspace }) => workspace);
				await inTurns(live, start, ctx);
			};
			/** A runner appeared: the sweep, then every session working or due now. */
			const appeared = async (runner: WorkerRunner) => {
				await sweepGone(runner, store, ctx);
				const now = Date.now();
				const due = [...(await workingRows(store, ctx)), ...(await dueRows(store, 0, now, ctx))];
				after.set({ after: now });
				await wake(due.map(({ session }) => session));
			};
			/** A deadline came: the sessions due since the last pass. */
			const deadline = async () => {
				const now = Date.now();
				const due = await dueRows(store, after.value.after, now, ctx);
				after.set({ after: now });
				await wake(due.map(({ session }) => session));
			};
			// One pass at a time: a runner's and a deadline's never overlap, and each reads after the one before.
			let turn = Promise.resolve();
			const queue = (pass: () => Promise<void>) => {
				turn = turn.then(pass).catch((error: unknown) => {
					if (ctx.abortSignal?.aborted !== true) reportError("sessions: the waker's pass failed", error, ctx);
				});
			};
			let timer: ReturnType<typeof setTimeout> | undefined;
			/** Arms the timer for the earliest wake after the last pass (none: disarmed). */
			const arm = () => {
				clearTimeout(timer);
				const at = next.value.rows[0]?.wakeAt;
				if (at === undefined) return;
				timer = setTimeout(
					() => (Date.now() < at ? arm() : queue(deadline)),
					Math.min(LONGEST_MS, Math.max(0, at - Date.now())),
				);
			};
			const runnerWatch = await runners.watch(ctx);
			const wakeWatch = await next.watch(ctx);
			try {
				if (runnerWatch.value !== undefined) queue(() => appeared(runnerWatch.value!));
				// Each new runner wakes them again (`undefined` comes between two: the old one withdrew before it stopped its
				// workers).
				runnerWatch.start(async (call) => {
					if (call.kind === "value" && call.value !== undefined) queue(() => appeared(call.value!));
				});
				wakeWatch.start(async () => arm());
				arm();
				await untilAborted(ctx);
			} finally {
				clearTimeout(timer);
				await Promise.all([runnerWatch.stop(), wakeWatch.stop()]);
			}
		});
	});
}

/** Every row with work in the foreground, a page at a time (index `working`; every row: one left out never resumes). */
async function workingRows(store: Reference<typeof AgentStore>, context: Context): Promise<AgentRow[]> {
	const rows: AgentRow[] = [];
	let cursor: string | undefined;
	do {
		const page = await store.agents.working.page(
			{},
			PASS_PAGE,
			context,
			cursor === undefined ? {} : { after: cursor },
		);
		rows.push(...page.items);
		cursor = page.next;
	} while (cursor !== undefined);
	return rows;
}

/** The rows whose wake is after `from` and at or before `to`, earliest first, a page at a time (index `by_wake`). */
async function dueRows(
	store: Reference<typeof AgentStore>,
	from: number,
	to: number,
	context: Context,
): Promise<AgentRow[]> {
	const rows: AgentRow[] = [];
	let cursor: string | undefined;
	for (;;) {
		const page = await store.agents.wakes.page(
			{ after: from },
			PASS_PAGE,
			context,
			cursor === undefined ? {} : { after: cursor },
		);
		for (const row of page.items) {
			if (row.wakeAt > to) return rows;
			rows.push(row);
		}
		if (page.next === undefined) return rows;
		cursor = page.next;
	}
}

/** Runs `start` for every one of `sessions`, at most `AT_ONCE` at a time, until `context` aborts. */
async function inTurns(sessions: readonly string[], start: (session: string) => Promise<void>, context: Context) {
	let next = 0;
	const turn = async (): Promise<void> => {
		while (next < sessions.length && context.abortSignal?.aborted !== true) await start(sessions[next++]!);
	};
	await Promise.all(Array.from({ length: Math.min(AT_ONCE, sessions.length) }, turn));
}
