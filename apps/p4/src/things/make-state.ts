// `useMakeState` (target §18, `MakeProps`): how a make form tells its frame how it stands, the one way forms report.
// It reports in a layout effect: a change of the form is a discrete event, committed before the browser handles the
// next one, and the layout effect's `onState` update is flushed in that commit; so Make, pressed right after a change,
// always sends what the form shows. A passive effect runs after paint, and a press landing between would send the state
// before the change. It reports when one of `deps` changed (by identity): the values the state is made of, never one
// made afresh in each render. The frame's update renders the form again with the same `deps`, so nothing loops.

import { type DependencyList, useLayoutEffect } from "react";
import type { MakeState } from "./hooks.ts";

/**
 * Tells the frame (`onState`) the form's state (`state()`) in the commit of each render where one of `deps` changed (see
 * the file's head).
 */
export function useMakeState<Input>(
	onState: (state: MakeState<Input>) => void,
	state: () => MakeState<Input>,
	deps: DependencyList,
): void {
	// `deps` are what `state` reads (checked at the callers: biome.json names this hook); `onState` is the frame's
	// state setter, the same in every render.
	// biome-ignore lint/correctness/useExhaustiveDependencies: the caller's `deps`, checked where it calls.
	useLayoutEffect(() => onState(state()), deps);
}
