// The subagents plugin's web facet: the subagent tools' look (their title and icon, in lists and Settings; no view),
// the plugin's texts, so the tick is labelled in words, and the page's subagents (target §9 "Subagents"): the bar and
// list behind `SubagentsBar`, a subagent's breadcrumb behind `SubagentTitle`, and the `subagent` tool's card.

import { defineFacet, Translations } from "@earendil-works/p4/v1";
import { Components, componentOf, pluginTitle, SmartToyIcon, thingPage } from "@earendil-works/p4/v1/web";
import { toolCard } from "@earendil-works/p4/v1/web/transcript";
import { subagentCard } from "./card.tsx";
import { SubagentToolsKind } from "./contract.ts";
import { SubagentsBar, SubagentTitle } from "./contract.web.ts";
import { messages } from "./messages.ts";
import { SUBAGENT_TOOL } from "./names.ts";
import { subagentsPlugin } from "./plugin.ts";
import { SubagentTitleView } from "./subagent-title.tsx";
import { SubagentsBarView } from "./subagents-bar.tsx";

export default defineFacet((_host, self) => {
	pluginTitle(self, { plugin: subagentsPlugin.name, title: messages.message("plugin"), icon: SmartToyIcon });
	thingPage(self, SubagentToolsKind, {
		title: messages.message("kindTitle"),
		icon: SmartToyIcon,
		views: [],
		configuration: true,
		hiddenLine: messages.message("hiddenLine"),
	});
	self.contribute(Components, [
		componentOf(SubagentsBar, SubagentsBarView),
		componentOf(SubagentTitle, SubagentTitleView),
	]);
	toolCard(self, SUBAGENT_TOOL, subagentCard);
	self.contribute(Translations, messages.translations);
});
