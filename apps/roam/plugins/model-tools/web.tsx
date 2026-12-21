// The model tools plugin's web facet: the kind's look, Settings part and make step, and its tools' cards.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { AutoAwesomeIcon, thingPage } from "@earendil-works/pi-roam/v1/web";
import { toolCard } from "@earendil-works/pi-roam/v1/web/transcript";
import { ModelToolsKind } from "./contract.ts";
import { messages } from "./messages.ts";
import { MODEL_CARDS } from "./model-cards.ts";
import { ModelToolsMake, ModelToolsSettings } from "./switches.tsx";

export default defineFacet((_host, self) => {
	thingPage(self, ModelToolsKind, {
		title: messages.message("kindTitle"),
		icon: AutoAwesomeIcon,
		views: [],
		configuration: true,
		make: { component: ModelToolsMake },
		settings: { component: ModelToolsSettings },
		hiddenLine: messages.message("hiddenLine"),
	});
	for (const { tool, card } of MODEL_CARDS) toolCard(self, tool, card);
	self.contribute(Translations, messages.translations);
});
