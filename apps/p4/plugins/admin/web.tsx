// The admin plugin's web facet: Super Admin, the global app `p4.admin.app` (target §21, "Super Admin"), and its texts.
// A plugin of its own, built only on `/v1` and `/v1/web` as any third party's app is: the proof that a global app builds
// from the API alone. Not listed: the switcher, the app tiles and Opens with leave it out; the owner reaches it from the
// account menu's Admin and the Plugins chip.

import { defineFacet, Translations } from "@earendil-works/p4/v1";
import { AccountTreeIcon, appView, pluginTitle } from "@earendil-works/p4/v1/web";
import { SuperAdmin } from "./admin-app.tsx";
import { adminRoute } from "./admin-route.ts";
import { AdminApp } from "./contract.ts";
import { messages } from "./messages.ts";
import { adminPlugin } from "./plugin.ts";

export default defineFacet((_host, self) => {
	pluginTitle(self, { plugin: adminPlugin.name, title: messages.message("plugin"), Icon: AccountTreeIcon });
	appView(self, {
		app: AdminApp,
		title: messages.message("superAdmin"),
		Icon: AccountTreeIcon,
		View: SuperAdmin,
		route: adminRoute,
		listed: false,
	});
	self.contribute(Translations, messages.translations);
});
