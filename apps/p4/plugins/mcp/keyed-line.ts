// A line per key: the work of one key runs one at a time, in the order it was asked, while other keys' work runs
// beside it. A waiter that is cancelled leaves the line before its turn; a key's entry goes once its line is empty, so
// the lines held are those with work asked now.

import { awaitWithContext, type Context } from "@earendil-works/p4/v1";

/** One key's line: the work running or last asked (its end what the next waits for), and how many are in it. */
type Line = { tail: Promise<void>; size: number };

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
			line = { tail: Promise.resolve(), size: 0 };
			this.#lines.set(key, line);
		}
		const before = line.tail;
		const { promise: done, resolve } = Promise.withResolvers<void>();
		line.tail = before.then(() => done);
		line.size++;
		try {
			await awaitWithContext(before, context);
			return await work();
		} finally {
			resolve();
			if (--line.size === 0 && this.#lines.get(key) === line) this.#lines.delete(key);
		}
	}
}
