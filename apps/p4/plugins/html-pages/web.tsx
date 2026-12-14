// The HTML pages plugin's web facet.

import { defineFacet, Translations } from "@earendil-works/p4/v1";
import { CodeIcon, pluginTitle, thingPage } from "@earendil-works/p4/v1/web";
import { thingMention } from "@earendil-works/p4/v1/web/mentions";
import { HtmlPagesKind, PageView } from "./contract.ts";
import { messages } from "./messages.ts";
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
	self.contribute(Translations, messages.translations);
});
