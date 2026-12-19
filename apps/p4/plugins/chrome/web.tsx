// The chrome plugin's web facet: the page's root (`PageRoot`, the frame), the components and editors it offers, the
// owner's Plugins app and the person's own modal route (and the rows of its profile, `ProfileValueRow`). Its page holds
// (`Me`, Pi, the owner's `pi.control.plugins`, the appearance) are held from the page's start for its life.

import { contribute, defineFacet, PI_WORKSPACE, Translations } from "@earendil-works/p4/v1";
import {
	appView,
	Components,
	command,
	componentOf,
	PiSettings,
	pageHold,
	ShapesIcon,
	useMe,
	useWorkspace,
} from "@earendil-works/p4/v1/web";
import { modalRouteView, PageRoot } from "@earendil-works/p4/v1/web/kit";
import { ProfileValueRow, preferenceView } from "@earendil-works/p4/v1/web/preferences";
import { AppTilesPart } from "./app-tiles.tsx";
import { ChromeCommandsHold, chromeCommands } from "./commands.tsx";
import {
	AppTiles,
	HostKeepsSignIn,
	HostNeedsSeparateBar,
	HostPhoneRail,
	MeModalRoute,
	meRoute,
	PersonInitial,
	PluginsApp,
	TitleBarItem,
	TitleBarTitle,
	TitleBarView,
} from "./contract.web.ts";
import { Frame } from "./frame.tsx";
import { LanguagePicker } from "./language.tsx";
import { Language } from "./language-preference.ts";
import { MeModalRoutePart } from "./me-modal-route.tsx";
import { messages } from "./messages.ts";
import { PersonInitialPart } from "./person-initial.tsx";
import { chromePlugin } from "./plugin.ts";
import { OwnerPluginsHold } from "./plugins-chip.tsx";
import { PluginsCommandsHold, pluginsCommands } from "./plugins-commands.tsx";
import { PluginsAppView, PluginsSettingRow } from "./plugins-page.tsx";
import { pluginsRoute } from "./plugins-route.ts";
import { PolicySettingRow } from "./policy-page.tsx";
import { Theme } from "./preferences.ts";
import { SettingValueRow } from "./setting-row.tsx";
import { TextBigger, TextReset, TextSizeHold, TextSmaller } from "./text-size.tsx";
import { AppearanceHold, ThemePicker } from "./theme.tsx";
import { TitleBarItemPart, TitleBarTitlePart } from "./title-bar-items.tsx";
import { TitleBarViewImpl } from "./title-bar-view.tsx";

export default defineFacet((host, self) => {
	host.serve(HostKeepsSignIn, { compose: (table) => table.some((entry) => entry.value) });
	host.serve(HostNeedsSeparateBar, { compose: (table) => table.some((entry) => entry.value) });
	host.serve(HostPhoneRail, { compose: (table) => table[0]?.value ?? null });
	self.contribute(PageRoot, Frame);
	self.contribute(Components, [
		componentOf(TitleBarItem, TitleBarItemPart),
		componentOf(TitleBarView, TitleBarViewImpl),
		componentOf(TitleBarTitle, TitleBarTitlePart),
		componentOf(AppTiles, AppTilesPart),
		componentOf(PersonInitial, PersonInitialPart),
		componentOf(ProfileValueRow, SettingValueRow),
	]);
	self.contribute(Translations, messages.translations);
	self.contribute(PiSettings, { key: "plugins", order: 10, component: PluginsSettingRow });
	// A facet contributes a registry once: the Policy row through an object of its own.
	contribute(host, chromePlugin.id("policy-row"), (object) => {
		object.contribute(PiSettings, { key: "policy", order: 11, component: PolicySettingRow });
	});
	modalRouteView(self, { id: MeModalRoute, component: MeModalRoutePart, route: meRoute });
	appView(self, {
		id: PluginsApp,
		title: messages.message("plugins"),
		icon: ShapesIcon,
		component: PluginsAppView,
		route: pluginsRoute,
		listed: false,
	});
	pageHold(self, MeHold);
	pageHold(self, PiHold);
	pageHold(self, OwnerPluginsHold);
	pageHold(self, AppearanceHold);
	pageHold(self, TextSizeHold);
	command(self, TextBigger);
	command(self, TextSmaller);
	command(self, TextReset);
	chromeCommands(self);
	pageHold(self, ChromeCommandsHold);
	pluginsCommands(self);
	pageHold(self, PluginsCommandsHold);
	preferenceView(self, {
		preference: Theme,
		title: messages.message("theme"),
		group: messages.message("appearance"),
		component: ThemePicker,
	});
	preferenceView(self, {
		preference: Language,
		title: messages.message("language"),
		group: messages.message("languageAndRegion"),
		component: LanguagePicker,
	});
});

/** Who the person is, held for the page's life (the account, the owner's chip, every `useMe`). */
function MeHold() {
	useMe();
	return null;
}

/** Pi, held for the page's life (an app drawn at home, with no path, reads it there). */
function PiHold() {
	useWorkspace(PI_WORKSPACE, NO_READ);
	return null;
}

/** A hold reading no member. */
const NO_READ = [] as const;
