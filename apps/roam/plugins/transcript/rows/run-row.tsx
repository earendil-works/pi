// A run's row: the `RunLine` component around the built-in line (`ActivityRow`), with the run for one that replaces it.

import { type ReactNode, useCallback, useMemo, useState } from "react";
import { RunLine, type RunLineProps } from "../contract.web.ts";
import { RunStepCache, runSource } from "../run-source.ts";
import { useTranscript } from "../transcript-context.ts";
import { ActivityRow, type ActivityRowProps } from "./activity-row.tsx";

/** The run's line of `props`, built in or a plugin's. */
export function RunRow(props: ActivityRowProps) {
	const { model, session, conversation, shown, waiting } = useTranscript();
	const { line, steps, state, after, answeredAt } = props;
	const [kept] = useState(() => new RunStepCache());
	const run = useMemo(
		() => runSource(model.live, { session, steps, state, after }, kept),
		[model.live, session, steps, state, after, kept],
	);
	// The run while its line may wait for a first step: until then an answer may take the line's place.
	const waits = state === "going" && steps.length === 0 ? run : undefined;
	// What the built-in line does with its own element: an answer of only thinking counts as read once it was on screen,
	// and an answer may take the place of a line that waits; no more once it showed a step, also one still being written.
	const root = useCallback(
		(element: HTMLElement | null) => {
			if (element === null) return undefined;
			const stops = answeredAt === undefined ? [] : [shown.watch(element, answeredAt)];
			if (waits !== undefined && waits.get().steps.length === 0) {
				const hide = waiting.show(line, element);
				stops.push(
					hide,
					waits.subscribe(() => {
						if (waits.get().steps.length > 0) hide();
					}),
				);
			}
			return () => {
				for (const stop of stops) stop();
			};
		},
		[shown, waiting, answeredAt, waits, line],
	);
	return (
		<RunLine session={session} conversation={conversation} run={run} root={root}>
			<ActivityRow {...props} />
		</RunLine>
	);
}

/** The built-in `RunLine`: the line it is given. */
export function BuiltInRunLine({ children }: RunLineProps): ReactNode {
	return children;
}
