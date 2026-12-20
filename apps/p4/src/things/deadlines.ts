// One live loop over a store's nearest deadline (the request store's expiries and purges, the elevations' ends): it waits
// for the earliest one, applies it in a write of its own that checks it again at its turn, reads the next, and wakes
// early when a commit changed what is nearest; it pauses while a restore runs and retries a failed turn with backoff.

import {
	awaitWithContext,
	type Context,
	type EpochMs,
	type NativeWatchable,
	reportError,
	until,
	withCancel,
} from "@earendil-works/p4/v1";
import { SYSTEM_CLOCK, type WorldClock } from "./expiries.ts";

/** A deadline the loop waits for: when it is due, and what the apply reads of it. */
export type Deadline = { readonly at: EpochMs };

// Match Chord's routine backoff, without keeping an idle routine in the store's reload drain.
const FIRST_RETRY_MS = 1_000;
const MAX_RETRY_MS = 60_000;

/**
 * Runs one due write at a time for the store's live lifetime, retrying failed turns (reported as applying `what`) and
 * pausing during restores; `changed` counts the commits that may have changed the nearest deadline.
 */
export async function runDeadlines<D extends Deadline>(
	changed: NativeWatchable<number>,
	restoring: NativeWatchable<boolean>,
	read: (ctx: Context) => Promise<D | null>,
	apply: (deadline: D, ctx: Context) => Promise<void>,
	what: string,
	ctx: Context,
	clock: WorldClock = SYSTEM_CLOCK,
): Promise<void> {
	const signal = ctx.abortSignal;
	let retryMs = 0;
	for (;;) {
		signal?.throwIfAborted();
		if (restoring.value) {
			await until(restoring, (active) => !active, ctx);
			continue;
		}

		const revision = changed.value;
		let delay: number | undefined;
		try {
			const next = await read(ctx);
			signal?.throwIfAborted();
			// A commit can change the head while it is being read. Wait only on a current snapshot.
			if (changed.value !== revision || restoring.value) continue;
			if (next !== null) {
				delay = Math.max(0, next.at - clock.now());
				// The transaction rechecks the deadline and gate at its own turn.
				if (delay === 0) await apply(next, ctx);
			}
		} catch (error) {
			signal?.throwIfAborted();
			reportError(`things: applying ${what}`, error, ctx);
			retryMs = Math.min(Math.max(FIRST_RETRY_MS, retryMs * 2), MAX_RETRY_MS);
			const retry = Promise.withResolvers<void>();
			const disarm = clock.setTimer(retry.resolve, retryMs);
			try {
				await awaitWithContext(retry.promise, ctx);
			} finally {
				disarm();
			}
			continue;
		}
		retryMs = 0;
		// After a due write, read the committed head again.
		if (delay === 0) continue;

		// A changed head or a restore can make the timer obsolete. Cancel whichever waits lost the race.
		const { context: wait, cancel } = withCancel(ctx);
		const due = Promise.withResolvers<void>();
		const disarm = delay === undefined ? undefined : clock.setTimer(due.resolve, delay);
		try {
			await Promise.race([
				due.promise,
				until(changed, (value) => value !== revision, wait),
				until(restoring, (active) => active, wait),
			]);
		} finally {
			disarm?.();
			cancel();
		}
	}
}
