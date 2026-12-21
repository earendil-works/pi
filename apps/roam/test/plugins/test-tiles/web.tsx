// A global app drawing the chrome's `AppTiles` for the tiles' tests (test code): `roam-test-tiles.app`, the tiles of the
// page it draws, as a launcher shows them.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { AppsIcon, appView, useComponent } from "@earendil-works/pi-roam/v1/web";
import { AppTiles } from "@earendil-works/pi-roam/v1/web/chrome";
import { testTilesPlugin } from "./plugin.ts";

/** The app's title, a catalog of its own, so a page that renders it (the switcher) reports nothing. */
const messages = testTilesPlugin.messages({ en: { tiles: "Tiles" } });

export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	appView(self, {
		id: testTilesPlugin.app("app"),
		title: messages.message("tiles"),
		icon: AppsIcon,
		component: Tiles,
	});
});

/** The page's tiles. */
function Tiles() {
	const Component = useComponent(AppTiles);
	return Component === undefined ? null : <Component />;
}
