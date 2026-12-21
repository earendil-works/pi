// The settles that failed (`store.ts`): servers whose thing stays closed until a recovery settles what they run. Each
// round takes the servers pended so far out as one batch and recovers them one by one; those still failing go back in
// after a pause, so a server pended meanwhile (during the batch, or the pause) waits for the next round and is never
// lost. A round is the store's routine, woken by `wake` at each pend (folded while one runs).

import type { Context } from "@earendil-works/pi-roam/v1";

/** What the pending settles run on: one server's recovery (settled now, or gone), the pause, the wake, a report. */
export type PendingSettlesParts<K> = {
	/** Recovers `key` under `context`: whether it is settled now (or has nothing left to settle). */
	readonly recover: (key: K, context: Context) => Promise<boolean>;
	/** The wait before those still failing are tried again. */
	readonly pause: (context: Context) => Promise<void>;
	/** Asks a round (the routine's wake). */
	readonly wake: () => void;
	/** Tells a recovery that threw. */
	readonly report: (key: K, error: unknown, context: Context) => void;
};

/** The servers whose settle failed, recovered a batch at a time (see the file's head). */
export class PendingSettles<K> {
	readonly #parts: PendingSettlesParts<K>;
	readonly #pending = new Set<K>();

	constructor(parts: PendingSettlesParts<K>) {
		this.#parts = parts;
	}

	/** Pends `key` for the next round, and asks one. */
	pend(key: K): void {
		this.#pending.add(key);
		this.#parts.wake();
	}

	/** One round under `context`: the batch pended so far recovered, those still failing pended again after the pause. */
	async round(context: Context): Promise<void> {
		if (this.#pending.size === 0) return;
		const batch = [...this.#pending];
		this.#pending.clear();
		const failed: K[] = [];
		for (const key of batch) {
			try {
				if (!(await this.#parts.recover(key, context))) failed.push(key);
			} catch (error) {
				context.abortSignal?.throwIfAborted();
				this.#parts.report(key, error, context);
				failed.push(key);
			}
		}
		if (failed.length === 0) return;
		await this.#parts.pause(context);
		for (const key of failed) this.pend(key);
	}
}
