// The canvas plugin's web facet: the board kind's page entry (its title and icon, its one view), its boards as
// mentions (`@` in a composer), the board view's commands, a person's board sent to the agent and the agents' tools'
// cards in the transcript, a board recommended in a session, and its texts.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { CheckRow, command, EditIcon, Recommended, thingPage } from "@earendil-works/pi-roam/v1/web";
import { switchesPage } from "@earendil-works/pi-roam/v1/web/harness";
import { thingMention } from "@earendil-works/pi-roam/v1/web/mentions";
import { entryRenderer } from "@earendil-works/pi-roam/v1/web/transcript";
import { BOARD_READ, BoardScreen } from "./board-view.tsx";
import { BOARD_COMMANDS } from "./commands.ts";
import { BOARD_SWITCHES, BoardKind, BoardToolsKind, BoardView, CanvasSend } from "./contract.ts";
import { messages } from "./messages.ts";
import { CanvasSendBody } from "./send.tsx";
import { boardToolCards } from "./tool-cards.tsx";

export default defineFacet((_host, self) => {
	thingPage(self, BoardKind, {
		title: messages.message("kindTitle"),
		icon: EditIcon,
		views: [
			{
				id: BoardView,
				title: messages.message("view"),
				area: "main",
				component: BoardScreen,
				read: BOARD_READ,
				// Drawing it again loads the board anew and drops the view's pan and zoom: another tab shown keeps it.
				keepMounted: true,
			},
		],
	});
	thingMention(self, BoardKind, { title: messages.message("kindTitle"), icon: EditIcon });
	for (const each of BOARD_COMMANDS) command(self, each);
	entryRenderer(self, CanvasSend, CanvasSendBody);
	boardToolCards(self);
	// A session offers a board among what it makes ("+ New").
	self.contribute(Recommended, [{ place: SessionWorkspace, kinds: [BoardKind] }]);
	self.contribute(Translations, messages.translations);
	switchesPage(self, BoardToolsKind, {
		makeRow: CheckRow,
		title: messages.message("toolsTitle"),
		icon: EditIcon,
		switches: BOARD_SWITCHES,
		note: messages.message("toolsNote"),
		hiddenLine: messages.message("toolsHidden"),
		labels: {
			view: { label: messages.message("toolView"), line: messages.message("toolViewLine") },
			read: { label: messages.message("toolRead") },
			draw: { label: messages.message("toolDraw") },
			change: { label: messages.message("toolChange") },
			erase: { label: messages.message("toolErase"), line: messages.message("toolEraseLine") },
			make: { label: messages.message("toolMake") },
		},
	});
});
