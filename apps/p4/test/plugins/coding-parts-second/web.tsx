// A second plugin's coding session parts: a transcript (unused while the first plugin's is there) and a header item
// (shown after the first plugin's).

import { defineFacet } from "@earendil-works/p4/v1";
import { CodingSessionParts } from "@earendil-works/p4/v1/web";

export default defineFacet((_host, self) => {
	self.contribute(CodingSessionParts, [
		{ slot: "transcript", id: "second.transcript", Transcript: () => <div data-test-transcript-second="" /> },
		{ slot: "header", id: "second.header", Item: () => <span data-test-header="second" /> },
	]);
});
