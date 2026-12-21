// The agent to agent plugin on the page: its kind's page (`switchesPage`: its switches in Settings, and a session's
// inbox after them, `inbox-setting.tsx`), the note on Share where people would talk to a network's sessions
// (`network-note.tsx`, through the things plugin's `ShareParts`), the tools' steps (`cards.ts`) and its texts.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { CheckRow, ForumIcon } from "@earendil-works/pi-roam/v1/web";
import { switchesPage } from "@earendil-works/pi-roam/v1/web/harness";
import { ShareParts } from "@earendil-works/pi-roam/v1/web/things";
import { a2aCards } from "./cards.ts";
import { A2A_SWITCHES, MessagesKind } from "./contract.ts";
import { InboxSetting } from "./inbox-setting.tsx";
import { messages } from "./messages.ts";
import { NetworkNote } from "./network-note.tsx";
import { agentToAgentPlugin } from "./plugin.ts";

export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	switchesPage(self, MessagesKind, {
		makeRow: CheckRow,
		title: messages.message("kindTitle"),
		icon: ForumIcon,
		switches: A2A_SWITCHES,
		note: messages.message("toolsNote"),
		hiddenLine: messages.message("hiddenLine"),
		labels: {
			send: { label: messages.message("toolSend"), line: messages.message("toolSendLine") },
			answer: { label: messages.message("toolAnswer") },
			stop: { label: messages.message("toolStop") },
			list: { label: messages.message("toolList") },
		},
		more: InboxSetting,
	});
	self.contribute(ShareParts, [
		{ slot: "share", part: agentToAgentPlugin.id("network"), order: 10, component: NetworkNote },
		{ slot: "invite", part: agentToAgentPlugin.id("network-invite"), order: 10, component: NetworkNote },
	]);
	a2aCards(self);
});
