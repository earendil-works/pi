// The HTML widgets plugin's web facet.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { CheckRow, CodeIcon, thingPage } from "@earendil-works/pi-roam/v1/web";
import { switchesPage } from "@earendil-works/pi-roam/v1/web/harness";
import { thingMention } from "@earendil-works/pi-roam/v1/web/mentions";
import { entryRenderer } from "@earendil-works/pi-roam/v1/web/transcript";
import { WIDGET_SWITCHES, WidgetKind, WidgetSend, WidgetToolsKind, WidgetView } from "./contract.ts";
import { messages } from "./messages.ts";
import { WidgetSendBody } from "./send-row.tsx";
import { WidgetMake } from "./widget-make.tsx";
import { WidgetRoute } from "./widget-route.ts";
import { WIDGET_READ, WidgetScreen } from "./widget-view.tsx";

export default defineFacet((_host, self) => {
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
	switchesPage(self, WidgetToolsKind, {
		makeRow: CheckRow,
		title: messages.message("toolsTitle"),
		icon: CodeIcon,
		switches: WIDGET_SWITCHES,
		note: messages.message("toolsNote"),
		hiddenLine: messages.message("toolsHidden"),
		labels: {
			read: { label: messages.message("toolRead") },
			write: { label: messages.message("toolWrite"), line: messages.message("toolWriteLine") },
			edit: { label: messages.message("toolEdit"), line: messages.message("toolEditLine") },
			state: { label: messages.message("toolState"), line: messages.message("toolStateLine") },
			change_state: { label: messages.message("toolChangeState") },
			errors: { label: messages.message("toolErrors") },
			frames: { label: messages.message("toolFrames") },
			run: { label: messages.message("toolRun"), line: messages.message("toolRunLine") },
			make: { label: messages.message("toolMake") },
		},
	});
});
