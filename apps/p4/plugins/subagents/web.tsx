// The subagents plugin's web facet: the subagent tools' look (their title and icon, in lists and Settings; no view),
// the plugin's texts, so the tick is labelled in words, and the page's subagents (target §9 "Subagents"): the bar and
// list behind `SubagentsBar`, a subagent's header behind `SubagentHeader`, and the `subagent` tool's card.

import { defineFacet, Translations } from "@earendil-works/p4/v1";
import { Components, componentOf, pluginTitle, SmartToyIcon, thingPage, toolCard } from "@earendil-works/p4/v1/web";
import { subagentCard } from "./card.tsx";
import { SubagentToolsKind } from "./contract.ts";
import { SubagentHeader, SubagentsBar } from "./contract.web.ts";
import { messages } from "./messages.ts";
import { SUBAGENT_TOOL } from "./names.ts";
import { subagentsPlugin } from "./plugin.ts";
import { SubagentHeaderView } from "./subagent-header.tsx";
import { SubagentsBarView } from "./subagents-bar.tsx";

export default defineFacet((_host, self) => {
	pluginTitle(self, { plugin: subagentsPlugin.name, title: messages.message("plugin"), Icon: SmartToyIcon });
	thingPage(self, SubagentToolsKind, {
		title: messages.message("kindTitle"),
		Icon: SmartToyIcon,
		views: [],
		hiddenLine: messages.message("hiddenLine"),
	});
	self.contribute(Components, [
		componentOf(SubagentsBar, SubagentsBarView),
		componentOf(SubagentHeader, SubagentHeaderView),
	]);
	toolCard(self, SUBAGENT_TOOL, subagentCard);
	self.contribute(Translations, messages.translations);
});
