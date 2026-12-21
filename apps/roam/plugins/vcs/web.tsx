// The version control plugin's web facet: the Changes pane as a side entry of a session view (`SessionParts`), a
// person's sent review comments in the transcript, and the plugin's texts.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { CallSplitIcon, CheckRow } from "@earendil-works/pi-roam/v1/web";
import { switchesPage } from "@earendil-works/pi-roam/v1/web/harness";
import { entryRenderer, SessionParts, sidePart } from "@earendil-works/pi-roam/v1/web/transcript";
import { ChangesPane } from "./changes-pane.tsx";
import { changesRoute } from "./changes-route.ts";
import { REVIEW_SWITCHES, ReviewComments, ReviewToolsKind } from "./contract.ts";
import { ChangesPaneToken } from "./contract.web.ts";
import { messages } from "./messages.ts";
import { ReviewCommentsBody } from "./sent-row.tsx";

export default defineFacet((_host, self) => {
	self.contribute(SessionParts, [
		sidePart({
			token: ChangesPaneToken,
			title: messages.message("title"),
			icon: CallSplitIcon,
			component: ChangesPane,
			route: changesRoute,
			// Drawing it again reads the repository and the patches anew and drops the range, the layout, Viewed and the
			// scroll: kept mounted while another view shows.
			keepMounted: true,
		}),
	]);
	entryRenderer(self, ReviewComments, ReviewCommentsBody);
	self.contribute(Translations, messages.translations);
	switchesPage(self, ReviewToolsKind, {
		makeRow: CheckRow,
		title: messages.message("toolsTitle"),
		icon: CallSplitIcon,
		switches: REVIEW_SWITCHES,
		note: messages.message("toolsNote"),
		hiddenLine: messages.message("toolsHidden"),
		labels: {
			comments: { label: messages.message("toolComments") },
			comment: { label: messages.message("toolComment") },
			reply: { label: messages.message("toolReply") },
			resolve: { label: messages.message("toolResolve"), line: messages.message("toolResolveLine") },
		},
	});
});
