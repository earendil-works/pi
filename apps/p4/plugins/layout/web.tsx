// The layout plugin's web facet: the pane layout views place (`PaneLayout`), its commands (`pane-commands.tsx`) and its
// texts. A change of this plugin reloads the layout in place; the tree it shows is its host's (kept in the host's own
// page slot), so its arrangement stays across the reload.

import { defineFacet, Translations } from "@earendil-works/p4/v1";
import { Components, componentOf, DockToRightIcon, pluginTitle } from "@earendil-works/p4/v1/web";
import { PaneLayout } from "./contract.web.ts";
import { messages } from "./messages.ts";
import { paneCommands } from "./pane-commands.tsx";
import { PaneLayout as PaneLayoutImpl } from "./pane-layout.tsx";
import { layoutPlugin } from "./plugin.ts";

export default defineFacet((_host, self) => {
	pluginTitle(self, { plugin: layoutPlugin.name, title: messages.message("plugin"), icon: DockToRightIcon });
	self.contribute(Components, [componentOf(PaneLayout, PaneLayoutImpl)]);
	paneCommands(self);
	self.contribute(Translations, messages.translations);
});
