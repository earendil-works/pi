// The request store's one live loop for open-request expiry and closed-request retention.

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
import type { RequestId } from "./request-contract.ts";

/** The earliest pending expiry or purge, supplied by the store's indexed heads. */
export type RequestDeadline = {
	readonly request: RequestId;
	readonly kind: "expire" | "purge";
	readonly at: EpochMs;
};

/** How long a closed request is kept. */
export const REQUEST_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;

// Match Chord's routine backoff, without keeping an idle routine in the store's reload drain.
const FIRST_RETRY_MS = 1_000;
const MAX_RETRY_MS = 60_000;

/** Runs one due write at a time for the store's live lifetime, retrying failed turns and pausing during restores. */
export async function runRequestDeadlines(
	changed: NativeWatchable<number>,
	restoring: NativeWatchable<boolean>,
	read: (ctx: Context) => Promise<RequestDeadline | null>,
	apply: (deadline: RequestDeadline, ctx: Context) => Promise<void>,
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
			reportError("things: applying request deadlines", error, ctx);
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
