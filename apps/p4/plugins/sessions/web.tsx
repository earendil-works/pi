// The sessions plugin's web facet (target §5, §8, §20): the agent thing's page entry (its title and icon), the session
// defaults' (title, icon, their form as the make step and the Settings part: `defaults-form.tsx`), both configuration,
// the session workspace kind's title, icon (a new one starts on the coding app's start screen: no make form here), the
// line its agent thing's Settings shows (`fixedLine`: why it can't be removed or moved) and its "+ New" folding
// configuration kinds (`configuration`), its line in a move's dialog (a moved session works in its new place's folder:
// `follow-folder.ts`), the card of the agents' edit of their session, the plugin's heading in the add dialog, the
// components of a session row's status mark, of the first-login ask, of the folder picker with the start screen's pill
// over it and of where a session runs (their tokens, and `markOf`, are `contract.web.ts`'s, `/v1/web`), and its texts.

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
import { FirstLogin, LocationPicker, SessionLocation, SessionMark, StartLocationPicker } from "./contract.web.ts";
import { DEFAULTS, DefaultsMake, DefaultsSettings } from "./defaults-form.tsx";
import { FirstLogin as FirstLoginView } from "./first-login.tsx";
import { followFolder } from "./follow-folder.ts";
import { LocationPickerView, StartLocationPill } from "./location-picker.tsx";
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
		componentOf(StartLocationPicker, StartLocationPill),
		componentOf(SessionLocation, SessionLocationView),
	]);
	moveOption(self, followFolder);
	// The agents' edit of their session: a move says the folder, any other edit what it changed.
	toolCard(self, agentTool(SessionWorkspace.name, "edit"), {
		describe: (call) => ({ label: editLabel(call) }),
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
