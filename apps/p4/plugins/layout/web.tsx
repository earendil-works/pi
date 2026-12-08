// The layout plugin's web facet: the pane layout views place (`PaneLayout`), the page's grid store (`GridStores`:
// each grid's arrangement in the browser's storage, for the page's life), and its texts. A change of this plugin
// reloads the layout in place; the tree it shows is its host's.

import { defineFacet, Translations } from "@earendil-works/p4/v1";
import { Components, componentOf, DockToRightIcon, pluginTitle } from "@earendil-works/p4/v1/web";
import { PaneLayout } from "./contract.web.ts";
import { GridStore, GridStores } from "./grid-store.ts";
import { messages } from "./messages.ts";
import { PaneLayout as PaneLayoutImpl } from "./pane-layout.tsx";
import { layoutPlugin } from "./plugin.ts";

export default defineFacet((host, self) => {
	pluginTitle(self, { plugin: layoutPlugin.name, title: messages.message("plugin"), Icon: DockToRightIcon });
	host.serve(GridStores, { compose: ([first]) => first?.value });
	self.contribute(GridStores, new GridStore(pageStorage(), Date.now));
	self.contribute(Components, [componentOf(PaneLayout, PaneLayoutImpl)]);
	self.contribute(Translations, messages.translations);
});

/** The browser's storage, or none where the page may not use it (a refusal is the browser's: a trust boundary). */
function pageStorage(): Storage | undefined {
	try {
		return localStorage;
	} catch {
		return undefined;
	}
}
