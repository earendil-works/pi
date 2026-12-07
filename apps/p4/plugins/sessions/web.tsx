// The sessions plugin's web facet (target §5, §8, §20): the agent thing's page entry (its title and icon), the session
// defaults' (title, icon, their form as the make step and the Settings part: `defaults-form.tsx`), the session workspace
// kind's title, icon and the line its agent thing's Settings shows (`fixedLine`: why it can't be removed, moved or
// linked elsewhere), its line in a move's dialog (a moved session works in its new place's folder: `follow-folder.ts`),
// the plugin's heading in the add dialog, a session row's status mark's component (its token and `markOf` are
// `contract.web.ts`'s, `/v1/web`), and its texts.

import { defineFacet, Translations } from "@earendil-works/p4/v1";
import {
	ChatBubbleIcon,
	Components,
	componentOf,
	moveOption,
	pluginTitle,
	SettingsIcon,
	SmartToyIcon,
	thingPage,
	workspacePage,
} from "@earendil-works/p4/v1/web";
import { AgentKind, SessionDefaultsKind, SessionWorkspace } from "./contract.ts";
import { SessionMark } from "./contract.web.ts";
import { DefaultsMake, DefaultsSettings } from "./defaults-form.tsx";
import { followFolder } from "./follow-folder.ts";
import { messages } from "./messages.ts";
import { sessionsPlugin } from "./plugin.ts";
import { SessionMarkView } from "./session-mark.tsx";

export default defineFacet((_host, self) => {
	pluginTitle(self, { plugin: sessionsPlugin.name, title: messages.message("plugin"), Icon: ChatBubbleIcon });
	thingPage(self, AgentKind, { title: messages.message("agentTitle"), Icon: SmartToyIcon, views: [] });
	thingPage(self, SessionDefaultsKind, {
		title: messages.message("defaultsTitle"),
		Icon: SettingsIcon,
		views: [],
		Make: DefaultsMake,
		Settings: DefaultsSettings,
	});
	workspacePage(self, SessionWorkspace, {
		title: messages.message("sessionTitle"),
		Icon: ChatBubbleIcon,
		fixedLine: messages.message("fixedLine"),
	});
	self.contribute(Components, [componentOf(SessionMark, SessionMarkView)]);
	moveOption(self, followFolder);
	self.contribute(Translations, messages.translations);
});
