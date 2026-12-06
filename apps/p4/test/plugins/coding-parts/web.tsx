// The coding app's page tests' parts: a transcript (the session's id and a button reporting the answer time the page
// test types as shown, through the frame's `onShown`) and a header item, contributed to `CodingSessionParts`.

import { defineFacet, epochPlus, NO_TIME } from "@earendil-works/p4/v1";
import { CodingSessionParts, type TranscriptProps } from "@earendil-works/p4/v1/web";

/** A transcript that reports `data-at`'s time as shown when its button is pressed. */
function TestTranscript({ session, onShown }: TranscriptProps) {
	return (
		<div data-test-transcript={session}>
			<button
				data-test-shown=""
				// The answer time the test typed on the button, as a time.
				onClick={(event) => onShown?.(epochPlus(NO_TIME, Number(event.currentTarget.dataset.at)))}
				type="button"
			>
				shown
			</button>
		</div>
	);
}

export default defineFacet((_host, self) => {
	self.contribute(CodingSessionParts, [
		{ slot: "transcript", part: "test.transcript", Transcript: TestTranscript },
		{ slot: "header", part: "test.header", Item: () => <span data-test-header="first" /> },
	]);
});
