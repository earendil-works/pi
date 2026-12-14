// The HTML pages plugin's web facet: the kind's page entry (its title and icon, its one view with its piece of the
// address), its pages as mentions (`@` in a composer), the tools' cards in the transcript (the version a call wrote,
// inline), the plugin's heading in the add dialog, and its texts.

import { defineFacet, Translations } from "@earendil-works/p4/v1";
import { CodeIcon, pluginTitle, thingPage } from "@earendil-works/p4/v1/web";
import { thingMention } from "@earendil-works/p4/v1/web/mentions";
import { toolCard } from "@earendil-works/p4/v1/web/transcript";
import { HtmlPagesKind, PageView } from "./contract.ts";
import { messages } from "./messages.ts";
import { EDIT_TOOL, MAKE_CARD, MAKE_TOOL, WRITE_CARD, WRITE_TOOL } from "./page-card.tsx";
import { PageRoute } from "./page-route.ts";
import { PAGE_READ, PageScreen } from "./page-view.tsx";
import { htmlPagesPlugin } from "./plugin.ts";

export default defineFacet((_host, self) => {
	pluginTitle(self, { plugin: htmlPagesPlugin.name, title: messages.message("plugin"), icon: CodeIcon });
	thingPage(self, HtmlPagesKind, {
		title: messages.message("kindTitle"),
		icon: CodeIcon,
		views: [
			{
				id: PageView,
				title: messages.message("view"),
				area: "main",
				component: PageScreen,
				read: PAGE_READ,
				route: PageRoute,
			},
		],
	});
	thingMention(self, HtmlPagesKind, { title: messages.message("kindTitle"), icon: CodeIcon });
	toolCard(self, MAKE_TOOL, MAKE_CARD);
	toolCard(self, WRITE_TOOL, WRITE_CARD);
	toolCard(self, EDIT_TOOL, WRITE_CARD);
	self.contribute(Translations, messages.translations);
});
