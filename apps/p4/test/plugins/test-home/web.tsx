// A second home view for the home tests (test code, a plain element with a `data-` hook): `test-home.launcher`, after
// the test app's `test-app.home` by plugin name (`p4-test-app` sorts first), so the first by plugin name is the test
// app's and the install's default can name this one.

import { defineFacet, defineMessages, Translations } from "@earendil-works/p4/v1";
import { homeView } from "@earendil-works/p4/v1/web";

/** The second home view's title, a catalog of its own, so a page that renders it (the View menu) reports nothing. */
const messages = defineMessages("test-home", { en: { launcher: "Launcher" } });

export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	homeView(self, { view: "test-home.launcher", title: messages.message("launcher"), View: Launcher });
});

/** The launcher: a marker naming itself. */
function Launcher() {
	return <p data-launcher="" />;
}
