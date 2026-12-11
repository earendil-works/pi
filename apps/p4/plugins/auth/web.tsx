// Auth's web facet: the shared sign-in form and its texts.

import { defineFacet, Translations } from "@earendil-works/p4/v1";
import { Components, componentOf } from "@earendil-works/p4/v1/web";
import { SignInForm } from "./contract.web.ts";
import { messages } from "./messages.ts";
import { SignInFormView } from "./sign-in-form.tsx";

export default defineFacet((_host, self) => {
	self.contribute(Components, [componentOf(SignInForm, SignInFormView)]);
	self.contribute(Translations, messages.translations);
});
