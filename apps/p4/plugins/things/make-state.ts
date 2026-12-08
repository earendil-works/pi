// `useMakeState(onState, state)` (target §18, `MakeProps`): how a make form tells its frame how it stands, the one way
// every form reports. It reports in a layout effect: a change of the form (a tick, a pick, typed text) is a discrete
// event, whose update React renders and commits before the browser handles the next event, and a layout effect runs
// inside that commit, its `onState` update flushed with it; so the frame's Make, pressed right after a change, always
// sends what the form shows. A passive effect runs after paint, and a press could land between: Make would send the
// state before the change. It reports only a state that differs from the last it told (by value: a form's state is
// JSON, its input a make's wire value): the frame's update renders the form again, and telling an equal state again
// would loop.

import { useLayoutEffect, useRef } from "react";
import type { MakeState } from "./hooks.ts";

/** Reports `state` to the frame (`onState`) in the commit of each render that changed it (see the file's head). */
export function useMakeState<Input>(onState: (state: MakeState<Input>) => void, state: MakeState<Input>): void {
	const told = useRef<string | undefined>(undefined);
	useLayoutEffect(() => {
		const key = JSON.stringify(state);
		if (key === told.current) return;
		told.current = key;
		onState(state);
	});
}
