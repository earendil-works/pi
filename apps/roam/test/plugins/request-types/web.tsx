// The page's default forms for the test's request types; the one with a form of its own, and the one without any, are a
// test's to add (`contract.ts`).

import { defineFacet } from "@earendil-works/pi-roam/v1";
import { requestForm } from "@earendil-works/pi-roam/v1/web";
import { Accept, AgentsOnly, Agree, Allow, Brief, Numbered, Soon, Vote, Worded } from "./contract.ts";

export default defineFacet((_host, self) => {
	for (const type of [Allow, Accept, Agree, Soon, Worded, Numbered, Vote, AgentsOnly, Brief])
		requestForm(self, type as typeof Allow);
});
