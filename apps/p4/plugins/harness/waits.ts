// A wait its caller can leave, for the harness's ready barrier (`runtime.ts`) and the parts' readiness
// (`agent-parts.ts`): a caller waits on something shared (an effect under way, the settings drain, a part's `ready`)
// that may outlive it. Racing the shared promise against the caller's abort settles the caller's promise, but its
// reactions stay on the shared one, and with them the caller's frames and context, until the shared one settles (review
// round 2: twelve cancelled submits stayed reachable while one effect hung). Here the shared promise keeps only a cell
// the abort empties.

import type { Context } from "@earendil-works/p4/v1";

/** Where a shared promise's outcome goes while its caller still waits; emptied when the caller leaves. */
type Cell<T> = {
	resolve: ((value: T) => void) | undefined;
	reject: ((reason: unknown) => void) | undefined;
	/** Removes the caller's abort listener once the outcome came. */
	settled: (() => void) | undefined;
};

/**
 * `wait`'s outcome, or a rejection with `context`'s abort reason once it is cancelled, whether or not `wait` listens to
 * it; cancelled, `wait` keeps nothing of the caller.
 */
export function bounded<T>(wait: Promise<T>, context: Context): Promise<T> {
	const signal = context.abortSignal;
	if (signal === undefined) return wait;
	const { promise, resolve, reject } = Promise.withResolvers<T>();
	const cell: Cell<T> = { resolve, reject, settled: undefined };
	const leave = (): void => {
		cell.resolve = undefined;
		cell.reject = undefined;
		cell.settled = undefined;
		reject(signal.reason);
	};
	// Forwarded also when the caller left already: `wait`'s rejection is then taken here, never left unhandled.
	forward(wait, cell);
	if (signal.aborted) leave();
	else {
		signal.addEventListener("abort", leave, { once: true });
		cell.settled = () => signal.removeEventListener("abort", leave);
	}
	return promise;
}

/** Hands `wait`'s outcome to `cell`, if its caller still waits; the reactions hold the cell only. */
function forward<T>(wait: Promise<T>, cell: Cell<T>): void {
	wait.then(
		(value) => {
			cell.settled?.();
			cell.resolve?.(value);
		},
		(reason: unknown) => {
			cell.settled?.();
			cell.reject?.(reason);
		},
	);
}
