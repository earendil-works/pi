// The chrome plugin's web facet: the page's root (`PageRoot`, the frame), the components it offers (the title bar's
// items, title and slot, the app switcher, the app tiles, the View sheet's slot, the statuses and the person for an app
// placing them itself, the Plugins page), Pi's This Pi
// → Plugins row (`PiSettings`), its texts, the person's Theme and Language editors on `/me`, and the page's
// holds it brings: `Me`, Pi, the owner's `pi.control.plugins` (the Plugins chip) and the appearance, held from the
// page's start for its life.

import { defineFacet, PI_WORKSPACE, Translations } from "@earendil-works/p4/v1";
import {
	Components,
	componentOf,
	MenuIcon,
	PiSettings,
	pageHold,
	pluginTitle,
	useMe,
	useWorkspace,
} from "@earendil-works/p4/v1/web";
import { PageRoot } from "@earendil-works/p4/v1/web/kit";
import { preferenceView } from "@earendil-works/p4/v1/web/preferences";
import { AccountPart } from "./account-menu.tsx";
import { PlacedSwitcher } from "./app-switcher.tsx";
import { AppTilesPart } from "./app-tiles.tsx";
import { ChromeMenuPart } from "./chrome-menu.tsx";
import {
	Account,
	AppSwitcher,
	AppTiles,
	ChromeMenu,
	PersonInitial,
	PluginsPage,
	TitleBarItem,
	TitleBarTitle,
	TopBarSlot,
} from "./contract.web.ts";
import { Frame } from "./frame.tsx";
import { LanguagePicker } from "./language.tsx";
import { Language } from "./language-preference.ts";
import { messages } from "./messages.ts";
import { PersonInitialPart } from "./person-initial.tsx";
import { chromePlugin } from "./plugin.ts";
import { OwnerPluginsHold } from "./plugins-chip.tsx";
import { PluginsPage as PluginsPagePart, PluginsSettingRow } from "./plugins-page.tsx";
import { Theme } from "./preferences.ts";
import { TextSizeHold } from "./text-size.tsx";
import { AppearanceHold, ThemePicker } from "./theme.tsx";
import { TitleBarItemPart, TitleBarTitlePart } from "./title-bar-items.tsx";
import { TopBarSlotPart } from "./top-bar-slot.tsx";

export default defineFacet((_host, self) => {
	pluginTitle(self, { plugin: chromePlugin.name, title: messages.message("plugin"), icon: MenuIcon });
	self.contribute(PageRoot, Frame);
	self.contribute(Components, [
		componentOf(TitleBarItem, TitleBarItemPart),
		componentOf(TitleBarTitle, TitleBarTitlePart),
		componentOf(AppSwitcher, PlacedSwitcher),
		componentOf(TopBarSlot, TopBarSlotPart),
		componentOf(AppTiles, AppTilesPart),
		componentOf(ChromeMenu, ChromeMenuPart),
		componentOf(Account, AccountPart),
		componentOf(PersonInitial, PersonInitialPart),
		componentOf(PluginsPage, PluginsPagePart),
	]);
	self.contribute(Translations, messages.translations);
	self.contribute(PiSettings, { key: "plugins", order: 10, component: PluginsSettingRow });
	pageHold(self, MeHold);
	pageHold(self, PiHold);
	pageHold(self, OwnerPluginsHold);
	pageHold(self, AppearanceHold);
	pageHold(self, TextSizeHold);
	preferenceView(self, { preference: Theme, title: messages.message("theme"), component: ThemePicker });
	preferenceView(self, { preference: Language, title: messages.message("language"), component: LanguagePicker });
});

/** Who the person is, held for the page's life (the account menu, the owner's chip, every `useMe`). */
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
