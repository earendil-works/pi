// The context plugin's web facet: the context tools' Settings part and make step, and the tools' steps in the
// transcript.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { HistoryIcon, thingPage } from "@earendil-works/pi-roam/v1/web";
import { toolCard } from "@earendil-works/pi-roam/v1/web/transcript";
import { ContextToolsKind } from "./contract.ts";
import { HANDOFF_CARD } from "./handoff-card.ts";
import { messages } from "./messages.ts";
import { HANDOFF_TOOL, READ_TOOL, SEARCH_TOOL } from "./own.ts";
import { ContextToolsMake, ContextToolsSettings } from "./switches.tsx";

export default defineFacet((_host, self) => {
	thingPage(self, ContextToolsKind, {
		title: messages.message("kindTitle"),
		icon: HistoryIcon,
		views: [],
		configuration: true,
		make: { component: ContextToolsMake },
		settings: { component: ContextToolsSettings },
		hiddenLine: messages.message("hiddenLine"),
	});
	// The history tools' steps in a script, under the names nested calls carry.
	toolCard(self, SEARCH_TOOL, {
		describe: () => ({ kind: "search", verb: messages.message("cardSearched") }),
		running: () => ({ kind: "search", verb: messages.message("cardSearching") }),
	});
	toolCard(self, READ_TOOL, {
		describe: () => ({ kind: "read", verb: messages.message("cardRead") }),
		running: () => ({ kind: "read", verb: messages.message("cardReading") }),
	});
	toolCard(self, HANDOFF_TOOL, HANDOFF_CARD);
	self.contribute(Translations, messages.translations);
});
