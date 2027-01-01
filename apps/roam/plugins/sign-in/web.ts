// The sign-in plugin on the page: its texts, so a page names a sign-in's provider in the reader's language (the
// person's own modal route's "Owner link", `MySignIn.via`), "Sign in another device" (`SignInAnotherDevice`) and, on an
// iPhone, "Add to home screen" (`AddToHomeScreen`). A provider of another plugin brings its own title's texts to the page too.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { Components, componentOf } from "@earendil-works/pi-roam/v1/web";
import { AddToHomeScreen, SignInAnotherDevice } from "./contract.web.ts";
import { DeviceLinkPanel } from "./device-link-panel.tsx";
import { HomeScreenButton } from "./home-screen-button.tsx";
import { messages } from "./messages.ts";

export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	self.contribute(Components, [
		componentOf(SignInAnotherDevice, DeviceLinkPanel),
		componentOf(AddToHomeScreen, HomeScreenButton),
	]);
});
