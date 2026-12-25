// The documents plugin's web facet: the kind's page entry (its title and icon, its one view), its documents as mentions
// (`@` in a composer), a person's comments in the transcript, the document tools' page (`switchesPage`: their switches in
// Settings), and its texts.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { CheckRow, DraftIcon, thingPage } from "@earendil-works/pi-roam/v1/web";
import { switchesPage } from "@earendil-works/pi-roam/v1/web/harness";
import { thingMention } from "@earendil-works/pi-roam/v1/web/mentions";
import { entryRenderer } from "@earendil-works/pi-roam/v1/web/transcript";
import { DOCUMENT_SWITCHES, DocumentComments, DocumentKind, DocumentToolsKind, DocumentView } from "./contract.ts";
import { DOCUMENT_READ, DocumentScreen } from "./document-view.tsx";
import { messages } from "./messages.ts";
import { DocumentCommentsBody } from "./send-row.tsx";

export default defineFacet((_host, self) => {
	thingPage(self, DocumentKind, {
		title: messages.message("kindTitle"),
		icon: DraftIcon,
		views: [
			{
				id: DocumentView,
				title: messages.message("view"),
				area: "main",
				component: DocumentScreen,
				read: DOCUMENT_READ,
				// Drawing it again drops the scroll and an edit's place: another tab shown keeps it.
				keepMounted: true,
			},
		],
	});
	switchesPage(self, DocumentToolsKind, {
		makeRow: CheckRow,
		title: messages.message("toolsTitle"),
		icon: DraftIcon,
		switches: DOCUMENT_SWITCHES,
		note: messages.message("toolsNote"),
		hiddenLine: messages.message("toolsHidden"),
		labels: {
			read: { label: messages.message("toolRead") },
			write: { label: messages.message("toolWrite"), line: messages.message("toolWriteLine") },
			edit: { label: messages.message("toolEdit"), line: messages.message("toolEditLine") },
			make: { label: messages.message("toolMake") },
		},
	});
	thingMention(self, DocumentKind, { title: messages.message("kindTitle"), icon: DraftIcon });
	entryRenderer(self, DocumentComments, DocumentCommentsBody);
	self.contribute(Translations, messages.translations);
});
