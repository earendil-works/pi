// One piece of work at a time (`Queue`): each run starts after every earlier one settled, whether it worked or failed.

/** Runs work one at a time, in the order asked. */
export class Queue {
	#tail: Promise<unknown> = Promise.resolve();

	/** Runs `fn` after every earlier run settled; its result, or its failure (which never stops a later run). */
	run<T>(fn: () => Promise<T>): Promise<T> {
		const run = this.#tail.then(fn, fn);
		this.#tail = run.catch(() => undefined);
		return run;
	}
}
