// The team plugin on the page: the team workspace kind's look and board, the hub app on its root kind with its piece,
// a badge view of persons, an overview on every workspace and a sessions view on plain workspaces, the teams' global
// app (home), a chip in coding sessions' headers, the message of the day registered with no look of its own; its texts.
import { defineFacet, Plain, Translations } from "@earendil-works/p4/v1";
import {
	appView,
	CodingSessionParts,
	GroupIcon,
	moveOption,
	personView,
	pluginTitle,
	thingPage,
	workspacePage,
	workspaceView,
} from "@earendil-works/p4/v1/web";
import { Badge } from "./badge.tsx";
import { Hub, MotdKind, Team } from "./contract.ts";
import { HubApp } from "./hub-app.tsx";
import { hubRoute } from "./hub-route.ts";
import { messages } from "./messages.ts";
import { opensOnBoard } from "./move-board.ts";
import { Overview, TeamsHome } from "./overview.tsx";
import { teamPlugin } from "./plugin.ts";
import { SessionChip } from "./session-chip.tsx";
import { Sessions } from "./sessions.tsx";
import { TeamBoard } from "./team-board.tsx";

export default defineFacet((_host, self) => {
	pluginTitle(self, { plugin: teamPlugin.name, title: messages.message("plugin"), Icon: GroupIcon });
	workspacePage(self, Team, {
		title: messages.message("team"),
		Icon: GroupIcon,
		views: [{ view: teamPlugin.view("board"), title: messages.message("board"), View: TeamBoard }],
	});
	workspacePage(self, Hub, { title: messages.message("hub"), Icon: GroupIcon });
	appView(self, {
		app: teamPlugin.app("hub"),
		title: messages.message("hub"),
		Icon: GroupIcon,
		root: Hub,
		View: HubApp,
		route: hubRoute,
	});
	personView(self, { view: teamPlugin.view("badge"), title: messages.message("badge"), View: Badge });
	workspaceView(self, { view: teamPlugin.view("overview"), title: messages.message("overview"), View: Overview });
	workspaceView(self, {
		view: teamPlugin.view("sessions"),
		title: messages.message("sessions"),
		View: Sessions,
		kinds: [Plain],
	});
	appView(self, { app: teamPlugin.app("home"), title: messages.message("home"), Icon: GroupIcon, View: TeamsHome });
	self.contribute(CodingSessionParts, [{ slot: "header", part: teamPlugin.id("chip"), Item: SessionChip }]);
	moveOption(self, opensOnBoard);
	thingPage(self, MotdKind); // known to the page; the generic Settings shows it
	self.contribute(Translations, messages.translations);
});
