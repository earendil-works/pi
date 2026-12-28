// The subagents plugin's web facet: the subagent tools' look, Settings part and make step, its texts and the page's
// subagents (target §9): the summary and its list, a subagent's tab in a session's area, the conversation commands.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { Components, componentOf, SmartToyIcon, thingPage } from "@earendil-works/pi-roam/v1/web";
import { RunLine, SessionParts, sidePart, toolCard } from "@earendil-works/pi-roam/v1/web/transcript";
import { subagentCard } from "./card.tsx";
import { SubagentToolsKind } from "./contract.ts";
import { ConversationCommands, SubagentPane, SubagentsBar } from "./contract.web.ts";
import { ConversationCommandsView, conversationCommands } from "./conversation-commands.tsx";
import { messages } from "./messages.ts";
import { SUBAGENT_ACTIONS, subagentTool } from "./names.ts";
import { SubagentRunLine } from "./run-line.tsx";
import { SubagentPaneView, SubagentTabName, subagentRoute } from "./subagent-pane.tsx";
import { SubagentsBarView } from "./subagents-bar.tsx";
import { SubagentToolsMake, SubagentToolsSettings } from "./switch.tsx";

export default defineFacet((_host, self) => {
	thingPage(self, SubagentToolsKind, {
		title: messages.message("kindTitle"),
		icon: SmartToyIcon,
		views: [],
		configuration: true,
		make: { component: SubagentToolsMake },
		settings: { component: SubagentToolsSettings },
		hiddenLine: messages.message("hiddenLine"),
	});
	self.contribute(Components, [
		componentOf(SubagentsBar, SubagentsBarView),
		componentOf(ConversationCommands, ConversationCommandsView),
		componentOf(RunLine, SubagentRunLine, { replaces: true }),
	]);
	// A subagent's tab beside the conversation an area shows: opened by the summary's list, a call's chip, a report's
	// sender line and the command menu (the host's `useOpenConversation`), never from the "+" menus; a tab per subagent.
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
	for (const action of SUBAGENT_ACTIONS) toolCard(self, subagentTool(action), subagentCard);
	self.contribute(Translations, messages.translations);
});
