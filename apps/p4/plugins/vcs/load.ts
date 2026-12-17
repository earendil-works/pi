// A value the Changes pane asks the server for (`useLoad`): asked once per key through the caller's action, in a
// context aborted when the key changes or the caller leaves, so an answer for a key no longer shown is dropped. The key
// says what is asked (a range's files: the location, the range and the refresh's count); the value before stays shown
// while the next one loads, so a refresh never blinks.

import { type Context, withAbortSignal } from "@earendil-works/p4/v1";
import { useAction } from "@earendil-works/p4/v1/web";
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
 * earlier key kept as `stale` meanwhile.
 */
export function useLoad<T>(key: string | undefined, load: (ctx: Context) => Promise<T>): Loaded<T> {
	const action = useAction();
	const [answer, setAnswer] = useState<{ readonly key: string; readonly loaded: Loaded<T> }>();
	// The latest `load` (a closure over the key's inputs) and run, without asking again for a new closure.
	const ask = useEffectEvent((signal: AbortSignal) => action.overlap((ctx) => load(withAbortSignal(signal, ctx))));
	useEffect(() => {
		if (key === undefined) return;
		const aborted = new AbortController();
		void ask(aborted.signal).then((result) => {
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
	}, [key]);
	return useMemo((): Loaded<T> => {
		if (answer === undefined || key === undefined) return LOADING;
		if (answer.key === key) return answer.loaded;
		return answer.loaded.kind === "ready" ? { ...answer.loaded, stale: true } : LOADING;
	}, [answer, key]);
}
