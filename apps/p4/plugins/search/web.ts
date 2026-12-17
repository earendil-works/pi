// Names the history tools in script steps, leaving arguments and output to the usual script view.

import { defineFacet, Translations } from "@earendil-works/p4/v1";
import { toolCard } from "@earendil-works/p4/v1/web/transcript";
import { messages } from "./messages.ts";
import { HISTORY_READ_TOOL, HISTORY_SEARCH_TOOL } from "./own.ts";

export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	toolCard(self, HISTORY_SEARCH_TOOL, {
		describe: () => ({ kind: "search", verb: messages.message("cardSearched") }),
		running: () => ({ kind: "search", verb: messages.message("cardSearching") }),
	});
	toolCard(self, HISTORY_READ_TOOL, {
		describe: () => ({ kind: "read", verb: messages.message("cardRead") }),
		running: () => ({ kind: "read", verb: messages.message("cardReading") }),
	});
});
