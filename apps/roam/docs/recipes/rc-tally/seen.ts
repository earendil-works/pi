// The newest count a person has seen on a tally, written by whatever shows it: reported at any time, written once the
// person's marks are held; a write refused for another reason than a newer mark stored comes back as `error`, for the
// caller to show.
import { isChordError, MyMarks, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { messageOf, useAction, useHeld } from "@earendil-works/pi-roam/v1/web";
import { useCallback, useEffect, useMemo, useState } from "react";
import { SeenAt, type TallyId } from "./contract.ts";

/** What `useMarkSeen` answers: `onShown` reports a count the person saw; `error`, the last refused write's words. */
export type MarkSeen = { readonly onShown: (shown: number) => void; readonly error: string | undefined };

/** Reporting a count the person saw on `tally` in `workspace` (the newest is written), and why a write was refused. */
export function useMarkSeen(workspace: WorkspaceId, tally: TallyId): MarkSeen {
	const hold = useHeld(MyMarks, {}, NO_READ);
	const marks = hold.kind === "ready" ? hold.held : undefined;
	const action = useAction(marks);
	// The newest count reported, with the tally it was reported for: kept until the marks are held (a report before
	// then isn't lost), and never written for another tally the component shows since.
	const [seen, setSeen] = useState<{ readonly tally: TallyId; readonly shown: number }>();
	useEffect(() => {
		if (marks === undefined || seen?.tally !== tally) return;
		const { shown } = seen;
		action.overlap(async (ctx) => {
			try {
				await marks.plain.set({ workspace, row: tally, mark: SeenAt.name, value: shown }, ctx);
			} catch (error) {
				// Below the stored mark: another tab or device saw further, so this one is done, not refused.
				if (!(isChordError(error, "invalid") && messageOf(error)?.key === "markBelow")) throw error;
			}
		});
	}, [marks, seen, workspace, tally, action.overlap]);
	const onShown = useCallback(
		(shown: number) =>
			setSeen((before) => (before?.tally === tally && before.shown >= shown ? before : { tally, shown })),
		[tally],
	);
	return useMemo(() => ({ onShown, error: action.error }), [onShown, action.error]);
}

/** The marks' object has no state: nothing read. */
const NO_READ = [] as const;
