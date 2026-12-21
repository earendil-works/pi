// The bash approvals plugin on the page: the rules kind's title, icon and Settings part (no view of its own: a place's
// Settings shows it), the approval request's form (a yes or no, the default form for an answer of one boolean), and
// its texts.
import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { requestForm, TerminalIcon, thingPage } from "@earendil-works/pi-roam/v1/web";
import { BashApproval, RulesKind } from "./contract.ts";
import { messages } from "./messages.ts";
import { RulesSettings, SETTINGS_READ } from "./rules-settings.tsx";

export default defineFacet((_host, self) => {
	thingPage(self, RulesKind, {
		title: messages.message("kindTitle"),
		icon: TerminalIcon,
		views: [],
		configuration: true,
		settings: { component: RulesSettings, read: SETTINGS_READ },
	});
	requestForm(self, BashApproval);
	self.contribute(Translations, messages.translations);
});
