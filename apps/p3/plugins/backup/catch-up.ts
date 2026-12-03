// The backup's catch-up (ERNDL-1158): a session's worker uploads its store only while it runs, so a session nobody
// opens after backup is turned on would never be uploaded. The catch-up starts the worker of every session backed up
// (the Pi's backup on: every session, archived ones too) that is not caught up with the current target, as the sessions
// plugin's waker does: it holds the session's `SessionStart` until the worker reports a settled state, then lets go,
// two at a time, so a Pi with thousands of sessions catches up in the background. Its first upload is one full copy.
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
	arr,
	bool,
	type Context,
	contribute,
	defineTable,
	eq,
	type FacetHost,
	host as hostColumn,
	int,
	local,
	method,
	num,
	obj,
	opt,
	type P3Principal,
	query,
	reportError,
	Session,
	sleep,
	str,
	untilAborted,
	withAbortSignal,
	withCancel,
} from "@earendil-works/p3/v1";
import { ServerRuntime, SessionStart, SessionsStore } from "@earendil-works/p3/v1/server";
import { BackupStatus, StateKind } from "./contract.ts";
import { BackupStore } from "./store.ts";

/** The catch-up's own data and its wait for a session's report, for the server's door and its loop. */
export const CatchUp = local("backup.catch-up", {
	// Version 2: `forget`, for a deleted session (`deletions.ts`).
	version: 2,
	params: {},
	members: {
		/**
		 * Session `session` reported `status` while uploading to target `target`: `synced` for the current target marks it
		 * caught up; any state but `uploading` ends a wait for it.
		 */
		reported: method(obj({ session: str(), status: BackupStatus, target: opt(str()) })),
		/**
		 * The sessions not caught up with the current target, archived ones too: `due` the ones to wake now, `waiting` how
		 * many wait for their next try after failing, `givenUp` the ones given up. None while no target is chosen.
		 */
		pending: method(obj({}), obj({ due: arr(str()), waiting: int(), givenUp: arr(str()) })),
		/**
		 * Session `session` failed to catch up with the current target, with `error`: its next try waits longer each time;
		 * failing for 7 days, it is given up and its backup state is `stopped` (`catch_up_failed`).
		 */
		failed: method(obj({ session: str(), error: str() })),
		/** Waits for session `session`'s next report of a settled state (any but `uploading`), and answers its kind. */
		settle: method(obj({ session: str() }), StateKind),
		/** Forgets session `session` (deleted on this Pi): its row goes. */
		forget: method(obj({ session: str() })),
	},
});

/**
 * Each session's catch-up with a target, version 1: the target's id, whether it is caught up (`done`), and else how
 * many times it failed, since when (`failingSince`), when it may be tried again (`retryAt`) and whether it was given
 * up (times in ms since the epoch). One row per session: a row of another target counts as none.
 */
const CaughtUp = defineTable("backup.caught-up", {
	version: 1,
	columns: {
		session: hostColumn(Session),
		target: str(),
		done: bool(),
		failures: int(),
		failingSince: num(),
		retryAt: num(),
		givenUp: bool(),
	},
	key: ["session"],
});

/** How long a session may fail to catch up before it is given up. */
const GIVE_UP_MS = 7 * 24 * 60 * 60 * 1000;

/** Serves `CatchUp` and runs the catch-up on `host`. */
export function serveCatchUp(host: FacetHost<P3Principal>): void {
	host.serve(CatchUp, (_params, self) => {
		const rows = self.table(CaughtUp);
		const store = self.get(BackupStore, {});
		const sessions = self.get(SessionsStore, {});
		/** Each session's waits for its next settled report. */
		const waits = new Map<string, Set<(kind: StateKind) => void>>();
		return {
			reported: async ({ session, status, target }, ctx) => {
				const state = status.state;
				if (state.kind === "uploading") return null;
				if (state.kind === "synced" && target !== undefined && target === store.target.value?.id) {
					await self.tx(async (tx) => {
						const key = { session: Session({ id: session }) };
						tx.put(rows, {
							...key,
							target,
							done: true,
							failures: 0,
							failingSince: 0,
							retryAt: 0,
							givenUp: false,
						});
						return null;
					}, ctx);
				}
				for (const done of waits.get(session) ?? []) done(state.kind);
				return null;
			},
			pending: async (_args, ctx) => {
				const target = store.target.value?.id;
				if (target === undefined) return { due: [], waiting: 0, givenUp: [] };
				const all = await sessions.all({}, ctx);
				const now = Date.now();
				return self.tx(async (tx) => {
					const done = new Set<string>();
					const later = new Set<string>();
					const givenUp = new Set<string>();
					for await (const row of tx.rows(
						rows,
						query(CaughtUp).where((c) => eq(c.target, target)),
					)) {
						const id = row.session.params.id;
						if (row.done) done.add(id);
						else if (row.givenUp) givenUp.add(id);
						else if (row.retryAt > now) later.add(id);
					}
					// Rows of sessions gone (deleted) are left out: only the sessions there are count.
					const due = all.filter((session) => !done.has(session) && !later.has(session) && !givenUp.has(session));
					return {
						due,
						waiting: all.filter((session) => later.has(session)).length,
						givenUp: all.filter((session) => givenUp.has(session)),
					};
				}, ctx);
			},
			failed: async ({ session, error }, ctx) => {
				const target = store.target.value?.id;
				if (target === undefined) return null;
				const now = Date.now();
				const givenUp = await self.tx(async (tx) => {
					const key = { session: Session({ id: session }) };
					const row = await tx.get(rows, key);
					const ours = row?.target === target ? row : undefined;
					if (ours?.done === true) return false;
					const failures = (ours?.failures ?? 0) + 1;
					const failingSince = ours?.failingSince ?? now;
					const gaveUp = now - failingSince >= GIVE_UP_MS;
					const retryAt = now + backOff(failures);
					tx.put(rows, { ...key, target, done: false, failures, failingSince, retryAt, givenUp: gaveUp });
					return gaveUp;
				}, ctx);
				if (givenUp) {
					const state = { kind: "stopped", reason: "catch_up_failed", error } as const;
					await store.report({ session, status: { state, at: now } }, ctx);
				}
				return null;
			},
			forget: async ({ session }, ctx) => {
				await self.tx(async (tx) => {
					tx.delete(rows, { session: Session({ id: session }) });
					return null;
				}, ctx);
				return null;
			},
			settle: ({ session }, ctx) =>
				new Promise<StateKind>((resolve, reject) => {
					const signal = ctx.abortSignal;
					const forSession = waits.get(session) ?? new Set();
					waits.set(session, forSession);
					const off = () => {
						forSession.delete(done);
						if (forSession.size === 0) waits.delete(session);
						signal?.removeEventListener("abort", aborted);
					};
					const done = (kind: StateKind) => {
						off();
						resolve(kind);
					};
					const aborted = () => {
						off();
						reject(signal?.reason);
					};
					forSession.add(done);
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
			// Until a run after the server started went through, the sessions given up are tried once more: a Pi update may
			// fix the cause. A run cancelled (both watches call back at the start) leaves them for the next.
			let retriedGivenUp = false;
			/** Starts a run anew: the one going on stops first (a new target, a default turned off). */
			const restart = () => {
				running?.cancel();
				const { context: runCtx, cancel } = withCancel(ctx);
				running = { cancel };
				void runUntilDone(runCtx).catch((error: unknown) => {
					if (runCtx.abortSignal?.aborted !== true) reportError("p3 backup: the catch-up failed", error, ctx);
				});
			};
			/** Runs, and again every `RETRY_MS` while sessions are left. */
			const runUntilDone = async (runCtx: Context) => {
				while ((await run(runCtx)) === "left") await sleep(RETRY_MS, runCtx);
			};
			/** One pass over the sessions due: whether any is left for a later one. */
			const run = async (runCtx: Context): Promise<"done" | "left"> => {
				// Backup off: nothing to catch up; turning it on runs again.
				if (!store.enabled.value) return "done";
				const { due, waiting, givenUp } = await catchUp.pending({}, runCtx);
				const sessions = retriedGivenUp ? due : [...due, ...givenUp];
				let left = waiting > 0;
				let unreachable = false;
				const wake = async (session: string) => {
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
				await inTurns(sessions, wake, runCtx);
				if (runCtx.abortSignal?.aborted !== true) retriedGivenUp = true;
				return left || unreachable ? "left" : "done";
			};
			/**
			 * Holds session `session`'s worker until it reports a settled state, at most `SESSION_MS`, and answers that
			 * state's kind; `failed` with why when its worker did not start or settle in time, reported.
			 */
			const hold = async (session: string, runCtx: Context): Promise<Held> => {
				const bounded = withAbortSignal(AbortSignal.timeout(SESSION_MS), runCtx);
				// Waiting before the worker starts: its first report may come before the hold returns.
				const settled = catchUp.settle({ session }, bounded);
				try {
					const kind = await runtime.value.host.root(async (root) => {
						await root.get(SessionStart, { session });
						return await settled;
					}, bounded);
					return kind === "stopped" ? { kind, error: "its backup stopped" } : { kind };
				} catch (error) {
					settled.catch(() => {});
					if (runCtx.abortSignal?.aborted === true) throw error;
					reportError(`p3 backup: session ${session}: its worker did not catch up`, error, runCtx);
					const why =
						bounded.abortSignal?.aborted === true ? `no settled state in ${SESSION_MS / 1000} s` : String(error);
					return { kind: "failed", error: why };
				}
			};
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
type Held =
	| { readonly kind: "synced" | "retrying" | "paused" }
	| { readonly kind: "stopped" | "failed"; readonly error: string };

/** How long a worker is held for its first settled report: a full copy of a large session takes seconds. */
const SESSION_MS = 2 * 60 * 1000;

/** How long until the next run while sessions are left, and the first wait of a session that failed. */
const RETRY_MS = 30 * 60 * 1000;

/** The longest a session that keeps failing waits between two tries. */
const MAX_BACK_OFF_MS = 24 * 60 * 60 * 1000;

/** How long a session that failed `failures` times waits: 30 minutes, doubled each time, at most a day. */
function backOff(failures: number): number {
	return Math.min(RETRY_MS * 2 ** Math.min(failures - 1, 16), MAX_BACK_OFF_MS);
}

/** How many workers the catch-up holds at once: fewer than the waker's four, as nobody waits for these. */
const AT_ONCE = 2;

/** Runs `wake` for every one of `sessions`, at most `AT_ONCE` at a time, until `ctx` aborts (the waker's turns). */
async function inTurns(sessions: readonly string[], wake: (session: string) => Promise<void>, ctx: Context) {
	let next = 0;
	const turn = async (): Promise<void> => {
		while (next < sessions.length && ctx.abortSignal?.aborted !== true) await wake(sessions[next++]!);
	};
	await Promise.all(Array.from({ length: Math.min(AT_ONCE, sessions.length) }, turn));
}
