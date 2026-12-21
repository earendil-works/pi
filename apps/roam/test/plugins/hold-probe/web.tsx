// The page holds' probe (`plugins/chrome/test/hold-boundary.test.ts`; test code): a page hold that throws while it
// renders, beside one that marks the page (`data-held`), so a test sees the frame and the other hold go on.

import { defineFacet } from "@earendil-works/pi-roam/v1";
import { pageHold } from "@earendil-works/pi-roam/v1/web";

export default defineFacet((_host, self) => {
	pageHold(self, Throwing);
	pageHold(self, Marking);
});

/** A hold that throws. */
function Throwing(): never {
	throw new Error("the probe's hold threw");
}

/** A hold that marks the page while it is mounted. */
function Marking() {
	return <meta data-held="" />;
}
