// The layout plugin's web facet: the pane layout views place (`PaneLayout`) with its band of tabs and its tab
// (`PaneTabBar`, `PaneTab`), the registry of the items plugins add to a tab's menu (`TabMenuActions`), its commands
// (`pane-commands.tsx`) and its texts. A change of this plugin reloads the
// layout in place; the tree it shows is its host's (kept in the host's own page slot), so its arrangement stays across
// the reload.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { Components, componentOf } from "@earendil-works/pi-roam/v1/web";
import { PaneLayout, PaneTab, PaneTabBar, PaneTabMenu, TabMenuActions } from "./contract.web.ts";
import { messages } from "./messages.ts";
import { paneCommands } from "./pane-commands.tsx";
import { PaneLayout as PaneLayoutImpl } from "./pane-layout.tsx";
import { PaneTabBarImpl, PaneTabImpl } from "./tab-bar.tsx";
import { PaneTabMenuImpl } from "./tab-menu.tsx";
import { composeTabMenuActions } from "./tab-menu-actions.ts";

export default defineFacet((host, self) => {
	host.serve(TabMenuActions, { compose: composeTabMenuActions });
	self.contribute(Components, [
		componentOf(PaneLayout, PaneLayoutImpl),
		componentOf(PaneTabBar, PaneTabBarImpl),
		componentOf(PaneTab, PaneTabImpl),
		componentOf(PaneTabMenu, PaneTabMenuImpl),
	]);
	paneCommands(self);
	self.contribute(Translations, messages.translations);
});
