// A second plugin's coding session parts: a transcript (unused while the first plugin's is there) and a header item
// (shown after the first plugin's).

import { defineFacet } from "@earendil-works/p4/v1";
import { CodingSessionParts } from "@earendil-works/p4/v1/web";

export default defineFacet((_host, self) => {
	self.contribute(CodingSessionParts, [
		{ slot: "transcript", part: "second.transcript", Transcript: () => <div data-test-transcript-second="" /> },
		{ slot: "header", part: "second.header", Item: () => <span data-test-header="second" /> },
	]);
});
