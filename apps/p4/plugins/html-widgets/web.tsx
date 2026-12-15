// The HTML widgets plugin's web facet.

import { defineFacet, Translations } from "@earendil-works/p4/v1";
import { CodeIcon, pluginTitle, thingPage } from "@earendil-works/p4/v1/web";
import { thingMention } from "@earendil-works/p4/v1/web/mentions";
import { entryRenderer } from "@earendil-works/p4/v1/web/transcript";
import { WidgetKind, WidgetSend, WidgetView } from "./contract.ts";
import { messages } from "./messages.ts";
import { htmlWidgetsPlugin } from "./plugin.ts";
import { WidgetSendBody } from "./send-row.tsx";
import { WidgetMake } from "./widget-make.tsx";
import { WidgetRoute } from "./widget-route.ts";
import { WIDGET_READ, WidgetScreen } from "./widget-view.tsx";

export default defineFacet((_host, self) => {
	pluginTitle(self, { plugin: htmlWidgetsPlugin.name, title: messages.message("plugin"), icon: CodeIcon });
	thingPage(self, WidgetKind, {
		title: messages.message("kindTitle"),
		icon: CodeIcon,
		make: { component: WidgetMake },
		views: [
			{
				id: WidgetView,
				title: messages.message("view"),
				area: "main",
				component: WidgetScreen,
				read: WIDGET_READ,
				route: WidgetRoute,
				// The widget's state lives only in its frame: another tab shown keeps it.
				keepMounted: true,
			},
		],
	});
	thingMention(self, WidgetKind, { title: messages.message("kindTitle"), icon: CodeIcon });
	entryRenderer(self, WidgetSend, WidgetSendBody);
	self.contribute(Translations, messages.translations);
});
