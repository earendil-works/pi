// The chrome plugin's web facet: the page's root (`PageRoot`, the frame), the components it offers (the app switcher,
// the app tiles, the top bar's slot, the menu in an app's own phone bar, the Plugins page), Pi's This Pi → Plugins row
// (`PiSettings`), its texts, and the page's holds it brings: `Me`, Pi (the switcher's "Pi settings"), what the app
// switcher reaches (the person's places, each one's path and the roots of anchored apps below it) and the owner's
// `p4.control.plugins` (the Plugins chip), held from the page's start for its life.

import { defineFacet, Translations } from "@earendil-works/p4/v1";
import {
	Components,
	componentOf,
	MenuIcon,
	PageRoot,
	PiSettings,
	pageHold,
	pluginTitle,
	useMe,
	useWorkspace,
} from "@earendil-works/p4/v1/web";
import { AppReach } from "./app-reach.tsx";
import { AppTilesPart } from "./app-tiles.tsx";
import { ChromeMenuPart } from "./chrome-menu.tsx";
import { AppTiles, ChromeMenu, PluginsPage, TopBarSlot, WorkspaceSwitcher } from "./contract.web.ts";
import { Frame } from "./frame.tsx";
import { messages } from "./messages.ts";
import { chromePlugin } from "./plugin.ts";
import { OwnerPluginsHold } from "./plugins-chip.tsx";
import { PluginsPage as PluginsPagePart, PluginsSettingRow } from "./plugins-page.tsx";
import { TopBarSlotPart } from "./top-bar-slot.tsx";
import { WorkspaceSwitcherPart } from "./workspace-switcher.tsx";

export default defineFacet((_host, self) => {
	pluginTitle(self, { plugin: chromePlugin.name, title: messages.message("plugin"), Icon: MenuIcon });
	self.contribute(PageRoot, Frame);
	self.contribute(Components, [
		componentOf(WorkspaceSwitcher, WorkspaceSwitcherPart),
		componentOf(TopBarSlot, TopBarSlotPart),
		componentOf(AppTiles, AppTilesPart),
		componentOf(ChromeMenu, ChromeMenuPart),
		componentOf(PluginsPage, PluginsPagePart),
	]);
	self.contribute(Translations, messages.translations);
	self.contribute(PiSettings, { key: "plugins", order: 10, Row: PluginsSettingRow });
	pageHold(self, MeHold);
	pageHold(self, PiHold);
	pageHold(self, AppReach);
	pageHold(self, OwnerPluginsHold);
});

/** Who the person is, held for the page's life (the account menu, the owner's chip, every `useMe`). */
function MeHold() {
	useMe();
	return null;
}

/** Pi, held for the page's life (the switcher's "Pi settings", also where no app is reached). */
function PiHold() {
	useWorkspace();
	return null;
}
