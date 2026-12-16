// One thing at a time per key: a model provider's requests for its auth (and with them its refresh) and its changes.
// Each key's work runs after the work queued before it settled, whatever its outcome; a key with nothing queued holds
// nothing. A waiter whose signal ends leaves the queue at once (refused with the signal's reason) and holds up nobody.

/** Work queued per key, run one after another. */
export class Turns {
	/** Per key, the work waiting behind the one running (a key is here while one runs). */
	readonly #waiting = new Map<string, (() => void)[]>();

	/**
	 * Runs `fn` once every earlier `fn` of `key` settled; its result. Refused with `signal`'s reason when it ends before
	 * `fn`'s turn came (it never runs then).
	 */
	run<T>(key: string, fn: () => Promise<T>, signal?: AbortSignal): Promise<T> {
		if (signal?.aborted === true) return Promise.reject(signal.reason);
		return new Promise<T>((resolve, reject) => {
			const go = () => {
				signal?.removeEventListener("abort", abandon);
				fn()
					.then(resolve, reject)
					.finally(() => this.#next(key));
			};
			const abandon = () => {
				const queue = this.#waiting.get(key);
				const at = queue?.indexOf(go) ?? -1;
				if (at < 0) return;
				queue!.splice(at, 1);
				reject(signal!.reason);
			};
			const queue = this.#waiting.get(key);
			if (queue === undefined) {
				this.#waiting.set(key, []);
				go();
				return;
			}
			queue.push(go);
			signal?.addEventListener("abort", abandon, { once: true });
		});
	}

	/** The work running for `key` settled: the next waiting starts, or the key holds nothing. */
	#next(key: string): void {
		const queue = this.#waiting.get(key);
		const start = queue?.shift();
		if (start === undefined) this.#waiting.delete(key);
		else start();
	}
}
