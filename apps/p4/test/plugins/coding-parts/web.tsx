// The coding app's page tests' parts: a transcript (the session's id and a button reporting the answer time the page
// test types as shown, through the frame's `onShown`) and a header item, contributed to `CodingSessionParts`.

import { defineFacet } from "@earendil-works/p4/v1";
import { CodingSessionParts, type TranscriptProps } from "@earendil-works/p4/v1/web";

/** A transcript that reports `data-at`'s time as shown when its button is pressed. */
function TestTranscript({ session, onShown }: TranscriptProps) {
	return (
		<div data-test-transcript={session}>
			<button
				data-test-shown=""
				onClick={(event) => onShown?.(Number(event.currentTarget.dataset.at))}
				type="button"
			>
				shown
			</button>
		</div>
	);
}

export default defineFacet((_host, self) => {
	self.contribute(CodingSessionParts, [
		{ slot: "transcript", id: "test.transcript", Transcript: TestTranscript },
		{ slot: "header", id: "test.header", Item: () => <span data-test-header="first" /> },
	]);
});
