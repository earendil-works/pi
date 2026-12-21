// A value the Changes pane asks the server for (`useLoad`): asked once per key through the caller's action, in a
// context aborted when the key changes or the caller leaves, so an answer for a key no longer shown is dropped. The key
// says what is asked (a range's files: the location, the range and the refresh's count); the value before stays shown
// while the next one loads, so a refresh never blinks. Loads that would flood the page (a pane's patches) take turns
// through `LoadSlots`.

import { type Context, withAbortSignal } from "@earendil-works/pi-roam/v1";
import { useAction } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useEffectEvent, useMemo, useState } from "react";

/** What a load answered: not yet, its value (`stale`: one for an earlier key while the next loads), or its failure. */
export type Loaded<T> =
	| { readonly kind: "loading" }
	| { readonly kind: "ready"; readonly value: T; readonly stale: boolean }
	| { readonly kind: "failed"; readonly error: string };

/** Nothing asked or answered yet. */
const LOADING = { kind: "loading" } as const;

/**
 * What `load` answers for `key` (`undefined`: nothing to ask): asked again when the key changes, the answer for an
 * earlier key kept as `stale` meanwhile. A closed section can read its previous answer without asking again.
 */
export function useLoad<Key, T>(
	key: Key | undefined,
	load: (key: Key, ctx: Context) => Promise<T>,
	active = true,
): Loaded<T> {
	const action = useAction();
	const [answer, setAnswer] = useState<{ readonly key: Key; readonly loaded: Loaded<T> }>();
	// The latest `load` (a closure over the key's inputs) and run, without asking again for a new closure.
	const ask = useEffectEvent((request: Key, signal: AbortSignal) =>
		action.overlap((ctx) => load(request, withAbortSignal(signal, ctx))),
	);
	useEffect(() => {
		if (key === undefined || !active) return;
		const aborted = new AbortController();
		void ask(key, aborted.signal).then((result) => {
			if (aborted.signal.aborted) return;
			setAnswer({
				key,
				loaded:
					result.kind === "done"
						? { kind: "ready", value: result.value, stale: false }
						: result.kind === "failed"
							? { kind: "failed", error: result.error }
							: LOADING,
			});
		});
		return () => aborted.abort();
	}, [key, active]);
	return useMemo((): Loaded<T> => {
		if (answer === undefined || key === undefined) return LOADING;
		if (answer.key === key) return answer.loaded;
		return answer.loaded.kind === "ready" ? { ...answer.loaded, stale: true } : LOADING;
	}, [answer, key]);
}

/**
 * Loads that run at once, the rest waiting in turn (`run`): a pane's patches, so a scroll past many files, or a refresh
 * of every file read, asks the machine for a few at a time and never sends more answers than the page reads.
 */
export class LoadSlots {
	readonly #max: number;
	#running = 0;
	readonly #waiting = new Set<() => void>();

	constructor(max: number) {
		this.#max = max;
	}

	/** Runs `load` once a slot is free; refused with `signal`'s reason when it aborts while waiting. */
	async run<T>(load: () => Promise<T>, signal: AbortSignal | undefined): Promise<T> {
		if (this.#running < this.#max) this.#running++;
		else await this.#turn(signal);
		try {
			return await load();
		} finally {
			this.#release();
		}
	}

	/** Waits for a slot handed over by a load that ended. */
	#turn(signal: AbortSignal | undefined): Promise<void> {
		signal?.throwIfAborted();
		return new Promise((resolve, reject) => {
			const onAbort = () => {
				this.#waiting.delete(turn);
				reject(signal!.reason);
			};
			const turn = () => {
				signal?.removeEventListener("abort", onAbort);
				resolve();
			};
			this.#waiting.add(turn);
			signal?.addEventListener("abort", onAbort, { once: true });
		});
	}

	/** Hands the ending load's slot to the first waiting one, else frees it. */
	#release(): void {
		const [next] = this.#waiting;
		if (next === undefined) {
			this.#running--;
			return;
		}
		this.#waiting.delete(next);
		next();
	}
}
