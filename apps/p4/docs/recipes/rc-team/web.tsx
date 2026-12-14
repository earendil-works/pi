// The team plugin on the page: the team workspace kind's look and board, the hub app (which hubs open with) with its
// piece, a badge view of persons, an overview on every workspace and a sessions view on Pi, the teams'
// home app, a chip in coding sessions' headers and its parts of the coding app's rail (`coding.tsx`), the message of the
// day with its Settings part (`motd-settings.tsx`); its texts.
import { defineFacet, Pi, Translations } from "@earendil-works/p4/v1";
import {
	appView,
	GroupIcon,
	moveOption,
	personView,
	pluginTitle,
	thingPage,
	workspacePage,
	workspaceView,
} from "@earendil-works/p4/v1/web";
import { CodingRailActions, CodingRailRows, CodingRailSections } from "@earendil-works/p4/v1/web/coding";
import { SessionParts } from "@earendil-works/p4/v1/web/transcript";
import { Badge } from "./badge.tsx";
import { OPEN_BOARD, TEAM_ROWS, TEAMS_SECTION } from "./coding.tsx";
import {
	BadgeView,
	BoardView,
	Hub,
	HubApp,
	MotdKind,
	OverviewView,
	SessionsView,
	Team,
	TeamsHomeApp,
} from "./contract.ts";
import { HubAppView } from "./hub-app.tsx";
import { hubRoute } from "./hub-route.ts";
import { messages } from "./messages.ts";
import { MOTD_READ, MotdSettings } from "./motd-settings.tsx";
import { opensOnBoard } from "./move-board.ts";
import { CHILDREN, Overview, TeamsHome } from "./overview.tsx";
import { teamPlugin } from "./plugin.ts";
import { SessionChip } from "./session-chip.tsx";
import { Sessions } from "./sessions.tsx";
import { TeamBoard } from "./team-board.tsx";

export default defineFacet((_host, self) => {
	pluginTitle(self, { plugin: teamPlugin.name, title: messages.message("plugin"), icon: GroupIcon });
	workspacePage(self, Team, {
		title: messages.message("team"),
		icon: GroupIcon,
		views: [{ id: BoardView, title: messages.message("board"), component: TeamBoard }],
	});
	workspacePage(self, Hub, { title: messages.message("hub"), icon: GroupIcon });
	appView(self, {
		id: HubApp,
		title: messages.message("hub"),
		icon: GroupIcon,
		component: HubAppView,
		route: hubRoute,
	});
	personView(self, { id: BadgeView, title: messages.message("badge"), component: Badge });
	workspaceView(self, { id: OverviewView, title: messages.message("overview"), component: Overview, read: CHILDREN });
	workspaceView(self, {
		id: SessionsView,
		title: messages.message("sessions"),
		component: Sessions,
		kinds: [Pi],
	});
	appView(self, { id: TeamsHomeApp, title: messages.message("home"), icon: GroupIcon, component: TeamsHome });
	self.contribute(SessionParts, [{ slot: "header", part: teamPlugin.id("chip"), component: SessionChip }]);
	self.contribute(CodingRailSections, [TEAMS_SECTION]);
	self.contribute(CodingRailRows, [TEAM_ROWS]);
	self.contribute(CodingRailActions, [OPEN_BOARD]);
	moveOption(self, opensOnBoard);
	thingPage(self, MotdKind, {
		title: messages.message("motd"),
		icon: GroupIcon,
		views: [], // no view of its own: its face's Settings part shows the text
		settings: { component: MotdSettings, read: MOTD_READ },
	});
	self.contribute(Translations, messages.translations);
});
