// The layout plugin's web facet: the pane layout views place (`PaneLayout`) and its texts (each grid's arrangement is a
// page slot, `grid-store.ts`, which the base keeps). A change of this plugin reloads the layout in place; the tree it
// shows is its host's, its arrangement kept across the reload.

import { defineFacet, Translations } from "@earendil-works/p4/v1";
import { Components, componentOf, DockToRightIcon, pluginTitle } from "@earendil-works/p4/v1/web";
import { PaneLayout } from "./contract.web.ts";
import { messages } from "./messages.ts";
import { PaneLayout as PaneLayoutImpl } from "./pane-layout.tsx";
import { layoutPlugin } from "./plugin.ts";

export default defineFacet((_host, self) => {
	pluginTitle(self, { plugin: layoutPlugin.name, title: messages.message("plugin"), icon: DockToRightIcon });
	self.contribute(Components, [componentOf(PaneLayout, PaneLayoutImpl)]);
	self.contribute(Translations, messages.translations);
});
