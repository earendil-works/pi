// The debug plugin's web facet: the Session Info pane, offered in each session area's "+" menu while the plugin is on.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { InfoIcon } from "@earendil-works/pi-roam/v1/web";
import { SessionParts, sidePart } from "@earendil-works/pi-roam/v1/web/transcript";
import { SessionInfoPane } from "./contract.web.ts";
import { SessionInfoPane as SessionInfoPaneView } from "./info-pane.tsx";
import { infoRoute } from "./info-route.ts";
import { messages } from "./messages.ts";

export default defineFacet((_host, self) => {
	self.contribute(SessionParts, [
		sidePart({
			token: SessionInfoPane,
			title: messages.message("title"),
			icon: InfoIcon,
			component: SessionInfoPaneView,
			route: infoRoute,
		}),
	]);
	self.contribute(Translations, messages.translations);
});
