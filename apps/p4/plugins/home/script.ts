// A choreography over React state (`useScript`): the first run's moments are scripts that change the view step by step,
// each step awaiting its render (`commit`, resolved once the change is in the DOM and before it is painted, so a part
// that just mounted can be animated in before it shows), moving the page's parts from where they were across a change
// (`relayout`, a FLIP), and waiting. Starting a script, or `stop`, ends the one running: its next step throws
// `Stopped`, which `run` swallows.

import { type Dispatch, type SetStateAction, useCallback, useLayoutEffect, useRef } from "react";
import { glide, type Move, reducedMotion, wait } from "./motion.ts";

/** A running script's steps. */
export type Steps<V> = {
	/** Applies `patch` to the view; resolves once it is rendered. */
	readonly commit: (patch: Partial<V>) => Promise<void>;
	/**
	 * Applies `patch` and moves `parts` (those there before and after) from where they were, over `duration`; resolves
	 * once rendered (the move runs on).
	 */
	readonly relayout: (patch: Partial<V>, parts: () => readonly (Element | null)[], duration: number) => Promise<void>;
	/** Waits `ms` (none with reduced motion when `motion` is set: a pause that only paces motion). */
	readonly wait: (ms: number, motion?: "motion") => Promise<void>;
	/** Throws `Stopped` when this script was ended since. */
	readonly check: () => void;
};

/** What `useScript` gives: `run` a script (ending the last), `stop` the running one. */
export type Script<V> = {
	readonly run: (script: (steps: Steps<V>) => Promise<void>) => void;
	readonly stop: () => void;
};

/** A script ended under its step. */
class Stopped extends Error {}

/** Whether `error` is a script's end under one of its steps: what a step run beside the script (not awaited) may meet. */
export function stopped(error: unknown): boolean {
	return error instanceof Stopped;
}

/** Scripts over the view `setView` sets (see the file's head). */
export function useScript<V>(setView: Dispatch<SetStateAction<V>>): Script<V> {
	const pending = useRef<(() => void)[]>([]);
	const generation = useRef(0);
	useLayoutEffect(() => {
		const ready = pending.current;
		if (ready.length === 0) return;
		pending.current = [];
		for (const resolve of ready) resolve();
	});
	useLayoutEffect(
		() => () => {
			generation.current++;
		},
		[],
	);
	const run = useCallback(
		(script: (steps: Steps<V>) => Promise<void>) => {
			const mine = ++generation.current;
			const check = () => {
				if (generation.current !== mine) throw new Stopped();
			};
			const commit = (patch: Partial<V>) => {
				check();
				return new Promise<void>((resolve) => {
					pending.current.push(resolve);
					setView((view) => ({ ...view, ...patch }));
				});
			};
			const steps: Steps<V> = {
				commit,
				relayout: async (patch, parts, duration) => {
					const moves = parts().flatMap((part): Move[] =>
						part === null ? [] : [{ element: part, was: part.getBoundingClientRect() }],
					);
					await commit(patch);
					glide(
						moves.filter((move) => move.element.isConnected),
						duration,
					);
				},
				wait: async (ms, motion) => {
					check();
					await wait(motion === "motion" && reducedMotion() ? 0 : ms);
					check();
				},
				check,
			};
			void (async () => {
				try {
					await script(steps);
				} catch (error) {
					if (!(error instanceof Stopped)) throw error;
				}
			})();
		},
		[setView],
	);
	const stop = useCallback(() => {
		generation.current++;
	}, []);
	return { run, stop };
}
