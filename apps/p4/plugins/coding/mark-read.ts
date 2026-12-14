// Marking a session read (ERNDL-1278, target §20): the frame, not the transcript, writes the reader's `ReadAt`, with
// the newest answer the transcript reports it has shown (`onShown`), whichever transcript `Components` has, through
// the transcript plugin's `markRead`: a value below the stored one (another device read further) is refused by the
// mark's rise rule (`markBelow`) and taken as done; any other failure is reported. A report that comes before the
// reader's marks are held is written once they are.

import { BACKGROUND_CONTEXT, type EpochMs, MyMarks, reportError, type SessionId } from "@earendil-works/p4/v1";
import { useHeld } from "@earendil-works/p4/v1/web";
import { markRead } from "@earendil-works/p4/v1/web/transcript";
import { useCallback, useEffect, useRef } from "react";

/** The marks' hold reads nothing: their `set` is all the frame calls. */
const NO_READ = [] as const;

/** The `onShown` that marks session `session` read up to the answer shown. */
export function useMarkRead(session: SessionId): (answeredAt: EpochMs) => void {
	const hold = useHeld(MyMarks, {}, NO_READ);
	const marks = hold.kind === "ready" ? hold.held : undefined;
	// The newest answer reported while the reader's marks weren't held yet; written once they are.
	const waiting = useRef<EpochMs | undefined>(undefined);
	const report = useCallback(
		(answeredAt: EpochMs) => {
			if (marks === undefined) {
				waiting.current = answeredAt;
				return;
			}
			markRead(marks.plain, session, answeredAt, BACKGROUND_CONTEXT).catch((failure: unknown) =>
				reportError("coding: marking a session read failed", failure, BACKGROUND_CONTEXT),
			);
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
