// A second plugin's session parts: a header item (shown after the first plugin's).

import { defineFacet } from "@earendil-works/pi-roam/v1";
import { SessionParts } from "@earendil-works/pi-roam/v1/web/transcript";

export default defineFacet((_host, self) => {
	self.contribute(SessionParts, [
		{ slot: "header", part: "second.header", component: () => <span data-test-header="second" /> },
	]);
});
