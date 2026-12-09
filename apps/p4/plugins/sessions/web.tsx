// The sessions plugin's web facet (target §5, §8, §20): the agent thing's page entry (its title and icon), the session
// defaults' (title, icon, their form as the make step and the Settings part: `defaults-form.tsx`), the session workspace
// kind's title, icon, make form (`session-make.tsx`) and the line its agent thing's Settings shows (`fixedLine`: why it
// can't be removed or moved), its line in a move's dialog (a moved session works in its new place's folder:
// `follow-folder.ts`), the plugin's heading in the add dialog, the components of a session row's status mark, of the
// first-login ask, of the folder picker with the start screen's pill over it and of where a session runs (their tokens,
// and `markOf`, are `contract.web.ts`'s, `/v1/web`), what "+ New" recommends in a plain workspace (a session), and its
// texts.

import { agentTool, defineFacet, Plain, Translations } from "@earendil-works/p4/v1";
import {
	ChatBubbleIcon,
	Components,
	componentOf,
	moveOption,
	pluginTitle,
	Recommended,
	SettingsIcon,
	SmartToyIcon,
	thingPage,
	toolCard,
	workspacePage,
} from "@earendil-works/p4/v1/web";
import { AgentKind, SessionDefaultsKind, SessionWorkspace } from "./contract.ts";
import { FirstLogin, LocationPicker, SessionLocation, SessionMark, StartLocationPicker } from "./contract.web.ts";
import { DefaultsMake, DefaultsSettings } from "./defaults-form.tsx";
import { FirstLogin as FirstLoginView } from "./first-login.tsx";
import { followFolder } from "./follow-folder.ts";
import { LocationPickerView, StartLocationPill } from "./location-picker.tsx";
import { messages } from "./messages.ts";
import { sessionsPlugin } from "./plugin.ts";
import { SessionLocationView } from "./session-location.tsx";
import { SessionMake } from "./session-make.tsx";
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
		hiddenLine: messages.message("defaultsHidden"),
	});
	workspacePage(self, SessionWorkspace, {
		title: messages.message("sessionTitle"),
		Icon: ChatBubbleIcon,
		fixedLine: messages.message("fixedLine"),
		Make: SessionMake,
		// The session's first message names it: the make step asks no name (target §9, "A session's name").
		namedLater: true,
	});
	self.contribute(Components, [
		componentOf(SessionMark, SessionMarkView),
		componentOf(FirstLogin, FirstLoginView),
		componentOf(LocationPicker, LocationPickerView),
		componentOf(StartLocationPicker, StartLocationPill),
		componentOf(SessionLocation, SessionLocationView),
	]);
	moveOption(self, followFolder);
	// The agents' move: where they'll work, from their next run.
	toolCard(self, agentTool(AgentKind.name, "move"), {
		describe: (call) => ({
			label: {
				kind: "file",
				verb: messages.message(call.status === "done" ? "cardMoved" : "cardMoving"),
				// A model's argument: a trust boundary.
				object:
					call.args.kind === "object" && typeof call.args.value.folder === "string"
						? call.args.value.folder
						: undefined,
			},
		}),
		summary: (count) => ({ message: messages.message("cardMovedTimes", count), count }),
	});
	// A Pi session, first in a plain workspace.
	self.contribute(Recommended, [{ place: Plain, kinds: [SessionWorkspace] }]);
	self.contribute(Translations, messages.translations);
});
