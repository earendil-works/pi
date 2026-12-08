// The newest count a person has seen on a tally, written by whatever shows it: reported at any time, written once the
// person's marks are held.
import { isChordError, MyMarks, type WorkspaceId } from "@earendil-works/p4/v1";
import { messageOf, useAction, useHeld } from "@earendil-works/p4/v1/web";
import { useCallback, useEffect, useState } from "react";
import { SeenAt, type TallyId } from "./contract.ts";

/** A function reporting `shown` as a count the person saw on `tally` in `workspace`: the newest is written. */
export function useMarkSeen(workspace: WorkspaceId, tally: TallyId): (shown: number) => void {
	const marks = useHeld(MyMarks, {});
	const action = useAction();
	// The newest count reported, with the tally it was reported for: kept until the marks are held (a report before
	// then isn't lost), and never written for another tally the component shows since.
	const [seen, setSeen] = useState<{ readonly tally: TallyId; readonly shown: number }>();
	useEffect(() => {
		if (marks === undefined || seen?.tally !== tally) return;
		const { shown } = seen;
		action.run((ctx) =>
			marks.set({ workspace, row: tally, mark: SeenAt.name, value: shown }, ctx).catch((error: unknown) => {
				if (!(isChordError(error, "invalid") && messageOf(error)?.key === "markBelow")) throw error;
			}),
		);
	}, [marks, seen, workspace, tally, action.run]);
	return useCallback(
		(shown: number) =>
			setSeen((before) => (before?.tally === tally && before.shown >= shown ? before : { tally, shown })),
		[tally],
	);
}
