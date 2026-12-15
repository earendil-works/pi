// The documents plugin's web facet: the kind's page entry (its title and icon, its one view), its documents as mentions
// (`@` in a composer), the plugin's heading in the add dialog, and its texts.

import { defineFacet, Translations } from "@earendil-works/p4/v1";
import { DraftIcon, pluginTitle, thingPage } from "@earendil-works/p4/v1/web";
import { thingMention } from "@earendil-works/p4/v1/web/mentions";
import { DocumentKind, DocumentView } from "./contract.ts";
import { DocumentRoute } from "./document-route.ts";
import { DOCUMENT_READ, DocumentScreen } from "./document-view.tsx";
import { messages } from "./messages.ts";
import { documentsPlugin } from "./plugin.ts";

export default defineFacet((_host, self) => {
	pluginTitle(self, { plugin: documentsPlugin.name, title: messages.message("plugin"), icon: DraftIcon });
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
				route: DocumentRoute,
			},
		],
	});
	thingMention(self, DocumentKind, { title: messages.message("kindTitle"), icon: DraftIcon });
	self.contribute(Translations, messages.translations);
});
