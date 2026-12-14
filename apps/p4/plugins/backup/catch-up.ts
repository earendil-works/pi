// The backup's catch-up (ERNDL-1158): a session's worker uploads its store only while it runs, so a session nobody
// opens after backup is turned on would never be uploaded. The catch-up starts the worker of every session backed up
// (the Pi's backup on: every live session) that is not caught up with the current target, as the sessions plugin's
// start pass does: it holds the session's `SessionStart` until the worker reports a settled state, then lets go, two at
// a time, so a Pi with thousands of sessions catches up in the background. Its first upload is one full copy. The
// sessions come from a Selection the backup registers (`LiveSessions`: every session line in Pi, in id order), held as
// the server for the run and paged with `more`: an archived session is no row of the World, so it is never woken, as
// no route starts an archived session's worker (target §9); once restored, a session is pending again. A session made
// during a run is woken by it if its id sorts after the rows walked, else by a later run (as a cursor walk did). The
// run's list keeps every row it paged through until the run ends (a Chord list keeps what `more` loaded): bounded by
// the live sessions, about 0.5 KiB a row.
//
// A session is caught up once its worker reports `synced` for the current target
// (`pi.backup.caught-up`, one row per session: a new target means a new catch-up). Nothing is kept in
// memory only: a run cut off (the server's restart) goes on with the sessions not caught up, and waking one twice costs
// a worker start, its upload finding nothing new. It runs when the server starts, when the target changes and when
// backup is turned on, and again every 30 minutes while sessions are left:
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
	type EpochMs,
	epochNow,
	epochPlus,
	eq,
	evolveTable,
	type FacetHost,
	type Host,
	inArray,
	int,
	method,
	NO_TIME,
	num,
	obj,
	opt,
	type P4Principal,
	PI_WORKSPACE,
	query,
	reportError,
	SelectionList,
	type SelectionRow,
	type SelectionRowKey,
	SessionId,
	sessionOf,
	sleep,
	str,
	untilAborted,
	type WorkspaceId,
	withAbortSignal,
	withCancel,
} from "@earendil-works/p4/v1";
import { ServerRuntime, serveSelections, Things } from "@earendil-works/p4/v1/server";
import { SessionStart, SessionWorkspace } from "@earendil-works/p4/v1/sessions";
import { BackupStatus, BackupTargetId } from "./contract.ts";
import { stoppedMessage } from "./messages.ts";
import { StateKind } from "./own.ts";
import { backupPlugin } from "./plugin.ts";
import { BackupStore } from "./store.ts";

/**
 * Every live session, in id order (no sort keys: the key's order, stable for paging): what the catch-up walks, held as
 * the server under Pi.
 */
const LiveSessions = backupPlugin.selection("live-sessions", {
	kinds: [SessionWorkspace],
	depth: "everything",
	sort: [],
});

/** The catch-up's own data and its wait for a session's report, for the server's door and its loop. */
export const CatchUp = backupPlugin.local("catch-up", {
	// 3: a report's state says why as a problem (`BackupState` version 2).
	version: 3,
	params: {},
	members: {
		/**
		 * Session `session` reported `status` while uploading to target `target`: `synced` for the current target marks
		 * it caught up; any state but `uploading` ends a wait for it.
		 */
		reported: method(obj({ session: SessionId, status: BackupStatus, target: opt(BackupTargetId) })),
		/**
		 * Of `sessions` (a page of live ones), those not caught up with the current target: `due` the ones to wake now,
		 * `waiting` how many wait for their next try after failing, `givenUp` the ones given up. None while no target is
		 * chosen.
		 */
		pending: method(
			obj({ sessions: arr(SessionId) }),
			obj({ due: arr(SessionId), waiting: int(), givenUp: arr(SessionId) }),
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

/**
 * Each session's catch-up with a target: the target's id, whether it is caught up (`done`), and else how many times it
 * failed, since when (`firstFailedAt`), when it may be tried again (`retryAt`) and whether it was given up. One row per
 * session: a row of another target counts as none.
 */
export const CaughtUpV1 = backupPlugin.table("caught-up", {
	version: 1,
	columns: {
		session: SessionId,
		target: BackupTargetId,
		done: bool(),
		failures: int(),
		firstFailedAt: num<EpochMs>(),
		retryAt: num<EpochMs>(),
		givenUp: bool(),
	},
	key: ["session"],
});

/**
 * The catch-up rows (see version 1 above), version 2: every session caught up before is due again, once. The backup
 * store's states became a target's (its sessions table's version 2), and the states version 1 stored name no target,
 * so the overview counts none of them; a session's next `synced` report gives its state its target again, and the
 * catch-up's wake is what brings it for sessions nobody opens (a worker start each, two at a time, its upload finding
 * nothing new).
 */
export const CaughtUp = evolveTable(CaughtUpV1, (t) => t.update({ set: { done: false } }));

/** How long a session may fail to catch up before it is given up. */
const GIVE_UP_MS = 7 * 24 * 60 * 60 * 1000;

/** A wait for a session's next settled report: the target it is for (none chosen: `undefined`), and its end. */
type Wait = { readonly target: BackupTargetId | undefined; readonly done: (kind: StateKind) => void };

/** Serves `CatchUp`, registers `LiveSessions` and runs the catch-up on `host`. */
export function serveCatchUp(host: FacetHost<P4Principal>): void {
	serveSelections(host, [LiveSessions]);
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
							firstFailedAt: NO_TIME,
							retryAt: NO_TIME,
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
			pending: async ({ sessions: live }, ctx) => {
				const target = store.target.value?.target;
				if (target === undefined) return { due: [], waiting: 0, givenUp: [] };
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
				return { due, waiting: later.size, givenUp };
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
					const retryAt = epochPlus(now, backOff(failures));
					tx.put(rows, { session, target, done: false, failures, firstFailedAt, retryAt, givenUp: gaveUp });
					return gaveUp;
				}, ctx);
				// A hold that began before the session was removed may fail after: its row is not made again.
				if (await gone(session, ctx)) {
					await remove(session, ctx);
					return null;
				}
				if (givenUp) {
					const problem = { message: stoppedMessage("catch_up_failed"), details: error };
					const state = { kind: "stopped", reason: "catch_up_failed", problem } as const;
					await store.report({ session, status: { state, reportedAt: now }, target }, ctx);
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

	contribute(host, backupPlugin.id("catch-up-run"), (self) => {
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
				await walkLiveSessions(
					runtime.value.host,
					async (sessions) => {
						const page = await catchUp.pending({ sessions }, runCtx);
						if (page.waiting > 0) left = true;
						await inTurns(retriedGivenUp ? page.due : [...page.due, ...page.givenUp], wake, runCtx);
						// The target unreachable: every other session would wait out its bound too.
						return !unreachable;
					},
					runCtx,
				);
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

/** The catch-up's own screen: the paging window of its list of `LiveSessions`. */
const CATCH_UP_SCREEN = backupPlugin.id("catch-up");

/**
 * Walks `LiveSessions` as the server, a page at a time: holds its list for the walk, hands `page` the sessions after
 * the last page's (each once), reading the list again after each page (a session that became live meanwhile, after the
 * last one handed over, is the next page's), asks `more` only once no loaded row is left and the list says more follow;
 * ends when nothing is left, `page` answers false or `context` aborts, letting go of the list. A Pi without the
 * sessions plugin lists none.
 */
export async function walkLiveSessions(
	host: Pick<Host<P4Principal>, "root">,
	page: (sessions: SessionId[]) => Promise<boolean>,
	context: Context,
): Promise<void> {
	await host.root(async (root) => {
		const walk = await root.get(SelectionList, {
			screen: CATCH_UP_SCREEN,
			selection: LiveSessions.name,
			workspace: PI_WORKSPACE,
		});
		// A list has a window only while followed: the watch keeps it for the walk.
		const followed = await walk.list.watch(context);
		followed.start(async () => {});
		try {
			// The last row handed over: the rows after it (in key order) are the next page's.
			let last: SelectionRowKey | undefined;
			while (context.abortSignal?.aborted !== true) {
				const { rows, moreAfter } = walk.list.value;
				const fresh = rows.slice(last === undefined ? 0 : firstAfter(rows, last));
				if (fresh.length > 0) {
					last = fresh.at(-1)!.row;
					// A Selection of a workspace kind lists lines: each row's key is its workspace's id.
					if (!(await page(fresh.map(({ row }) => sessionOf(row as WorkspaceId))))) return;
					// The page took time (workers held): the list is read again before anything else.
					continue;
				}
				if (!moreAfter) return;
				await walk.more(context);
			}
		} finally {
			await followed.stop();
		}
	}, context);
}

/**
 * The place of the first of `rows` whose key sorts after `key` (a binary search: `LiveSessions` has no sort keys, so
 * its rows come in the order of their keys, compared code unit by code unit as the list's end is).
 */
function firstAfter(rows: readonly SelectionRow[], key: SelectionRowKey): number {
	let low = 0;
	let high = rows.length;
	while (low < high) {
		const middle = (low + high) >>> 1;
		if (rows[middle]!.row <= key) low = middle + 1;
		else high = middle;
	}
	return low;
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
