// `useMakeState(onState, state, deps)` (target §18, `MakeProps`): how a make form tells its frame how it stands, the
// one way every form reports. It reports in a layout effect: a change of the form (a tick, a pick, typed text) is a
// discrete event, whose update React renders and commits before the browser handles the next event, and a layout
// effect runs inside that commit, its `onState` update flushed with it; so the frame's Make, pressed right after a
// change, always sends what the form shows. A passive effect runs after paint, and a press could land between: Make
// would send the state before the change. It reports when one of `deps` changed (each by identity, as React compares an
// effect's): the values the state is made of, never one made afresh in each render. The frame's update renders the
// form again with the same `deps`, so nothing is told twice and nothing loops.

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
