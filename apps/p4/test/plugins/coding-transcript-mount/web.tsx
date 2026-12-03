// A transcript contributed to the coding app's session parts that reports an answer shown (at 4000) once, as it
// mounts, so a page test sees the frame mark a session read from a report made in a mount effect.

import { defineFacet } from "@earendil-works/p4/v1";
import { CodingSessionParts, type TranscriptProps } from "@earendil-works/p4/v1/web";
import { useEffect } from "react";

/** Reports the answer at 4000 shown once, as it mounts. */
function ReportingTranscript({ session, onShown }: TranscriptProps) {
	// biome-ignore lint/correctness/useExhaustiveDependencies: once, as it mounts, with the frame's first onShown.
	useEffect(() => onShown?.(4000), []);
	return <div data-test-mount-transcript={session} />;
}

export default defineFacet((_host, self) => {
	self.contribute(CodingSessionParts, [
		{ slot: "transcript", id: "test.mount-transcript", Transcript: ReportingTranscript },
	]);
});
