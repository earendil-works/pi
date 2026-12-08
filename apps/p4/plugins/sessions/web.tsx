// The sessions plugin's web facet (target §5, §8, §20): the agent thing's page entry (its title and icon), the session
// defaults' (title, icon, their form as the make step and the Settings part: `defaults-form.tsx`), the session workspace
// kind's title, icon, make form (`session-make.tsx`) and the line its agent thing's Settings shows (`fixedLine`: why it
// can't be removed or moved), its line in a move's dialog (a moved session works in its new place's folder:
// `follow-folder.ts`), the plugin's heading in the add dialog, the components of a session row's status mark, of the
// first-login ask, of a new session's location picker and of where a session runs (their tokens, and `markOf`, are
// `contract.web.ts`'s, `/v1/web`), the coding app's Model and folder settings section (`DefaultsSummary` its line),
// what "+ New" recommends in a plain workspace (a session), and its texts.

import { defineFacet, Plain, Translations } from "@earendil-works/p4/v1";
import {
	ChatBubbleIcon,
	CodingSettings,
	Components,
	componentOf,
	moveOption,
	pluginTitle,
	Recommended,
	SettingsIcon,
	SmartToyIcon,
	thingPage,
	workspacePage,
} from "@earendil-works/p4/v1/web";
import { AgentKind, SessionDefaultsKind, SessionWorkspace } from "./contract.ts";
import { FirstLogin, SessionLocation, SessionMark, StartLocationPicker } from "./contract.web.ts";
import { DefaultsMake, DefaultsSettings } from "./defaults-form.tsx";
import { DefaultsSummary } from "./defaults-summary.tsx";
import { FirstLogin as FirstLoginView } from "./first-login.tsx";
import { followFolder } from "./follow-folder.ts";
import { messages } from "./messages.ts";
import { sessionsPlugin } from "./plugin.ts";
import { SessionLocationView } from "./session-location.tsx";
import { SessionMake } from "./session-make.tsx";
import { SessionMarkView } from "./session-mark.tsx";
import { StartLocationPickerView } from "./start-location-picker.tsx";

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
		Make: SessionMake,
	});
	self.contribute(Components, [
		componentOf(SessionMark, SessionMarkView),
		componentOf(FirstLogin, FirstLoginView),
		componentOf(StartLocationPicker, StartLocationPickerView),
		componentOf(SessionLocation, SessionLocationView),
	]);
	moveOption(self, followFolder);
	// The coding app's settings: what new sessions at a place start with, at every level.
	self.contribute(CodingSettings, [
		{
			id: sessionsPlugin.id("defaults"),
			title: messages.message("modelAndFolder"),
			description: messages.message("modelAndFolderLine"),
			order: 10,
			levels: ["root", "place", "session"],
			type: "kind",
			kind: SessionDefaultsKind,
			Summary: DefaultsSummary,
		},
	]);
	// A Pi session, first in a plain workspace.
	self.contribute(Recommended, [{ place: Plain, kinds: [SessionWorkspace] }]);
	self.contribute(Translations, messages.translations);
});
