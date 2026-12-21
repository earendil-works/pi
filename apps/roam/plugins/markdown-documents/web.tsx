// The documents plugin's web facet: the kind's page entry (its title and icon, its one view), its documents as mentions
// (`@` in a composer), a person's comments in the transcript, the plugin's heading in the add dialog, and its texts.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { DraftIcon, thingPage } from "@earendil-works/pi-roam/v1/web";
import { thingMention } from "@earendil-works/pi-roam/v1/web/mentions";
import { entryRenderer } from "@earendil-works/pi-roam/v1/web/transcript";
import { DocumentComments, DocumentKind, DocumentView } from "./contract.ts";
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
	thingMention(self, DocumentKind, { title: messages.message("kindTitle"), icon: DraftIcon });
	entryRenderer(self, DocumentComments, DocumentCommentsBody);
	self.contribute(Translations, messages.translations);
});
