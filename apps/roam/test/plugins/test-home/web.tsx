// A second global app for the home tests (test code, a plain element with a `data-` hook): `roam-test-home.launcher`,
// after the test app's `roam-test-app.global` by plugin (its folder `test-app` sorts before `test-home`), so home's first
// global app is the test app's and the install's default can name this one.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { appView, FolderIcon } from "@earendil-works/pi-roam/v1/web";
import { testHomePlugin } from "./plugin.ts";

/** The second global app's title, a catalog of its own, so a page that renders it (the switcher) reports nothing. */
const messages = testHomePlugin.messages({ en: { launcher: "Launcher" } });

export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	appView(self, {
		id: testHomePlugin.app("launcher"),
		title: messages.message("launcher"),
		icon: FolderIcon,
		component: Launcher,
	});
});

/** The launcher: a marker naming itself. */
function Launcher() {
	return <p data-launcher="" />;
}
