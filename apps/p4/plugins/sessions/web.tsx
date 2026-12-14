// The sessions plugin's web facet (target §5, §8, §20).
// The session kind has no make form here: a new session starts on the coding app's start screen.

import { agentTool, defineFacet, Translations } from "@earendil-works/p4/v1";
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
import { type CardCall, type Label, toolCard } from "@earendil-works/p4/v1/web/transcript";
import { AgentKind, SessionDefaultsKind, SessionWorkspace } from "./contract.ts";
import { FirstLogin, LocationPicker, SessionLocation, SessionMark } from "./contract.web.ts";
import { DEFAULTS, DefaultsMake, DefaultsSettings } from "./defaults-form.tsx";
import { FirstLogin as FirstLoginView } from "./first-login.tsx";
import { followFolder } from "./follow-folder.ts";
import { LocationPickerView } from "./location-picker.tsx";
import { messages } from "./messages.ts";
import { sessionsPlugin } from "./plugin.ts";
import { SessionLocationView } from "./session-location.tsx";
import { SessionMarkView } from "./session-mark.tsx";

export default defineFacet((_host, self) => {
	pluginTitle(self, { plugin: sessionsPlugin.name, title: messages.message("plugin"), icon: ChatBubbleIcon });
	thingPage(self, AgentKind, {
		title: messages.message("agentTitle"),
		icon: SmartToyIcon,
		views: [],
		configuration: true,
	});
	thingPage(self, SessionDefaultsKind, {
		title: messages.message("defaultsTitle"),
		icon: SettingsIcon,
		views: [],
		configuration: true,
		make: { component: DefaultsMake },
		settings: { component: DefaultsSettings, read: DEFAULTS },
		hiddenLine: messages.message("defaultsHidden"),
	});
	workspacePage(self, SessionWorkspace, {
		title: messages.message("sessionTitle"),
		icon: ChatBubbleIcon,
		fixedLine: messages.message("fixedLine"),
		// Coding tools, instructions, a model provider work in a session too, but belong on the places above it.
		configuration: "folded",
	});
	self.contribute(Components, [
		componentOf(SessionMark, SessionMarkView),
		componentOf(FirstLogin, FirstLoginView),
		componentOf(LocationPicker, LocationPickerView),
		componentOf(SessionLocation, SessionLocationView),
	]);
	moveOption(self, followFolder);
	// The agents' edit of their session: a move says the folder, any other edit what it changed.
	toolCard(self, agentTool(SessionWorkspace.name, "edit"), {
		describe: (call) => editLabel(call),
		summary: (count) => ({ message: messages.message("cardEditedTimes", count), count }),
	});
	self.contribute(Translations, messages.translations);
});

/** The edit's card label: a move's folder, else the fields it changes. */
function editLabel(call: CardCall): Label {
	const done = call.status === "done";
	// A model's arguments: a trust boundary.
	const args = call.args.kind === "object" ? call.args.value : {};
	const location = args.location;
	const folder =
		typeof location === "object" && location !== null && !Array.isArray(location) ? location.folder : null;
	if (typeof folder === "string")
		return { kind: "file", verb: messages.message(done ? "cardMoved" : "cardMoving"), object: folder };
	return {
		kind: "edit",
		verb: messages.message(done ? "cardEdited" : "cardEditing"),
		object: Object.keys(args).join(", "),
	};
}
