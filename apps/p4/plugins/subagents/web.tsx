// The subagents plugin's web facet: the subagent tools' look, its texts and the page's subagents (target §9): the
// summary and its list, a subagent's breadcrumb, its tab in a session's area, the conversation commands.

import { defineFacet, Translations } from "@earendil-works/p4/v1";
import { Components, componentOf, pluginTitle, SmartToyIcon, thingPage } from "@earendil-works/p4/v1/web";
import { SessionParts, sidePart, toolCard } from "@earendil-works/p4/v1/web/transcript";
import { subagentCard } from "./card.tsx";
import { SubagentToolsKind } from "./contract.ts";
import { ConversationCommands, SubagentPane, SubagentsBar, SubagentTitle } from "./contract.web.ts";
import { ConversationCommandsView, conversationCommands } from "./conversation-commands.tsx";
import { messages } from "./messages.ts";
import { SUBAGENT_TOOL } from "./names.ts";
import { subagentsPlugin } from "./plugin.ts";
import { SubagentPaneView, SubagentTabName, subagentRoute } from "./subagent-pane.tsx";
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
		componentOf(ConversationCommands, ConversationCommandsView),
	]);
	// A subagent's tab beside the conversation an area shows: opened by the summary's list, a call's chip and a report's
	// sender line (the host's opener `beside`), never from the "+" menus; a tab per subagent.
	self.contribute(SessionParts, [
		sidePart({
			token: SubagentPane,
			title: messages.message("tabTitle"),
			icon: SmartToyIcon,
			component: SubagentPaneView,
			route: subagentRoute,
			opens: "open",
			tabs: "each",
			tabName: SubagentTabName,
		}),
	]);
	conversationCommands(self);
	toolCard(self, SUBAGENT_TOOL, subagentCard);
	self.contribute(Translations, messages.translations);
});
