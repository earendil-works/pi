// The newest count a person has seen on a tally, written by whatever shows it: reported at any time, written once the
// person's marks are held.
import { isChordError, MyMarks } from "@earendil-works/p4/v1";
import { messageOf, useAction, useHeld } from "@earendil-works/p4/v1/web";
import { useCallback, useEffect, useState } from "react";
import { SeenAt } from "./contract.ts";

/** A function reporting `shown` as a count the person saw on `tally` in `workspace`: the newest is written. */
export function useMarkSeen(workspace: string, tally: string): (shown: number) => void {
	const marks = useHeld(MyMarks, {});
	const action = useAction();
	// The newest count reported: kept until the marks are held, so a report before then isn't lost.
	const [shown, setShown] = useState<number>();
	useEffect(() => {
		if (marks === undefined || shown === undefined) return;
		action.run((ctx) =>
			marks.set({ workspace, row: tally, mark: SeenAt.name, value: shown }, ctx).catch((error: unknown) => {
				if (!(isChordError(error, "invalid") && messageOf(error)?.key === "markBelow")) throw error;
			}),
		);
	}, [marks, shown, workspace, tally, action.run]);
	return useCallback((at: number) => setShown((before) => (before !== undefined && before >= at ? before : at)), []);
}
