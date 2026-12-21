// The tools plugin's web facet: the coding tools' look, Settings part, make step and cards, and the coding app's Tools
// settings section.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { TerminalIcon, thingPage } from "@earendil-works/pi-roam/v1/web";
import { toolCard } from "@earendil-works/pi-roam/v1/web/transcript";
import { CODING_CARDS } from "./coding-cards.tsx";
import { CodingToolsKind } from "./contract.ts";
import { messages } from "./messages.ts";
import { CodingToolsMake, CodingToolsSettings } from "./switches.tsx";

export default defineFacet((_host, self) => {
	thingPage(self, CodingToolsKind, {
		title: messages.message("kindTitle"),
		icon: TerminalIcon,
		views: [],
		configuration: true,
		make: { component: CodingToolsMake },
		settings: { component: CodingToolsSettings },
		hiddenLine: messages.message("hiddenLine"),
	});
	for (const { tool, card } of CODING_CARDS) toolCard(self, tool, card);
	self.contribute(Translations, messages.translations);
});
