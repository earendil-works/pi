// When a background check of a catalog runs (`CheckSchedule`): the time the next one is due, whether checks are paused,
// and the loop that waits for that time and runs its owner's check, woken when either changes, until its context ends.
// The owner keeps its own rules: when a check is due, how long a failed one waits, what a check does, and that only one
// runs at a time (a person's Refresh beside the loop's). Shared by pi.dev's catalogs (`provider-catalog.ts`), a login's
// own catalog (`account-catalog.ts`) and Radius's models (the radius plugin, through `/v1/server/providers`).

import { type Context, sleep, untilAborted, withCancel } from "@earendil-works/pi-roam/v1";

/** A background check's timer (see the file's head): never due and running until its owner says otherwise. */
export class CheckSchedule {
	// When the next check is due (`Infinity`: never).
	#dueAt = Number.POSITIVE_INFINITY;
	#paused = false;
	// Wakes the loop when `#dueAt` or `#paused` changed.
	#moved = Promise.withResolvers<void>();

	/** Makes the next check due at `at` (epoch milliseconds; `Infinity`: never, `0`: at once). */
	dueAt(at: number): void {
		this.#dueAt = at;
		this.#wake();
	}

	/** Makes the next check due `ms` from now (`Infinity`: never). */
	dueIn(ms: number): void {
		this.dueAt(Date.now() + ms);
	}

	/** Holds checks back, due or not, until `resume`. */
	pause(): void {
		if (this.#paused) return;
		this.#paused = true;
		this.#wake();
	}

	/** Lets checks run again: one that came due meanwhile runs at once. */
	resume(): void {
		if (!this.#paused) return;
		this.#paused = false;
		this.#wake();
	}

	/**
	 * Runs `check` whenever one is due and checks aren't paused, until `ctx` ends (an owner's live routine). `check`
	 * moves the due time (`dueIn`, `dueAt`): one that leaves it in the past runs again at once.
	 */
	async run(check: (ctx: Context) => Promise<void>, ctx: Context): Promise<void> {
		for (;;) {
			const wait = this.#paused ? Number.POSITIVE_INFINITY : this.#dueAt - Date.now();
			if (wait > 0) {
				// Until the check is due, the schedule moved, or `ctx` ends.
				const { context, cancel } = withCancel(ctx);
				const due = Number.isFinite(wait) ? sleep(wait, context) : untilAborted(context);
				await Promise.race([due.catch(() => {}), this.#moved.promise]);
				cancel();
				ctx.abortSignal?.throwIfAborted();
				continue;
			}
			await check(ctx);
			ctx.abortSignal?.throwIfAborted();
		}
	}

	#wake(): void {
		this.#moved.resolve();
		this.#moved = Promise.withResolvers<void>();
	}
}
