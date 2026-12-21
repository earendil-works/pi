// Auth's web facet: the shared sign-in form, the sign-in press and their texts.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { Components, componentOf } from "@earendil-works/pi-roam/v1/web";
import { SignInForm, SignInPress } from "./contract.web.ts";
import { messages } from "./messages.ts";
import { SignInFormView } from "./sign-in-form.tsx";
import { SignInPressView } from "./sign-in-press.tsx";

export default defineFacet((_host, self) => {
	self.contribute(Components, [componentOf(SignInForm, SignInFormView), componentOf(SignInPress, SignInPressView)]);
	self.contribute(Translations, messages.translations);
});
