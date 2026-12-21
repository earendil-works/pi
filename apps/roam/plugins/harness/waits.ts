// A wait a caller can leave, for the parts' readiness and so the harness's ready barrier.
// Callers wait on something shared that may outlive them (an effect under way, a give's `ready`). A caller that leaves
// must keep nothing waiting there: a reaction left on a shared promise holds the caller's signal and its reason until
// the promise settles. So the shared work completes a `Completion` once, and each caller's wait is a waiter it removes
// when it leaves.

import type { Context } from "@earendil-works/pi-roam/v1";

/**
 * Something under way that callers wait for, completed once: each waiter detachable, so one that leaves is dropped at
 * once and a completion that never comes keeps nothing of the callers that gave up on it.
 */
export class Completion {
	#complete = false;
	readonly #waiters = new Set<() => void>();

	/** It came: every waiter resolves, and later ones at once. */
	complete(): void {
		this.#complete = true;
		for (const waiter of this.#waiters) waiter();
		this.#waiters.clear();
	}

	/** Resolves once it came; rejects with `context`'s abort reason once that is cancelled, dropped from the waiters. */
	wait(context: Context): Promise<void> {
		if (this.#complete) return Promise.resolve();
		const signal = context.abortSignal;
		if (signal?.aborted === true) return Promise.reject(signal.reason);
		const { promise, resolve, reject } = Promise.withResolvers<void>();
		const leave = (): void => {
			this.#waiters.delete(came);
			reject(signal?.reason);
		};
		const came = (): void => {
			signal?.removeEventListener("abort", leave);
			resolve();
		};
		this.#waiters.add(came);
		signal?.addEventListener("abort", leave, { once: true });
		return promise;
	}
}
