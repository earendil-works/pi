// A global app drawing the chrome's `AppTiles` for the tiles' tests (test code): `p4-test-tiles.app`, the tiles of the
// page it draws, as a launcher shows them.

import { defineFacet, Translations } from "@earendil-works/p4/v1";
import { AppsIcon, appView, useComponent, usePageView } from "@earendil-works/p4/v1/web";
import { AppTiles } from "@earendil-works/p4/v1/web/chrome";
import { testTilesPlugin } from "./plugin.ts";

/** The app's title, a catalog of its own, so a page that renders it (the switcher) reports nothing. */
const messages = testTilesPlugin.messages({ en: { tiles: "Tiles" } });

export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	appView(self, { app: testTilesPlugin.app("app"), title: messages.message("tiles"), Icon: AppsIcon, View: Tiles });
});

/** The page's tiles. */
function Tiles() {
	const page = usePageView();
	const Component = useComponent(AppTiles);
	return Component === undefined ? null : <Component page={page} />;
}
