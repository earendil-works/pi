// The providers plugin's web facet (target §5, §7): the "Model provider" heading of the add dialog (the interface's
// owner's, with the face of every provider kind's Settings: no Share), each built-in kind's page entry (its provider's name as its title, its make step the sign-in form, its
// Settings part), the model picker's and the sign-in form's components (their tokens are `contract.web.ts`'s,
// `/v1/web`), the coding app's Model providers settings section, the `@` mentions of models and thinking levels
// (`model-mention-web.ts`), and its texts.

import { defineFacet, Translations } from "@earendil-works/p4/v1";
import { Components, componentOf, interfaceHeading, KeyIcon, pluginTitle, thingPage } from "@earendil-works/p4/v1/web";
import { BUILT_IN_MODEL_PROVIDERS, flowOf, ModelProviderV1 } from "./contract.ts";
import { ModelPicker, SignInForm } from "./contract.web.ts";
import { BUILT_IN_PROVIDERS } from "./kinds.ts";
import { messages } from "./messages.ts";
import { modelMentionPage } from "./model-mention-web.ts";
import { ModelPickerView } from "./model-picker.tsx";
import { ModelProviderStatus, modelProviderSettings } from "./model-provider-settings.tsx";
import { providersPlugin } from "./plugin.ts";
import { SignInFormView, signInMake } from "./sign-in-form.tsx";

export default defineFacet((_host, self) => {
	pluginTitle(self, { plugin: providersPlugin.name, title: messages.message("plugin"), Icon: KeyIcon });
	// A login is configuration: shared through its place, never on its own (no Share on its face, no invite to it).
	interfaceHeading(self, ModelProviderV1, {
		title: messages.message("modelProvider"),
		Icon: KeyIcon,
		face: { share: false },
	});
	for (const [at, Kind] of BUILT_IN_MODEL_PROVIDERS.entries()) {
		// The kinds are declared from `BUILT_IN_PROVIDERS`, in its order.
		const { name } = BUILT_IN_PROVIDERS[at]!;
		thingPage(self, Kind, {
			title: messages.message("providerText", name),
			Icon: KeyIcon,
			views: [],
			Make: signInMake(flowOf(Kind), name),
			Settings: modelProviderSettings(flowOf(Kind)),
			Status: ModelProviderStatus,
		});
	}
	self.contribute(Components, [componentOf(ModelPicker, ModelPickerView), componentOf(SignInForm, SignInFormView)]);
	modelMentionPage(self);
	self.contribute(Translations, messages.translations);
});
