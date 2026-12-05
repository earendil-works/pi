// The backup's catch-up (ERNDL-1158): a session's worker uploads its store only while it runs, so a session nobody
// opens after backup is turned on would never be uploaded. The catch-up starts the worker of every session backed up
// (the Pi's backup on: every live session) that is not caught up with the current target, as the sessions plugin's
// start pass does: it holds the session's `SessionStart` until the worker reports a settled state, then lets go, two at
// a time, so a Pi with thousands of sessions catches up in the background. Its first upload is one full copy. The
// sessions come a page at a time from the sessions plugin's `SessionIndex`, in id order, nothing kept between pages;
// archived ones are skipped (`Things.archivedOf`), as no route starts an archived session's worker (target §9): once
// restored, a session is pending again.
//
// A session is caught up once its worker reports `synced` for the current target (`backup.caught-up`, one row per
// session: a new target means a new catch-up). Nothing is kept in memory only: a run cut off (the server's restart)
// goes on with the sessions not caught up, and waking one twice costs a worker start, its upload finding nothing new.
// It runs when the server starts, when the target changes and when backup is turned on, and again every 30 minutes
// while sessions are left:
// - `retrying` (the target unreachable) ends the run: every other session would wait out its bound too;
// - a session that fails (`stopped`, its worker not starting or not settling within 2 minutes) is reported and tried
//   again after 30 minutes, then 1 hour, 2, 4, ..., at most once a day. After 7 days of failing it is given up: its
//   backup state becomes `stopped` (`catch_up_failed`, with the last error), which the owner's overview counts and
//   lists (backup tools retry, then list the error: Backblaze, Arq). A session given up is tried again only when
//   something changes: the server starts (a Pi update may fix the cause), the target changes (its rows count as none),
//   or the session is opened (its worker uploads; `synced` replaces the state and catches it up).

import {
	and,
	arr,
	bool,
	type Context,
	type Ctx,
	contribute,
	defineTable,
	type EpochMs,
	epochNow,
	eq,
	evolveTable,
	type FacetHost,
	type Host,
	inArray,
	int,
	local,
	method,
	nul,
	num,
	obj,
	opt,
	type P4Principal,
	query,
	reportError,
	SessionId,
	sleep,
	str,
	union,
	untilAborted,
	type WorkspaceId,
	withAbortSignal,
	withCancel,
} from "@earendil-works/p4/v1";
import { ServerRuntime, SessionIndex, SessionStart, Things } from "@earendil-works/p4/v1/server";
import { BackupStatus, BackupTargetId, StateKind } from "./contract.ts";
import { BackupStore } from "./store.ts";

/** The catch-up's own data and its wait for a session's report, for the server's door and its loop. */
export const CatchUp = local("backup.catch-up", {
	version: 1,
	params: {},
	members: {
		/**
		 * Session `session` reported `status` while uploading to target `target`: `synced` for the current target marks
		 * it caught up; any state but `uploading` ends a wait for it.
		 */
		reported: method(obj({ session: SessionId, status: BackupStatus, target: opt(BackupTargetId) })),
		/**
		 * Of the page of sessions after `after` (in id order; the first page without it), the live ones not caught up
		 * with the current target: `due` the ones to wake now, `waiting` how many wait for their next try after failing,
		 * `givenUp` the ones given up; `next`, where the next page starts (`null` at the end). None while no target is
		 * chosen.
		 */
		pending: method(
			obj({ after: opt(str()) }),
			obj({ due: arr(SessionId), waiting: int(), givenUp: arr(SessionId), next: union([str(), nul()]) }),
		),
		/**
		 * Session `session` failed to catch up with the current target, with `error`: its next try waits longer each
		 * time; failing for 7 days, it is given up and its backup state is `stopped` (`catch_up_failed`).
		 */
		failed: method(obj({ session: SessionId, error: str() })),
		/** Waits for session `session`'s next report of a settled state (any but `uploading`), and answers its kind. */
		settle: method(obj({ session: SessionId }), StateKind),
		/** Forgets session `session`, gone: its catch-up row. Safe to repeat. */
		forget: method(obj({ session: SessionId })),
	},
});

/** Version 1 of `CaughtUp`: when a session's failing began was `failingSince`. */
export const CaughtUpV1 = defineTable("backup.caught-up", {
	version: 1,
	columns: {
		session: SessionId,
		target: BackupTargetId,
		done: bool(),
		failures: int(),
		failingSince: num<EpochMs>(),
		retryAt: num<EpochMs>(),
		givenUp: bool(),
	},
	key: ["session"],
});

/**
 * Each session's catch-up with a target: the target's id, whether it is caught up (`done`), and else how many times it
 * failed, since when (`firstFailedAt`), when it may be tried again (`retryAt`) and whether it was given up. One row per
 * session: a row of another target counts as none. Version 2 names `failingSince` `firstFailedAt`.
 */
export const CaughtUp = evolveTable(CaughtUpV1, (t) => t.rename("failingSince", "firstFailedAt"));

/** A caught-up row's times: none (the epoch), made here. */
const NEVER = 0 as EpochMs;

/** How long a session may fail to catch up before it is given up. */
const GIVE_UP_MS = 7 * 24 * 60 * 60 * 1000;

/** A wait for a session's next settled report: the target it is for (none chosen: `undefined`), and its end. */
type Wait = { readonly target: BackupTargetId | undefined; readonly done: (kind: StateKind) => void };

/** How many sessions one page of `pending` reads: a batch, every session visited. */
const PAGE = 100;

/** Serves `CatchUp` and runs the catch-up on `host`. */
export function serveCatchUp(host: FacetHost<P4Principal>): void {
	host.serve(CatchUp, (_params, self) => {
		const rows = self.table(CaughtUp);
		const store = self.get(BackupStore, {});
		const things = self.get(Things, {});
		/**
		 * Each session's waits for its next settled report, each for the target chosen when it began: a report of another
		 * target (one chosen before, late) ends none.
		 */
		const waits = new Map<SessionId, Set<Wait>>();
		/**
		 * Whether session `session` is gone (removed with its workspace): a write that raced its removal (a hold failing,
		 * a report arriving after the `workspaceGone` hook forgot it) is taken back. Read after the write: the removal's
		 * commit comes before its hook, so a write after the hook finds the session gone here.
		 */
		const gone = async (session: SessionId, ctx: Ctx<P4Principal>) =>
			(await things.archivedOf({ workspaces: [session] }, ctx)).length === 0;
		/** Deletes session `session`'s row. */
		const remove = (session: SessionId, ctx: Ctx<P4Principal>) =>
			self.tx(async (tx) => {
				// Most gone workspaces are no session: nothing written for them.
				if ((await tx.get(rows, { session })) !== undefined) tx.delete(rows, { session });
				return null;
			}, ctx);
		return {
			reported: async ({ session, status, target }, ctx) => {
				const state = status.state;
				if (state.kind === "uploading") return null;
				if (state.kind === "synced" && target !== undefined && target === store.target.value?.target) {
					const wrote = await self.tx(async (tx) => {
						// Caught up already: every upload reports synced, and a write would commit the backed-up store.
						const row = await tx.get(rows, { session });
						if (row?.done === true && row.target === target) return false;
						tx.put(rows, {
							session,
							target,
							done: true,
							failures: 0,
							firstFailedAt: NEVER,
							retryAt: NEVER,
							givenUp: false,
						});
						return true;
					}, ctx);
					if (wrote && (await gone(session, ctx))) await remove(session, ctx);
				}
				// A paused report names no target (no uploader): it ends a wait of any.
				for (const wait of waits.get(session) ?? []) {
					if (target === undefined || target === wait.target) wait.done(state.kind);
				}
				return null;
			},
			pending: async ({ after }, ctx) => {
				const target = store.target.value?.target;
				if (target === undefined) return { due: [], waiting: 0, givenUp: [], next: null };
				// Held for this call only: the sessions plugin may be left out (a Pi without sessions catches nothing up).
				const sessions = await ctx.get(SessionIndex, {});
				const page = await sessions.sessions.all.page({}, PAGE, ctx, { after });
				const read = page.items.map(({ session }) => session);
				// Archived sessions (and any gone meanwhile) are left out: no route starts their workers.
				const unarchived =
					read.length === 0
						? new Set<WorkspaceId>()
						: new Set(
								(await things.archivedOf({ workspaces: read }, ctx))
									.filter(({ archived }) => !archived)
									.map(({ workspace }) => workspace),
							);
				const live = read.filter((session) => unarchived.has(session));
				const now = epochNow();
				const done = new Set<SessionId>();
				const later = new Set<SessionId>();
				const givenUp: SessionId[] = [];
				if (live.length > 0) {
					await self.tx(async (tx) => {
						for await (const row of tx.rows(
							rows,
							query(CaughtUp).where((c) => and(eq(c.target, target), inArray(c.session, live))),
						)) {
							if (row.done) done.add(row.session);
							else if (row.givenUp) givenUp.push(row.session);
							else if (row.retryAt > now) later.add(row.session);
						}
						return null;
					}, ctx);
				}
				const skipped = new Set(givenUp);
				const due = live.filter((session) => !done.has(session) && !later.has(session) && !skipped.has(session));
				return { due, waiting: later.size, givenUp, next: page.next ?? null };
			},
			failed: async ({ session, error }, ctx) => {
				const target = store.target.value?.target;
				if (target === undefined) return null;
				const now = epochNow();
				const givenUp = await self.tx(async (tx) => {
					const row = await tx.get(rows, { session });
					const ours = row?.target === target ? row : undefined;
					if (ours?.done === true) return false;
					const failures = (ours?.failures ?? 0) + 1;
					const firstFailedAt = ours?.firstFailedAt ?? now;
					const gaveUp = now - firstFailedAt >= GIVE_UP_MS;
					// A time ahead of now: still ms since the epoch.
					const retryAt = (now + backOff(failures)) as EpochMs;
					tx.put(rows, { session, target, done: false, failures, firstFailedAt, retryAt, givenUp: gaveUp });
					return gaveUp;
				}, ctx);
				// A hold that began before the session was removed may fail after: its row is not made again.
				if (await gone(session, ctx)) {
					await remove(session, ctx);
					return null;
				}
				if (givenUp) {
					const state = { kind: "stopped", reason: "catch_up_failed", error } as const;
					await store.report({ session, status: { state, reportedAt: now } }, ctx);
				}
				return null;
			},
			forget: ({ session }, ctx) => remove(session, ctx),
			settle: ({ session }, ctx) =>
				new Promise<StateKind>((resolve, reject) => {
					const signal = ctx.abortSignal;
					const forSession = waits.get(session) ?? new Set();
					waits.set(session, forSession);
					const off = () => {
						forSession.delete(wait);
						if (forSession.size === 0) waits.delete(session);
						signal?.removeEventListener("abort", aborted);
					};
					const wait: Wait = {
						target: store.target.value?.target,
						done: (kind) => {
							off();
							resolve(kind);
						},
					};
					const aborted = () => {
						off();
						reject(signal?.reason);
					};
					forSession.add(wait);
					if (signal?.aborted === true) aborted();
					else signal?.addEventListener("abort", aborted);
				}),
		};
	});

	contribute(host, "backup.catch-up-run", (self) => {
		const store = self.get(BackupStore, {});
		const catchUp = self.get(CatchUp, {});
		const runtime = self.registry(ServerRuntime);
		self.onLive(async (ctx) => {
			let running: { readonly cancel: () => void } | undefined;
			// Until a run after the server started went through, the sessions given up are tried once more: a Pi update
			// may fix the cause. A run cancelled (both watches call back at the start) leaves them for the next.
			let retriedGivenUp = false;
			/** Starts a run anew: the one going on stops first (a new target, a default turned off). */
			const restart = () => {
				running?.cancel();
				const { context: runCtx, cancel } = withCancel(ctx);
				running = { cancel };
				void runUntilDone(runCtx).catch((error: unknown) => {
					if (runCtx.abortSignal?.aborted !== true) reportError("backup: the catch-up failed", error, ctx);
				});
			};
			/** Runs, and again every `RETRY_MS` while sessions are left. */
			const runUntilDone = async (runCtx: Context) => {
				while ((await run(runCtx)) === "left") await sleep(RETRY_MS, runCtx);
			};
			/** One pass over the sessions due, page by page: whether any is left for a later one. */
			const run = async (runCtx: Context): Promise<"done" | "left"> => {
				// Backup off: nothing to catch up; turning it on runs again.
				if (!store.enabled.value) return "done";
				let left = false;
				let unreachable = false;
				const wake = async (session: SessionId) => {
					if (unreachable) return;
					const settled = await hold(session, runCtx);
					switch (settled.kind) {
						case "synced":
						case "paused":
							// Caught up; or backup turned off meanwhile (the run that follows does nothing).
							return;
						case "retrying":
							unreachable = true;
							left = true;
							return;
						case "stopped":
						case "failed":
							await catchUp.failed({ session, error: settled.error }, runCtx);
							left = true;
							return;
					}
				};
				let after: string | undefined;
				do {
					const page = await catchUp.pending(after === undefined ? {} : { after }, runCtx);
					if (page.waiting > 0) left = true;
					await inTurns(retriedGivenUp ? page.due : [...page.due, ...page.givenUp], wake, runCtx);
					after = page.next ?? undefined;
					// The target unreachable: every other session would wait out its bound too.
				} while (after !== undefined && !unreachable && runCtx.abortSignal?.aborted !== true);
				if (runCtx.abortSignal?.aborted !== true) retriedGivenUp = true;
				return left || unreachable ? "left" : "done";
			};
			const hold = (session: SessionId, runCtx: Context) =>
				holdWorker(
					{ host: runtime.value.host, settle: (args, settleCtx) => catchUp.settle(args, settleCtx) },
					session,
					SESSION_MS,
					runCtx,
				);
			const watches = [await store.target.watch(ctx), await store.enabled.watch(ctx)];
			try {
				// A watch calls back on changes only: the run at the start is this one.
				for (const watch of watches) watch.start(async () => restart());
				restart();
				await untilAborted(ctx);
			} finally {
				running?.cancel();
				for (const watch of watches) await watch.stop();
			}
		});
	});
}

/** How a held worker ended: a settled state's kind, or `failed` (did not start or settle); with why when it failed. */
export type Held =
	| { readonly kind: "synced" | "retrying" | "paused" }
	| { readonly kind: "stopped" | "failed"; readonly error: string };

/** How long a worker is held for its first settled report: a full copy of a large session takes seconds. */
const SESSION_MS = 2 * 60 * 1000;

/** What `holdWorker` holds a worker through: the host whose roots reach it, and the wait for its settled report. */
export type WorkerHold = {
	readonly host: Pick<Host<P4Principal>, "root">;
	readonly settle: (args: { readonly session: SessionId }, context: Context) => Promise<StateKind>;
};

/**
 * Holds session `session`'s worker (its `SessionStart`) until it reports a settled state, at most `boundMs`, and
 * answers that state's kind; `failed` with why when its worker did not start or settle in time, reported. A cancel of
 * `context` stays a cancel.
 */
export async function holdWorker(
	{ host, settle }: WorkerHold,
	session: SessionId,
	boundMs: number,
	context: Context,
): Promise<Held> {
	const bounded = withAbortSignal(AbortSignal.timeout(boundMs), context);
	// Waiting before the worker starts: its first report may come before the hold returns.
	const settled = settle({ session }, bounded);
	try {
		// The hold ends with the first settled report, whether or not the start answered yet (the route may still be
		// retrying it while the worker reports); a start refused rejects at once.
		const kind = await host.root(
			(root) => Promise.race([settled, root.get(SessionStart, { session }).then(() => settled)]),
			bounded,
		);
		return kind === "stopped" ? { kind, error: "its backup stopped" } : { kind };
	} catch (error) {
		settled.catch(() => {});
		if (context.abortSignal?.aborted === true) throw error;
		reportError(`backup: session ${session}: its worker did not catch up`, error, context);
		const why = bounded.abortSignal?.aborted === true ? `no settled state in ${boundMs / 1000} s` : String(error);
		return { kind: "failed", error: why };
	}
}

/** How long until the next run while sessions are left, and the first wait of a session that failed. */
const RETRY_MS = 30 * 60 * 1000;

/** The longest a session that keeps failing waits between two tries. */
const MAX_BACK_OFF_MS = 24 * 60 * 60 * 1000;

/** How long a session that failed `failures` times waits: 30 minutes, doubled each time, at most a day. */
function backOff(failures: number): number {
	return Math.min(RETRY_MS * 2 ** Math.min(failures - 1, 16), MAX_BACK_OFF_MS);
}

/** How many workers the catch-up holds at once: fewer than the start pass's four, as nobody waits for these. */
const AT_ONCE = 2;

/**
 * Runs `wake` for every one of `sessions`, at most `AT_ONCE` at a time, until `ctx` aborts (as the start pass does).
 */
async function inTurns(sessions: readonly SessionId[], wake: (session: SessionId) => Promise<void>, ctx: Context) {
	let next = 0;
	const turn = async (): Promise<void> => {
		while (next < sessions.length && ctx.abortSignal?.aborted !== true) await wake(sessions[next++]!);
	};
	await Promise.all(Array.from({ length: Math.min(AT_ONCE, sessions.length) }, turn));
}
