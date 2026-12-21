// A line per key: the work of one key runs one at a time, in the order it was asked, while other keys' work runs
// beside it. A waiter that is cancelled leaves the line at once, nothing of it kept, however long the work before it
// takes; a key's entry goes once its line is empty, so the lines held are those with work asked now.

import type { Context } from "@earendil-works/pi-roam/v1";

/** A work waiting for its turn: started once it comes. */
type Waiter = { readonly start: () => void };

/** One key's line: whether a work runs, and the waiters after it in order. */
type Line = { running: boolean; readonly waiting: Set<Waiter> };

/** Lines by key (see the file's head). */
export class KeyedLine<K> {
	readonly #lines = new Map<K, Line>();

	/**
	 * Runs `work` once every work asked before it for `key` ended, answering what it answers. `context` bounds only the
	 * wait for its turn: cancelled then, the work never runs and the line goes on without it.
	 */
	async run<R>(key: K, context: Context, work: () => Promise<R>): Promise<R> {
		let line = this.#lines.get(key);
		if (line === undefined) {
			line = { running: false, waiting: new Set() };
			this.#lines.set(key, line);
		}
		// The line stays running from one work to the next (handed over), so no caller asking between them goes first.
		if (line.running) await turn(line, context);
		else line.running = true;
		try {
			return await work();
		} finally {
			const [next] = line.waiting;
			if (next !== undefined) {
				line.waiting.delete(next);
				next.start();
			} else {
				line.running = false;
				if (this.#lines.get(key) === line) this.#lines.delete(key);
			}
		}
	}
}

/**
 * Waits in `line` for its turn, or rejects with `context`'s reason once that is cancelled first, leaving the line at
 * once (its waiter removed, the listener with it).
 */
function turn(line: Line, context: Context): Promise<void> {
	const signal = context.abortSignal;
	if (signal?.aborted === true) return Promise.reject(signal.reason);
	const { promise, resolve, reject } = Promise.withResolvers<void>();
	const leave = (): void => {
		line.waiting.delete(waiter);
		reject(signal?.reason);
	};
	const waiter: Waiter = {
		start: () => {
			signal?.removeEventListener("abort", leave);
			resolve();
		},
	};
	line.waiting.add(waiter);
	signal?.addEventListener("abort", leave, { once: true });
	return promise;
}
