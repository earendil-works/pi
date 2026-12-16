// The canvas plugin's web facet: the board kind's page entry (its title and icon, its one view), its boards as
// mentions (`@` in a composer), the board view's commands, a person's board sent to the agent in the transcript, and its
// texts.

import { defineFacet, Translations } from "@earendil-works/p4/v1";
import { command, EditIcon, thingPage } from "@earendil-works/p4/v1/web";
import { thingMention } from "@earendil-works/p4/v1/web/mentions";
import { entryRenderer } from "@earendil-works/p4/v1/web/transcript";
import { BOARD_READ, BoardScreen } from "./board-view.tsx";
import { BOARD_COMMANDS } from "./commands.ts";
import { BoardKind, BoardView, CanvasSend } from "./contract.ts";
import { messages } from "./messages.ts";
import { CanvasSendBody } from "./send.tsx";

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
			},
		],
	});
	thingMention(self, BoardKind, { title: messages.message("kindTitle"), icon: EditIcon });
	for (const each of BOARD_COMMANDS) command(self, each);
	entryRenderer(self, CanvasSend, CanvasSendBody);
	self.contribute(Translations, messages.translations);
});
