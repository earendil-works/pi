// The tools plugin's web facet: the coding tools' look (their title and icon, in lists and Settings; no
// view: opened, their Settings face shows), their Settings part and their make step (`switches.tsx`), the
// plugin's texts, so the ticks are labelled in words; the coding app's Tools settings section (the coding tools in
// effect at each level, Change here with bash off); and the coding tools' cards (`coding-cards.tsx`: their words, their
// steps' descriptions and inputs, and a file's link in the File pane over its preview).

import { defineFacet, Translations } from "@earendil-works/p4/v1";
import { BuildIcon, pluginTitle, TerminalIcon, thingPage } from "@earendil-works/p4/v1/web";
import { toolCard } from "@earendil-works/p4/v1/web/transcript";
import { CODING_CARDS } from "./coding-cards.tsx";
import { CodingToolsKind } from "./contract.ts";
import { messages } from "./messages.ts";
import { toolsPlugin } from "./plugin.ts";
import { CodingToolsMake, CodingToolsSettings } from "./switches.tsx";

export default defineFacet((_host, self) => {
	pluginTitle(self, { plugin: toolsPlugin.name, title: messages.message("plugin"), icon: TerminalIcon });
	thingPage(self, CodingToolsKind, {
		title: messages.message("kindTitle"),
		icon: BuildIcon,
		views: [],
		configuration: true,
		make: { component: CodingToolsMake },
		settings: { component: CodingToolsSettings },
		hiddenLine: messages.message("hiddenLine"),
	});
	for (const { tool, card } of CODING_CARDS) toolCard(self, tool, card);
	self.contribute(Translations, messages.translations);
});
