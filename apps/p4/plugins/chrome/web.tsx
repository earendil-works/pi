// The chrome plugin's web facet: the page's root (`PageRoot`, the frame), the components and editors it offers, and the
// person's own modal route. Its page holds (`Me`, Pi, the owner's `pi.control.plugins`, the appearance) are held from
// the page's start for its life.

import { defineFacet, PI_WORKSPACE, Translations } from "@earendil-works/p4/v1";
import {
	Components,
	command,
	componentOf,
	MenuIcon,
	PiSettings,
	pageHold,
	pluginTitle,
	useMe,
	useWorkspace,
} from "@earendil-works/p4/v1/web";
import { modalRouteView, PageRoot } from "@earendil-works/p4/v1/web/kit";
import { preferenceView } from "@earendil-works/p4/v1/web/preferences";
import { AccountPart } from "./account.tsx";
import { PlacedSwitcher } from "./app-switcher.tsx";
import { AppTilesPart } from "./app-tiles.tsx";
import { ChromeMenuPart } from "./chrome-menu.tsx";
import { ChromeCommandsHold, chromeCommands } from "./commands.tsx";
import {
	Account,
	AppSwitcher,
	AppTiles,
	ChromeMenu,
	MeModalRoute,
	meRoute,
	PersonInitial,
	PluginsPage,
	TitleBarItem,
	TitleBarTitle,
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
import { PluginsPage as PluginsPagePart, PluginsSettingRow } from "./plugins-page.tsx";
import { Theme } from "./preferences.ts";
import { TextBigger, TextReset, TextSizeHold, TextSmaller } from "./text-size.tsx";
import { AppearanceHold, ThemePicker } from "./theme.tsx";
import { TitleBarItemPart, TitleBarTitlePart } from "./title-bar-items.tsx";

export default defineFacet((_host, self) => {
	pluginTitle(self, { plugin: chromePlugin.name, title: messages.message("plugin"), icon: MenuIcon });
	self.contribute(PageRoot, Frame);
	self.contribute(Components, [
		componentOf(TitleBarItem, TitleBarItemPart),
		componentOf(TitleBarTitle, TitleBarTitlePart),
		componentOf(AppSwitcher, PlacedSwitcher),
		componentOf(AppTiles, AppTilesPart),
		componentOf(ChromeMenu, ChromeMenuPart),
		componentOf(Account, AccountPart),
		componentOf(PersonInitial, PersonInitialPart),
		componentOf(PluginsPage, PluginsPagePart),
	]);
	self.contribute(Translations, messages.translations);
	self.contribute(PiSettings, { key: "plugins", order: 10, component: PluginsSettingRow });
	modalRouteView(self, { id: MeModalRoute, component: MeModalRoutePart, route: meRoute });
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
