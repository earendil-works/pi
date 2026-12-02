// The sessions plugin's web facet (target §5, §8): the agent thing's and the session defaults' page entries (titles and
// icons; their Settings are the generic view), the session workspace kind's title, icon and the line its agent thing's
// Settings shows (`fixedLine`: why it can't be removed, moved or linked elsewhere), the plugin's heading in the add
// dialog, and its texts.

import { defineFacet, Translations } from "@earendil-works/p4/v1";
import {
	ChatBubbleIcon,
	pluginTitle,
	SettingsIcon,
	SmartToyIcon,
	thingPage,
	workspacePage,
} from "@earendil-works/p4/v1/web";
import { AgentKind, SessionDefaultsKind, SessionWorkspace } from "./contract.ts";
import { messages } from "./messages.ts";

export default defineFacet((_host, self) => {
	pluginTitle(self, { title: messages.message("plugin"), Icon: ChatBubbleIcon });
	thingPage(self, AgentKind, { title: messages.message("agentTitle"), Icon: SmartToyIcon, views: [] });
	thingPage(self, SessionDefaultsKind, { title: messages.message("defaultsTitle"), Icon: SettingsIcon, views: [] });
	workspacePage(self, SessionWorkspace, {
		title: messages.message("sessionTitle"),
		Icon: ChatBubbleIcon,
		fixedLine: messages.message("fixedLine"),
	});
	self.contribute(Translations, messages.translations);
});
