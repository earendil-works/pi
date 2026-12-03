// Marking a session read (ERNDL-1278, target §20): the frame, not the transcript, writes the reader's `ReadAt`, with
// the newest answer the transcript reports it has shown (`onShown`), whichever transcript the coding app's registry
// picked. A value at or below the stored one (another device read further) is refused by the mark's rise rule
// (`markBelow`); that refusal is taken as done, any other failure is reported. A report that comes before the reader's
// marks are held is written once they are.

import { BACKGROUND_CONTEXT, isChordError, MyMarks, ReadAt, reportError } from "@earendil-works/p4/v1";
import { useHeld } from "@earendil-works/p4/v1/web";
import { useCallback, useEffect, useRef } from "react";
import { messageOf } from "../things/contract.web.ts";

/** The `onShown` that marks session `session` read up to the answer shown. */
export function useMarkRead(session: string): (answeredAt: number) => void {
	const marks = useHeld(MyMarks, {});
	// The newest answer reported while the reader's marks weren't held yet; written once they are.
	const waiting = useRef<number | undefined>(undefined);
	const report = useCallback(
		(answeredAt: number) => {
			if (marks === undefined) {
				waiting.current = answeredAt;
				return;
			}
			marks
				.set({ workspace: session, row: session, mark: ReadAt.name, value: answeredAt }, BACKGROUND_CONTEXT)
				.catch((failure: unknown) => {
					if (isChordError(failure, "invalid") && messageOf(failure)?.key === "markBelow") return;
					reportError("coding: marking a session read failed", failure, BACKGROUND_CONTEXT);
				});
		},
		[marks, session],
	);
	useEffect(() => {
		const answeredAt = waiting.current;
		if (marks === undefined || answeredAt === undefined) return;
		waiting.current = undefined;
		report(answeredAt);
	}, [marks, report]);
	return report;
}
