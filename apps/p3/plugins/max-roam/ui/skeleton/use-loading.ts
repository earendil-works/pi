import { useEffect, useState } from "react";
import { tokenTime } from "../utils/motion.ts";

let tokenDelay: number | undefined;
/**
 * A placeholder shows only for what has been loading this long (ms): Elanor's wait before a loading state shows,
 * the delay of `transition.stale` (200ms; read once, it does not change with the reader's preferences). What is
 * there sooner just appears: a placeholder that shows for a few frames (something read from the device, a fast
 * answer) is a flash, not a help.
 */
export function loadingDelay(): number {
	tokenDelay ??= tokenTime("--semantic-transition-stale-delay", undefined, 200);
	return tokenDelay;
}

export interface LoadingState {
	/** It has been loading for long enough that its placeholder shows. */
	readonly waiting: boolean;
	/**
	 * It is there now, after its placeholder had been showing: it may fade in where that stood. False for what was
	 * there at once or arrived before a placeholder showed, which appears without any effect.
	 */
	readonly arrived: boolean;
}

/**
 * When to show a placeholder (a `Skeleton`) for something that may be `loading`: only once it has been loading for
 * `delay`, so nothing flashes for what arrives at once; and whether what arrived came after a placeholder was
 * showing, so only that is faded in.
 */
export function useLoading(loading: boolean, delay: number = loadingDelay()): LoadingState {
	const [state, setState] = useState({ loading, waiting: loading && delay <= 0, arrived: false });
	// Loading began or ended: known while rendering, so no picture is drawn with the old answer.
	if (state.loading !== loading)
		setState({ loading, waiting: loading && delay <= 0, arrived: !loading && state.waiting });
	useEffect(() => {
		if (!loading || delay <= 0) return;
		const timer = setTimeout(
			() => setState((current) => (current.loading ? { ...current, waiting: true } : current)),
			delay,
		);
		return () => clearTimeout(timer);
	}, [loading, delay]);
	return state;
}
