// The wait for a restore's carried sign-ins (`sign-ins.ts`), one state for every request: done once they are written
// here (`done`: this object's apply committed them) or a look finds their record no longer in the carry-over file
// (applied and checkpointed, or dropped: the file never comes back while the process runs). Until then a read that
// misses waits and reads again (`wait`): a miss read before the import's commit is no answer. One look runs while
// requests wait, every `LOOK_MS`; a look that fails (the file unreadable for a while: `EMFILE`) is reported and tried
// again later, each time twice as late up to `MAX_BACKOFF_MS`: a failed look is no answer either.

import { awaitWithContext, type Context } from "@earendil-works/pi-roam/v1";

/** How often a look runs while requests wait: every 200 ms, a decided interval (the apply ends the wait at once). */
const LOOK_MS = 200;

/** The longest wait before a failed look runs again: 10 s, a decided bound. */
const MAX_BACKOFF_MS = 10_000;

/** The wait for the carried sign-ins: `done` marks them imported; `wait` reads, and again once they are if it missed. */
export type CarriedWait = {
	/** Marks the import done and ends a look's nap (this object's apply committed the carried sign-ins). */
	readonly done: () => void;
	/**
	 * `read`'s answer: read again once the import is done when it `missed` while the import may still be on its way
	 * (no bound in time: a 401 makes the browser forget its token for good); the miss once `context` ended (nobody
	 * waits for the answer).
	 */
	readonly wait: <T>(read: () => Promise<T>, missed: (found: T) => boolean, context: Context) => Promise<T>;
};

/**
 * The wait for the carried sign-ins: `pending` says whether their record is still in the carry-over file, `report` is
 * told a look that failed.
 */
export function carriedWait(pending: () => Promise<boolean>, report: (error: unknown) => void): CarriedWait {
	let imported = false;
	// The look in progress while requests wait (one for all of them), the requests waiting, and what ends a look's nap
	// at once (set while it naps).
	let looking: Promise<void> | undefined;
	let waiting = 0;
	let wake: (() => void) | undefined;
	const nap = (ms: number) =>
		new Promise<void>((resolve) => {
			const timer = setTimeout(resolve, ms);
			wake = () => {
				clearTimeout(timer);
				resolve();
			};
		});
	/** Looks at the file every `LOOK_MS` (later after a failure) while a request waits, until the import is done. */
	const look = async (): Promise<void> => {
		let backoff = LOOK_MS;
		try {
			while (!imported && waiting > 0) {
				let still: boolean;
				try {
					still = await pending();
				} catch (error) {
					report(error);
					await nap(backoff);
					backoff = Math.min(backoff * 2, MAX_BACKOFF_MS);
					continue;
				}
				backoff = LOOK_MS;
				if (!still) imported = true;
				else await nap(LOOK_MS);
			}
		} finally {
			wake = undefined;
			looking = undefined;
		}
	};
	/** Waits until the import is done, or `context` ends (`false`: nobody waits for the answer). */
	const carried = async (context: Context): Promise<boolean> => {
		waiting++;
		try {
			while (!imported) {
				looking ??= look();
				await awaitWithContext(looking, context);
			}
			return true;
		} catch (error) {
			if (context.abortSignal?.aborted === true) return false;
			throw error;
		} finally {
			waiting--;
		}
	};
	return {
		done: () => {
			imported = true;
			wake?.();
		},
		wait: async (read, missed, context) => {
			// Taken before the read: the import done before it, the read sees its rows.
			const settled = imported;
			const found = await read();
			if (!missed(found) || settled) return found;
			return (await carried(context)) ? read() : found;
		},
	};
}
