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
	const waits = state === "going" && steps.length === 0;
	// What the built-in line does with its own element: an answer of only thinking counts as read once it was on screen,
	// and an answer may take the place of a line that waits.
	const root = useCallback(
		(element: HTMLElement | null) => {
			if (element === null) return undefined;
			const stops = [
				...(answeredAt === undefined ? [] : [shown.watch(element, answeredAt)]),
				...(waits ? [waiting.show(line, element)] : []),
			];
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
