// A transcript replacing the transcript plugin's (`Components`, `replaces`) that reports an answer shown (at 4000) once,
// as it mounts, so a page test sees the frame mark a session read from a report made in a mount effect.

import { defineFacet, epochPlus, NO_TIME } from "@earendil-works/pi-roam/v1";
import { Components, componentOf } from "@earendil-works/pi-roam/v1/web";
import { Transcript, type TranscriptProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { useEffect } from "react";

/** The answer time it reports: a test plugin makes its own. */
const SHOWN_AT = epochPlus(NO_TIME, 4000);

/** Reports the answer at 4000 shown once, as it mounts. */
function ReportingTranscript({ session, onShown }: TranscriptProps) {
	// biome-ignore lint/correctness/useExhaustiveDependencies: once, as it mounts, with the frame's first onShown.
	useEffect(() => onShown?.(SHOWN_AT), []);
	return <div data-test-mount-transcript={session} />;
}

export default defineFacet((_host, self) => {
	self.contribute(Components, [componentOf(Transcript, ReportingTranscript, { replaces: true })]);
});
