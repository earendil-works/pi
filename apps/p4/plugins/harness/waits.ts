// Waits a caller can leave, for the harness's ready barrier (`runtime.ts`) and the parts' readiness (`agent-parts.ts`):
// a caller waits on something shared (an effect under way, the settings drain) that may outlive it. A caller that
// leaves (its context cancelled: its own cancellation, the ready bound) must keep nothing waiting: racing the shared
// promise against the abort left the caller's frames on it until it settled (review round 2: twelve cancelled submits
// stayed reachable while one effect hung).

import type { Context } from "@earendil-works/p4/v1";

/**
 * `wait`'s outcome, or a rejection with `context`'s abort reason once it is cancelled, whether or not `wait` listens to
 * it. Left, the caller's promise is settled, so the reactions `wait` keeps until it settles hold no frame of the
 * caller's; for a wait that may never settle and that every caller joins, use a `Completion`.
 */
export function bounded<T>(wait: Promise<T>, context: Context): Promise<T> {
	const signal = context.abortSignal;
	if (signal === undefined) return wait;
	const { promise, resolve, reject } = Promise.withResolvers<T>();
	const leave = (): void => reject(signal.reason);
	// Forwarded also when the caller left already: `wait`'s rejection is then taken here, never left unhandled.
	wait.then(
		(value) => {
			signal.removeEventListener("abort", leave);
			resolve(value);
		},
		(reason: unknown) => {
			signal.removeEventListener("abort", leave);
			reject(reason);
		},
	);
	if (signal.aborted) leave();
	else signal.addEventListener("abort", leave, { once: true });
	return promise;
}

/**
 * Something under way that callers wait for, each detachable: a caller that leaves is dropped from it at once, so a
 * completion that never comes (an effect that hangs) keeps nothing of the callers that gave up on it.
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
		const signal = context.abortSignal;
		if (this.#complete) return Promise.resolve();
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
