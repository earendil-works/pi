// The roam-tabs plugin's web facet: the Tabs app (global: sessions as tabs over every workspace below Pi), what `@`
// suggests from this plugin in every composer (`mentions.tsx`), configure_session's card, the setup kind's look and the
// plugin's texts.

import { defineFacet, Translations } from "@earendil-works/p4/v1";
import {
	appView,
	type CardCall,
	ForumIcon,
	MentionSources,
	pluginTitle,
	SettingsIcon,
	thingPage,
	toolCard,
} from "@earendil-works/p4/v1/web";
import { TABS_APP, tabsRoute } from "./app-route.ts";
import { SetupKind } from "./contract.ts";
import { MENTION_SOURCES } from "./mentions.tsx";
import { messages } from "./messages.ts";
import { TabsApp } from "./tabs-app.tsx";

export default defineFacet((_host, self) => {
	pluginTitle(self, { title: messages.message("app"), Icon: ForumIcon });
	appView(self, { app: TABS_APP, title: messages.message("app"), Icon: ForumIcon, View: TabsApp, route: tabsRoute });
	thingPage(self, SetupKind, { title: messages.message("kindSetup"), Icon: SettingsIcon, views: [] });
	self.contribute(MentionSources, MENTION_SOURCES);
	toolCard(self, "configure_session", {
		describe: (call) => ({ label: { kind: "edit", verb: messages.message("setUpAs"), object: titleOf(call) } }),
		running: (call) => ({ kind: "edit", verb: messages.message("settingUp"), object: titleOf(call) }),
	});
	self.contribute(Translations, messages.translations);
});

/** The title a configure_session call gives the session, if it gives one. */
function titleOf(call: CardCall): string | undefined {
	if (call.args.kind !== "object") return undefined;
	const { title } = call.args.value;
	return typeof title === "string" ? title : undefined;
}
