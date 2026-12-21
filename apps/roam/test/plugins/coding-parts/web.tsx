// The coding app's page tests' parts: a transcript replacing the transcript plugin's (`Components`, `replaces`: the
// session's id and a button reporting the answer time the page test types as shown, through the frame's `onShown`)
// and a header item of `SessionParts`.

import { defineFacet, epochPlus, NO_TIME } from "@earendil-works/pi-roam/v1";
import { Components, componentOf } from "@earendil-works/pi-roam/v1/web";
import { SessionParts, Transcript, type TranscriptProps } from "@earendil-works/pi-roam/v1/web/transcript";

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
	self.contribute(Components, [componentOf(Transcript, TestTranscript, { replaces: true })]);
	self.contribute(SessionParts, [
		{ slot: "header", part: "test.header", component: () => <span data-test-header="first" /> },
	]);
});
