// The sessions plugin's web facet (target §5, §8, §20).
// The session kind has no make form here: a new session starts on the coding app's start screen.

import { agentTool, defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import {
	ChatBubbleIcon,
	CheckRow,
	Components,
	componentOf,
	moveOption,
	pageHold,
	SettingsIcon,
	SmartToyIcon,
	thingPage,
	workspacePage,
} from "@earendil-works/pi-roam/v1/web";
import { switchesPage } from "@earendil-works/pi-roam/v1/web/harness";
import { type CardCall, type Label, toolCard } from "@earendil-works/pi-roam/v1/web/transcript";
import { LocationCommandView, LocationPageView, locationCommand } from "./change-location.tsx";
import { AgentKind, SESSION_SWITCHES, SessionDefaultsKind, SessionToolsKind, SessionWorkspace } from "./contract.ts";
import {
	ConversationPicker,
	FirstLogin,
	LocationCommand,
	LocationPage,
	LocationPicker,
	MakeDefaultCommand,
	PlaceDefaultsCommands,
	PlacePage,
	SessionLocation,
	SessionMark,
	SessionPlaceCommands,
	TimeAgo,
} from "./contract.web.ts";
import { ConversationPickerView } from "./conversation-picker.tsx";
import { DefaultsCommandsView, defaultsCommands, MakeDefaultCommandView } from "./defaults-commands.tsx";
import { DEFAULTS, DefaultsMake, DefaultsSettings } from "./defaults-form.tsx";
import { FirstLogin as FirstLoginView } from "./first-login.tsx";
import { followFolder } from "./follow-folder.ts";
import { LocationPickerView } from "./location-picker.tsx";
import { messages } from "./messages.ts";
import { MoveDialogHold } from "./move-session.tsx";
import { PlaceCommandsHold, PlacePageView } from "./place-pages.tsx";
import { SessionCommandsHold, SessionPlaceCommandsView, sessionCommands } from "./session-commands.tsx";
import { SessionLocationView } from "./session-location.tsx";
import { SessionMarkView } from "./session-mark.tsx";
import { sessionMentionPage } from "./session-mention-web.ts";
import { TimeAgoView } from "./time-ago.tsx";

export default defineFacet((_host, self) => {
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
		componentOf(TimeAgo, TimeAgoView),
		componentOf(ConversationPicker, ConversationPickerView),
		componentOf(FirstLogin, FirstLoginView),
		componentOf(LocationPicker, LocationPickerView),
		componentOf(SessionLocation, SessionLocationView),
		componentOf(SessionPlaceCommands, SessionPlaceCommandsView),
		componentOf(PlacePage, PlacePageView),
		componentOf(MakeDefaultCommand, MakeDefaultCommandView),
		componentOf(LocationCommand, LocationCommandView),
		componentOf(LocationPage, LocationPageView),
		componentOf(PlaceDefaultsCommands, DefaultsCommandsView),
	]);
	moveOption(self, followFolder);
	sessionCommands(self);
	defaultsCommands(self);
	locationCommand(self);
	sessionMentionPage(self);
	pageHold(self, SessionCommandsHold);
	pageHold(self, PlaceCommandsHold);
	pageHold(self, MoveDialogHold);
	// The agents' edit of their session: a move says the folder, any other edit what it changed.
	toolCard(self, agentTool(SessionWorkspace.name, "configure"), {
		describe: (call) => editLabel(call),
		summary: (count, place) => ({ message: messages.message("cardEditedTimes", count, place), count }),
	});
	self.contribute(Translations, messages.translations);
	switchesPage(self, SessionToolsKind, {
		makeRow: CheckRow,
		title: messages.message("sessionToolsTitle"),
		icon: ChatBubbleIcon,
		switches: SESSION_SWITCHES,
		note: messages.message("sessionToolsNote"),
		hiddenLine: messages.message("sessionToolsHidden"),
		labels: {
			config: { label: messages.message("sessionToolConfig") },
			configure: {
				label: messages.message("sessionToolConfigure"),
				line: messages.message("sessionToolConfigureLine"),
			},
			archive: { label: messages.message("sessionToolArchive"), line: messages.message("sessionToolArchiveLine") },
			make: { label: messages.message("sessionToolMake") },
		},
	});
});

/** The edit's card label: a move's folder, else the settings it changes, else (arguments kept cut) the session. */
function editLabel(call: CardCall): Label {
	const done = call.status === "done";
	// A model's arguments: a trust boundary.
	const args = call.args.kind === "object" ? call.args.value : {};
	const location = args.location;
	const folder =
		typeof location === "object" && location !== null && !Array.isArray(location) ? location.folder : null;
	if (typeof folder === "string")
		return { kind: "file", verb: messages.message(done ? "cardMoved" : "cardMoving", folder), object: folder };
	const settings = Object.keys(args);
	if (settings.length === 0)
		return { kind: "edit", verb: messages.message(done ? "cardEditedSession" : "cardEditingSession") };
	// The settings by the tool's own names (code, as its arguments spell them), so listed as code lists them.
	const named = settings.join(", ");
	return { kind: "edit", verb: messages.message(done ? "cardEdited" : "cardEditing", named), object: named };
}
